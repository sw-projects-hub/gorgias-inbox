import "server-only";
import { noiseSql } from "@/lib/inbox/queries";
import { STALE_DAYS } from "@/lib/inbox/filters";
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { db } from "@/db";
import { caseyChoices, caseyReminders, channels, conversationInsights, conversations, customers, messages, stores, type CaseyOption } from "@/db/schema";
import { syncConversationMessages } from "@/lib/gorgias/sync";
import { getProfileScope, type ProfileScope } from "@/lib/profiles";
import { INTENTS, MOODS, intentOf, moodOf, withDelay, type Intent, type Mood } from "@/lib/assistant/labels";
import { caseScore } from "@/lib/assistant/score";
import type Anthropic from "@anthropic-ai/sdk";
import { getAi, logUsage } from "./client";
import { customerImages, imageBlocks, type CaseImage } from "./images";
import { customerHistory, type PastCase, type Relay } from "./history";

/** The assistant looks at customers waiting for a reply who wrote in the last two weeks. */
const WINDOW_DAYS = 14;
/** At most this many cases are shown (and analyzed) at once. */
const QUEUE_SIZE = 40;
const BATCH = 6;
const HOUR = 3_600_000;

export function scopeWhere(scope: ProfileScope) {
  if (!scope) return undefined;
  return inArray(conversations.channelId, scope.channelIds.length ? scope.channelIds : ["00000000-0000-0000-0000-000000000000"]);
}

type Where = SQL | undefined;

/** Conversations with what the assistant knows about each (an analysis counts only if it's up to date). */
async function loadCases(where: Where, limit: number) {
  const rows = await db
    .select({
      id: conversations.id,
      subject: conversations.subject,
      preview: conversations.lastMessagePreview,
      lastMessageAt: conversations.lastMessageAt,
      waitingSince: conversations.waitingSince,
      priority: conversations.priority,
      assigneeId: conversations.assigneeId,
      customer: customers.name,
      customerId: conversations.customerId,
      channelType: channels.type,
      storeId: stores.id,
      store: stores.name,
      storeColor: stores.color,
      insight: {
        basis: conversationInsights.basis,
        summary: conversationInsights.summary,
        intent: conversationInsights.intent,
        mood: conversationInsights.mood,
        urgency: conversationInsights.urgency,
        nextStep: conversationInsights.nextStep,
        warning: conversationInsights.warning,
        spam: conversationInsights.spam,
        spamReason: conversationInsights.spamReason,
        lang: conversationInsights.lang,
      },
      // Times the customer wrote since our last reply. Messages sent within 30 minutes of each other count
      // once: in chats people split one question into "Hi" + a photo + "Is it in stock?".
      unanswered: sql<number>`(select count(*)::int from (
          select m.created_at - lag(m.created_at) over (order by m.created_at) as gap from messages m
          where m.conversation_id = ${conversations.id} and m.kind = 'inbound'
            and m.created_at > coalesce((select max(o.created_at) from messages o where o.conversation_id = ${conversations.id} and o.kind = 'outbound'), 'epoch')
        ) x where x.gap is null or x.gap > interval '30 minutes')`,
      // When the first of those came in: how long they've really been waiting.
      firstUnanswered: sql<string | null>`(select min(m.created_at) from messages m where m.conversation_id = ${conversations.id} and m.kind = 'inbound'
        and m.created_at > coalesce((select max(o.created_at) from messages o where o.conversation_id = ${conversations.id} and o.kind = 'outbound'), 'epoch'))`,
    })
    .from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .innerJoin(channels, eq(channels.id, conversations.channelId))
    .leftJoin(stores, eq(stores.id, channels.storeId))
    .leftJoin(conversationInsights, eq(conversationInsights.conversationId, conversations.id))
    .where(where)
    .orderBy(desc(conversations.waitingSince))
    .limit(limit);

  return rows.map((r) => {
    const fresh = r.insight?.basis && r.insight.basis.getTime() >= r.lastMessageAt.getTime();
    const hours = r.waitingSince ? (Date.now() - r.waitingSince.getTime()) / HOUR : 0;
    const unanswered = Number(r.unanswered ?? 0);
    const waited = r.firstUnanswered ? Math.max(hours, (Date.now() - new Date(r.firstUnanswered).getTime()) / HOUR) : hours;
    return {
      id: r.id,
      subject: r.subject,
      preview: r.preview,
      waitingSince: r.waitingSince?.toISOString() ?? null,
      lastMessageAt: r.lastMessageAt.toISOString(),
      hours,
      priority: r.priority,
      assigned: !!r.assigneeId,
      customerId: r.customerId,
      customer: r.customer,
      channelType: r.channelType,
      storeId: r.storeId,
      store: r.store,
      storeColor: r.storeColor,
      insight:
        fresh && r.insight
          ? {
              summary: r.insight.summary,
              intent: intentOf(r.insight.intent),
              mood: withDelay(moodOf(r.insight.mood), unanswered, waited),
              urgency: unanswered >= 2 || waited >= 72 ? Math.max(r.insight.urgency, 3) : r.insight.urgency,
              unanswered,
              nextStep: r.insight.nextStep,
              warning: r.insight.warning,
              spam: r.insight.spam,
              spamReason: r.insight.spamReason,
              lang: r.insight.lang,
            }
          : null,
    };
  });
}
type AnyCase = Awaited<ReturnType<typeof loadCases>>[number];
export type CaseInsight = NonNullable<AnyCase["insight"]>;

/** Customers waiting for us, newest first, with what the assistant knows about each. */
export async function getQueue(scope: ProfileScope) {
  const since = new Date(Date.now() - WINDOW_DAYS * 24 * HOUR);
  const rows = await loadCases(
    and(
      eq(conversations.status, "open"),
      eq(conversations.spam, false),
      sql`not ${noiseSql}`,
      isNotNull(conversations.waitingSince),
      gte(conversations.waitingSince, since),
      scopeWhere(scope),
    ),
    QUEUE_SIZE,
  );
  return rows.map((r) => ({ ...r, waitingSince: r.waitingSince! }));
}
export type QueueCase = Awaited<ReturnType<typeof getQueue>>[number];

/** Numbers for the header, over everything waiting (not only the analyzed window). */
export async function getStats(scope: ProfileScope) {
  const day = new Date(Date.now() - 24 * HOUR);
  const stale = new Date(Date.now() - STALE_DAYS * 24 * HOUR);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [r] = await db
    .select({
      waiting: sql<number>`count(*) filter (where ${conversations.waitingSince} >= ${stale.toISOString()}::timestamptz)`.mapWith(Number),
      overDay: sql<number>`count(*) filter (where ${conversations.waitingSince} >= ${stale.toISOString()}::timestamptz and ${conversations.waitingSince} < ${day.toISOString()}::timestamptz)`.mapWith(Number),
      old: sql<number>`count(*) filter (where ${conversations.waitingSince} < ${stale.toISOString()}::timestamptz)`.mapWith(Number),
      newToday: sql<number>`count(*) filter (where ${conversations.createdAt} >= ${today.toISOString()}::timestamptz)`.mapWith(Number),
    })
    .from(conversations)
    // Same buckets as the inbox: customers only, and those waiting over STALE_DAYS counted apart as "old".
    .where(and(eq(conversations.status, "open"), eq(conversations.spam, false), sql`not ${noiseSql}`, scopeWhere(scope)));
  // Customers we wrote to today (any status: a reply often closes the case).
  const [d] = await db
    .select({ repliedToday: sql<number>`count(distinct ${messages.conversationId})`.mapWith(Number) })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(and(eq(messages.kind, "outbound"), gte(messages.createdAt, today), scopeWhere(scope)));
  // Replies per hour today (Sofia time), for the day chart.
  const hours = await db
    .select({
      h: sql<number>`extract(hour from ${messages.createdAt} at time zone 'Europe/Sofia')::int`.mapWith(Number),
      n: sql<number>`count(distinct ${messages.conversationId})`.mapWith(Number),
    })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(and(eq(messages.kind, "outbound"), gte(messages.createdAt, today), scopeWhere(scope)))
    .groupBy(sql`1`);
  const byHour = Array.from({ length: 24 }, (_, h) => hours.find((x) => x.h === h)?.n ?? 0);
  return { ...r, repliedToday: d?.repliedToday ?? 0, byHour };
}

export type AssistantStats = Awaited<ReturnType<typeof getStats>>;

/* ───────────── Case analysis ───────────── */

const ANALYZE_SYSTEM = `You are the AI assistant of the customer support team of a group of online stores in Central and Eastern Europe. The team reads Bulgarian. For each conversation, read the thread and return:

- summary: one short sentence in Bulgarian (max ~140 characters) saying what the customer wants right now. Mention the order number if there is one.
- intent: one of ${INTENTS.join(", ")}.
- mood: the customer's mood in their latest messages: one of ${MOODS.join(", ")}. Judge only by the customer's tone, not by how many messages they sent: someone who writes many friendly messages is not angry. "angry" = clearly annoyed or irritated. "furious" = very angry in tone: caps, insults, threats of a chargeback, the police, a lawyer or bad reviews. "upset" = disappointed or worried, not angry.
- urgency: 1 (can wait) to 5 (fix now). Raise it for angry customers, repeated follow-ups, long waits, money or delivery problems, threats of chargebacks or bad reviews.
- next_step: the next thing the agent should do, in Bulgarian, as a short imperative (max ~70 characters), e.g. "Изпрати номер за проследяване", "Предложи замяна с размер L".
- language: ISO 639-1 code of the language the customer writes in.
- spam: true when this is most likely not a real customer of the store: marketing or SEO/partnership/"collaboration" pitches, scams and phishing, bots, automated mails and notifications, random or meaningless messages, people trying to sell to the store. A real customer with an odd or short question is NOT spam. When unsure, false.
- spam_reason: null, or (when spam is true) one short Bulgarian sentence why.
- image_note: null, or (when images come with the conversation) one short Bulgarian sentence describing what they show, specific enough to name the product, size label or damage, e.g. "Снимка на черно худи с качулка, етикет размер M", and any order number they show. Later analyses get this note instead of the images, so put in it what matters.
- order_holder: null, or the full name (first and last) the customer says their order was placed under, when they give one, e.g. "имам поръчка на името на Георги Иванов", "the order is under my wife's name, Anna Kovács", "objednávka je na meno Ján Novák". Also when someone writes from Instagram/Facebook and signs or introduces themselves with a full name for the order. Write it as given; null when no full name is stated.
- image_orders: the order numbers that can be read in the customer's images (e.g. a screenshot of the order page or the confirmation email shows "1-BG8415", "#10234", "PL3994"), exactly as shown; [] when there are none or no images. Only numbers that are clearly order numbers, not tracking numbers, prices or dates.
- warning: null, or one short Bulgarian sentence about something the agent must not miss: the customer wrote several times without an answer, threatens a chargeback or a bad review, the order already shipped so it can't simply be cancelled, a payment problem, etc. Say an order isn't found only when a <shopify_orders> block is given and shows no such order; without that block Shopify wasn't checked, so never claim an order is missing or not in the system. Only real risks, otherwise null.

Base everything on the thread (and the customer's images or the note describing them, and earlier conversations, when given); don't guess facts that aren't there. If an image shows which product the customer means, name it.`;

/**
 * Cases whose images an earlier analysis already described, with no attachment from the customer since:
 * they get the note instead of the images (an image costs as much as a page and a half of text).
 */
async function describedImages(ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  // Covered: no customer attachment newer than the one the note was written for.
  const rows = await db
    .select({ id: conversationInsights.conversationId, note: conversationInsights.imageNote })
    .from(conversationInsights)
    .where(
      and(
        inArray(conversationInsights.conversationId, ids),
        isNotNull(conversationInsights.imageNote),
        isNotNull(conversationInsights.imageBasis),
        sql`not exists (select 1 from ${messages} where ${messages.conversationId} = ${conversationInsights.conversationId} and ${messages.kind} = 'inbound' and jsonb_array_length(${messages.attachments}) > 0 and date_trunc('milliseconds', ${messages.createdAt}) > ${conversationInsights.imageBasis})`,
      ),
    );
  return new Map(rows.map((r) => [r.id, r.note!]));
}

/** The newest customer attachment in each conversation (what a fresh image note covers). */
async function newestAttachment(ids: string[]) {
  const rows = await db
    .select({ id: messages.conversationId, at: sql<Date>`date_trunc('milliseconds', max(${messages.createdAt}))`.mapWith((v) => new Date(v)) })
    .from(messages)
    .where(and(inArray(messages.conversationId, ids), eq(messages.kind, "inbound"), sql`jsonb_array_length(${messages.attachments}) > 0`))
    .groupBy(messages.conversationId);
  return new Map(rows.map((r) => [r.id, r.at]));
}

const Analysis = z.object({
  cases: z.array(
    z.object({
      index: z.number().int(),
      summary: z.string(),
      intent: z.enum(INTENTS),
      mood: z.enum(MOODS),
      urgency: z.number().int().min(1).max(5),
      next_step: z.string(),
      warning: z.string().nullable(),
      spam: z.boolean(),
      spam_reason: z.string().nullable(),
      language: z.string(),
      image_note: z.string().nullable(),
      order_holder: z.string().nullable(),
      image_orders: z.array(z.string()),
    }),
  ),
});

const running = new Set<string>();


/** Fetches missing message threads from Gorgias (read-only), a few at a time. */
async function ensureThreads(ids: string[]) {
  const missing = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(
        inArray(conversations.id, ids),
        isNotNull(conversations.gorgiasId),
        or(isNull(conversations.messagesSyncedAt), lt(conversations.messagesSyncedAt, conversations.gorgiasUpdatedAt)),
      ),
    );
  for (let i = 0; i < missing.length; i += 4)
    await Promise.all(missing.slice(i, i + 4).map((m) => syncConversationMessages(m.id).catch(() => undefined)));
}

async function threadText(c: AnyCase) {
  const rows = await db
    .select({ kind: messages.kind, body: messages.body, fullText: messages.fullText, at: messages.createdAt })
    .from(messages)
    .where(eq(messages.conversationId, c.id))
    .orderBy(desc(messages.createdAt))
    .limit(14);
  const msgs = rows
    .reverse()
    .filter((m) => m.body.trim() && m.body !== "(празно съобщение)")
    .map((m) => `[${m.kind === "inbound" ? "CUSTOMER" : m.kind === "note" ? "NOTE" : "AGENT"} ${m.at.toISOString().slice(0, 16).replace("T", " ")}] ${(m.fullText ?? m.body).slice(0, m.fullText ? 3000 : 1500)}`);
  if (!msgs.length) msgs.push(`[CUSTOMER] ${c.preview}`);
  return [
    `Store: ${c.store ?? "?"}; channel: ${c.channelType}; customer: ${c.customer}; ${c.waitingSince ? `waiting ${Math.round(c.hours)} h for a reply` : "the team replied last"}`,
    c.subject ? `Subject: ${c.subject}` : "",
    ...msgs,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Analyzes cases with Claude and stores the result. `extra` adds per-case text (e.g. Shopify orders). */
async function analyzeList(cases: AnyCase[], extra?: Map<string, string>, images?: Map<string, CaseImage[]>) {
  const ai = await getAi();
  if (!ai) throw new Error("Claude не е свързан. Добави ключа в Настройки → Интеграции.");
  if (!cases.length) return 0;
  await ensureThreads(cases.map((c) => c.id));

  // Remember which message each analysis was made for.
  const basisRows = await db
    .select({ id: conversations.id, at: conversations.lastMessageAt })
    .from(conversations)
    .where(inArray(conversations.id, cases.map((c) => c.id)));
  const basis = new Map(basisRows.map((r) => [r.id, r.at]));
  const ids = cases.map((c) => c.id);
  const [notes, newest] = await Promise.all([describedImages(ids), newestAttachment(ids)]);

  const batches: AnyCase[][] = [];
  for (let i = 0; i < cases.length; i += BATCH) batches.push(cases.slice(i, i + BATCH));

  let analyzed = 0;
  await Promise.all(
    batches.map(async (batch) => {
      const texts = await Promise.all(
        batch.map(async (c) => {
          const note = notes.get(c.id);
          // Without the orders block, say so: Кейси must not take "not looked up" for "doesn't exist".
          const more = extra?.get(c.id) ?? `<shopify_orders>not checked for this conversation (the order may well exist)</shopify_orders>`;
          return [await threadText(c), note ? `<customer_images_described>\n${note}\n</customer_images_described>` : "", more].filter(Boolean).join("\n\n");
        }),
      );
      // Images only for cases whose images aren't described yet.
      const sent = batch.map((c) => (notes.has(c.id) ? [] : (images?.get(c.id) ?? [])));
      const res = await ai.fastClient.messages.parse({
        model: ai.fastModel,
        max_tokens: 8000,
        output_config: { effort: "low", format: zodOutputFormat(Analysis) },
        system: [{ type: "text", text: ANALYZE_SYSTEM, cache_control: { type: "ephemeral" } }],
        messages: [
          {
            role: "user",
            content: texts.flatMap((t, i): Anthropic.ContentBlockParam[] => [
              { type: "text", text: `<conversation index="${i}">\n${t}\n</conversation>` },
              ...imageBlocks(sent[i].map((im) => ({ ...im, label: `Conversation ${i}: ${im.label}` }))),
            ]),
          },
        ],
      });
      logUsage("analysis", res);
      for (const a of res.parsed_output?.cases ?? []) {
        const c = batch[a.index];
        if (!c) continue;
        const row = {
          basis: basis.get(c.id) ?? new Date(),
          summary: a.summary.slice(0, 300),
          intent: a.intent as Intent,
          mood: a.mood as Mood,
          urgency: a.urgency,
          nextStep: a.next_step.slice(0, 160),
          warning: a.warning?.trim().slice(0, 240) || null,
          spam: a.spam,
          spamReason: a.spam ? a.spam_reason?.trim().slice(0, 240) || null : null,
          // New analysis, new options.
          options: null,
          lang: a.language.slice(0, 8),
          // A fresh description when the images were sent; otherwise the saved one stays.
          ...(sent[a.index]?.length && a.image_note?.trim() ? { imageNote: a.image_note.trim().slice(0, 400), imageBasis: newest.get(c.id) ?? new Date() } : {}),
          createdAt: new Date(),
        };
        await db
          .insert(conversationInsights)
          .values({ conversationId: c.id, ...row })
          .onConflictDoUpdate({ target: conversationInsights.conversationId, set: row });
        analyzed++;
        // Tie the chat to the orders the customer named (number, email, phone, or a name to suggest).
        void import("@/lib/links/service")
          .then(({ detectLinks }) => detectLinks(c.id, { holder: a.order_holder, imageOrders: a.image_orders }))
          .catch((e) => console.error("[links]", e instanceof Error ? e.message : e));
      }
    }),
  );
  return analyzed;
}

/** Analyzes the queue's cases that are new or changed. Returns how many were analyzed. */
export async function analyzeQueue() {
  const scope = await getProfileScope();
  const key = scope?.profile?.id ?? "all";
  if (running.has(key)) return { analyzed: 0, busy: true };
  running.add(key);
  try {
    const queue = await getQueue(scope);
    const todo = queue.filter((c) => !c.insight);
    if (!todo.length) return { analyzed: 0 };
    await ensureThreads(todo.map((c) => c.id));
    // Up to two of each customer's latest images, so "is this one in stock?" with a screenshot makes sense.
    const withFiles = await db
      .select({ id: messages.id, conversationId: messages.conversationId, kind: messages.kind, createdAt: messages.createdAt, attachments: messages.attachments })
      .from(messages)
      .where(and(inArray(messages.conversationId, todo.map((c) => c.id)), eq(messages.kind, "inbound"), sql`jsonb_array_length(${messages.attachments}) > 0`));
    const images = new Map<string, CaseImage[]>();
    const described = await describedImages(todo.map((c) => c.id));
    await Promise.all(
      todo.map(async (c) => {
        if (described.has(c.id)) return;
        const own = withFiles.filter((m) => m.conversationId === c.id).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
        if (own.length) images.set(c.id, await customerImages(own, 2));
      }),
    );
    return { analyzed: await analyzeList(todo, undefined, images) };
  } finally {
    running.delete(key);
  }
}

/**
 * Looks at customers waiting longer than STALE_DAYS that Кейси never analyzed (the queue covers only the
 * last two weeks), so the ones that aren't customers leave the working views. Text only, no images.
 */
export async function analyzeStale(limit = 500, onProgress?: (done: number, total: number) => void) {
  const stale = new Date(Date.now() - STALE_DAYS * 24 * HOUR);
  const rows = await loadCases(
    and(eq(conversations.status, "open"), eq(conversations.spam, false), isNotNull(conversations.waitingSince), lt(conversations.waitingSince, stale)),
    limit,
  );
  const todo = rows.filter((c) => !c.insight);
  let analyzed = 0;
  for (let i = 0; i < todo.length; i += 36) {
    analyzed += await analyzeList(todo.slice(i, i + 36));
    onProgress?.(Math.min(i + 36, todo.length), todo.length);
  }
  return { analyzed, total: todo.length };
}

/** The assistant's view of one conversation, analyzed now (with its Shopify orders) if missing or out of date. */
export async function caseInsight(conversationId: string): Promise<CaseInsight | null> {
  const [c] = await loadCases(eq(conversations.id, conversationId), 1);
  if (!c) throw new Error("Разговорът не е намерен.");
  // Analyses from before Кейси looked for spam get one more read.
  if (c.insight && c.insight.spam !== null) return c.insight;
  const { caseContext } = await import("./draft");
  const ctx = await caseContext(conversationId, null).catch(() => null);
  await analyzeList(
    [c],
    ctx ? new Map([[c.id, `${ctx.ordersBlock}\n\n${ctx.historyBlock}`]]) : undefined,
    ctx ? new Map([[c.id, ctx.images]]) : undefined,
  );
  const [after] = await loadCases(eq(conversations.id, conversationId), 1);
  return after?.insight ?? null;
}

/* ───────────── Chat about one case ───────────── */

/** The team's knowledge base as a cached system block (none when it's empty). */
async function kbBlock(): Promise<Anthropic.TextBlockParam[]> {
  const { kbSystemBlock } = await import("@/lib/kb/service");
  const text = await kbSystemBlock();
  return text ? [{ type: "text", text, cache_control: { type: "ephemeral" } }] : [];
}

const ASK_SYSTEM = `You are "Кейси", the AI assistant of a small customer support team for online stores. An agent has a conversation with a customer open and asks you about it. You see the thread, the customer's other conversations with the team, the customer's Shopify orders and the latest images the customer sent (screenshots, product photos, photos of damaged items): look at them and use what they show, e.g. which product a screenshot is of.

Answer in Bulgarian, informally ("ти"), like a helpful colleague: short and concrete, plain text, no markdown headings; a short list only when it really helps. Use only facts from the data; if something isn't there, say you don't see it. If asked to write a reply to the customer, write it in Bulgarian, ready to paste (the agent translates it before sending). You can't take actions yourself: suggest what the agent should do.`;

/** The customer's images go at the start of the chat (cached with it), so every question can use them. */
function withImages(history: { role: "user" | "assistant"; content: string }[], images: CaseImage[]): Anthropic.MessageParam[] {
  if (!images.length || history[0]?.role !== "user") return history;
  const blocks = imageBlocks(images);
  const last = blocks.at(-1);
  if (last?.type === "image") last.cache_control = { type: "ephemeral" };
  return [{ role: "user", content: [...blocks, { type: "text", text: history[0].content }] }, ...history.slice(1)];
}

export async function askCasey(conversationId: string, history: { role: "user" | "assistant"; content: string }[], agentName: string | null) {
  const ai = await getAi();
  if (!ai) throw new Error("Claude не е свързан. Добави ключа в Настройки → Интеграции.");
  const { caseContext } = await import("./draft");
  const [{ context, ordersBlock, historyBlock, thread, images }, kb] = await Promise.all([caseContext(conversationId, agentName), kbBlock()]);
  const data = `<context>\n${context}\n</context>\n\n${ordersBlock}\n\n${historyBlock}\n\n<conversation>\n${thread}\n</conversation>`;
  const res = await ai.client.messages.create({
    model: ai.model,
    max_tokens: 4000,
    output_config: { effort: "low" },
    system: [{ type: "text", text: ASK_SYSTEM }, ...kb, { type: "text", text: data, cache_control: { type: "ephemeral" } }],
    messages: withImages(history.slice(-12), images),
  });
  logUsage("ask", res);
  if (res.stop_reason === "refusal") throw new Error("Кейси отказа да отговори на това.");
  const text = res.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("")
    .trim();
  if (!text) throw new Error("Кейси не върна отговор.");
  return text;
}

/* ───────────── What the assistant says ───────────── */

const BRIEF_SYSTEM = `You are "Кейси", the friendly AI assistant of a small customer support team. You speak Bulgarian, informally and warmly, like a helpful colleague sitting next to the agent ("ти", not "Вие"). The agent opens your dashboard and you tell them, out loud, how things stand and where to start.

Write 2–3 short sentences, at most ~320 characters, plain text, no lists, no markdown, at most one emoji. Use the real numbers and name the one to three most important cases by the customer's first name and what they need. Be concrete and encouraging, never dramatic. If nothing is waiting, say so and cheer them up.`;

const briefCache = new Map<string, { at: number; text: string }>();
/** The same facts get the same greeting for a while; any change (a new case, a reply) makes a new one. */
const BRIEF_TTL = 2 * HOUR;

export async function assistantBriefing(agentName: string | null) {
  const ai = await getAi();
  if (!ai) throw new Error("Claude не е свързан. Добави ключа в Настройки → Интеграции.");
  const scope = await getProfileScope();
  const [stats, queue] = await Promise.all([getStats(scope), getQueue(scope)]);
  const top = [...queue].sort((a, b) => caseScore(b) - caseScore(a)).slice(0, 6);

  // Only what the greeting talks about: the hourly chart doesn't change what Кейси says.
  const key = JSON.stringify([
    scope?.profile?.id ?? "all",
    stats.waiting,
    stats.overDay,
    stats.newToday,
    stats.repliedToday,
    top.map((c) => [c.id, c.insight?.summary ?? ""]),
  ]);
  const hit = briefCache.get(key);
  if (hit && Date.now() - hit.at < BRIEF_TTL) return hit.text;

  const hourNow = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Sofia", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  const facts = [
    `Agent: ${agentName ?? "?"}; local time ${hourNow}:00${scope?.profile ? `; profile "${scope.profile.name}"` : ""}`,
    `Waiting for a reply: ${stats.waiting}; of them waiting over 24 h: ${stats.overDay}; new today: ${stats.newToday}; customers we already replied to today: ${stats.repliedToday}`,
    `Most important cases now:`,
    ...top.map((c) => {
      const h = Math.round((Date.now() - new Date(c.waitingSince).getTime()) / HOUR);
      const i = c.insight;
      return `- ${c.customer} (${c.store ?? "?"}), waiting ${h} h${i ? `: ${i.summary} [mood ${i.mood}, urgency ${i.urgency}; next: ${i.nextStep}]` : `: ${c.preview.slice(0, 160)}`}`;
    }),
  ].join("\n");

  const res = await ai.fastClient.messages.create({
    model: ai.fastModel,
    max_tokens: 2000,
    output_config: { effort: "low" },
    system: BRIEF_SYSTEM,
    messages: [{ role: "user", content: facts }],
  });
  logUsage("briefing", res);
  if (res.stop_reason === "refusal") throw new Error("Claude отказа да отговори.");
  const text = res.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("")
    .trim();
  if (!text) throw new Error("Claude не върна текст.");
  briefCache.set(key, { at: Date.now(), text });
  return text;
}


/* ───────────── Кейси mode: ways to answer ───────────── */

const OPTIONS_SYSTEM = `You are "Кейси", the AI assistant of a customer support team for online stores. For the open case, offer the agent exactly three different ways to answer, in Bulgarian:

- title: 2–5 words, what the answer does ("Изпрати проследяване", "Предложи замяна с L").
- detail: one short sentence on what the reply will say or do.
- instructions: the brief for the writer who drafts the reply: what to say, what to offer or decline, in Bulgarian.
- recommended: true for exactly one, the best choice.
- action: "reply" for an answer to write; "close" to close the case without replying (nothing left to say, a thank-you, already solved); "spam" to mark it as spam. Only "reply" options get a written answer.

If the case is a notice from a platform (e.g. a Shopify customer complaint) about a customer who has their own conversation with us, "reply" options are written to the customer in their own conversation (not to the platform): phrase them that way. If the customer has no conversation here, say a new email to them is needed.

If your analysis says it's likely spam, make the options fit that (e.g. close without a reply, mark as spam, or one short polite reply in case it's real).

Make the three really different (e.g. solve it now / ask for what's missing / a goodwill gesture or a polite no). Use the thread, the Shopify orders and the customer's images. Never offer refunds, discounts or cancellations the data doesn't support without saying the agent must confirm them.

If you're given how this team handled similar cases before, follow their habits: recommend what they usually choose and phrase options the way they do.`;

const Options = z.object({
  options: z
    .array(z.object({ title: z.string(), detail: z.string(), instructions: z.string(), recommended: z.boolean(), action: z.enum(["reply", "close", "spam"]) }))
    .min(3)
    .max(3),
});

/** How the team handled cases like this before (newest first), as lines for the prompt. */
async function learnedExamples(intent: string) {
  const rows = await db
    .select()
    .from(caseyChoices)
    .where(eq(caseyChoices.intent, intent))
    .orderBy(desc(caseyChoices.createdAt))
    .limit(12);
  return rows.map(
    (r) =>
      `- Case (${r.mood}): ${r.summary} → the agent ${r.custom ? `wrote their own: "${r.chosen}"` : r.tookRecommended ? `took the recommended "${r.chosen}"` : `chose "${r.chosen}" over the recommended "${r.recommended ?? "?"}"`}`,
  );
}

const optionsRunning = new Map<string, Promise<CaseyOption[]>>();

/** Three ways to answer the case (cached until the customer writes again). */
export async function caseOptions(conversationId: string): Promise<{ insight: CaseInsight; options: CaseyOption[]; past: PastCase[]; relay: Relay | null }> {
  const [insight, { cases: past, relay }] = await Promise.all([caseInsight(conversationId), customerHistory(conversationId)]);
  if (!insight) throw new Error("Няма какво да анализирам тук.");
  const [row] = await db.select({ options: conversationInsights.options }).from(conversationInsights).where(eq(conversationInsights.conversationId, conversationId));
  if (row?.options?.length === 3) return { insight, options: row.options, past, relay };

  let job = optionsRunning.get(conversationId);
  if (!job) {
    job = (async () => {
      const ai = await getAi();
      if (!ai) throw new Error("Claude не е свързан. Добави ключа в Настройки → Интеграции.");
      const { caseContext } = await import("./draft");
      const [{ context, ordersBlock, historyBlock, thread, images }, learned, kb] = await Promise.all([caseContext(conversationId, null), learnedExamples(insight.intent), kbBlock()]);
      const text = [
        `<context>\n${context}\n</context>`,
        ordersBlock,
        historyBlock,
        `<conversation>\n${thread}\n</conversation>`,
        `<your_analysis>\n${insight.summary}\nIntent: ${insight.intent}; mood: ${insight.mood}; urgency ${insight.urgency}/5; next step you suggested: ${insight.nextStep}${insight.warning ? `\nWarning: ${insight.warning}` : ""}${insight.spam ? `\nLikely spam: ${insight.spamReason ?? "yes"}` : ""}\n</your_analysis>`,
        learned.length ? `<how_the_team_handled_similar_cases>\n${learned.join("\n")}\n</how_the_team_handled_similar_cases>` : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      const res = await ai.client.messages.parse({
        model: ai.model,
        max_tokens: 8000,
        output_config: { effort: "low", format: zodOutputFormat(Options) },
        system: [{ type: "text", text: OPTIONS_SYSTEM }, ...kb],
        messages: [{ role: "user", content: [...imageBlocks(images), { type: "text", text }] }],
      });
      logUsage("options", res);
      const raw = res.parsed_output?.options;
      if (!raw || raw.length !== 3) throw new Error("Кейси не успя да измисли опции. Опитай пак.");
      // Exactly one recommended: the first one flagged, else the first.
      const pick = Math.max(0, raw.findIndex((o) => o.recommended));
      const options: CaseyOption[] = raw.map((o, i) => ({
        title: o.title.slice(0, 60),
        detail: o.detail.slice(0, 220),
        instructions: o.instructions.slice(0, 800),
        recommended: i === pick,
        action: o.action,
      }));
      // Recommended first.
      options.sort((a, b) => Number(b.recommended) - Number(a.recommended));
      await db.update(conversationInsights).set({ options }).where(eq(conversationInsights.conversationId, conversationId));
      return options;
    })().finally(() => optionsRunning.delete(conversationId));
    optionsRunning.set(conversationId, job);
  }
  return { insight, options: await job, past, relay };
}

/** Remembers what the agent chose, so later options follow the team's habits. */
export async function recordChoice(input: { conversationId: string; chosen: string; custom: boolean }) {
  const [row] = await db
    .select({ intent: conversationInsights.intent, mood: conversationInsights.mood, summary: conversationInsights.summary, options: conversationInsights.options })
    .from(conversationInsights)
    .where(eq(conversationInsights.conversationId, input.conversationId));
  if (!row) return;
  const recommended = row.options?.find((o) => o.recommended)?.title ?? null;
  const scope = await getProfileScope();
  await db.insert(caseyChoices).values({
    conversationId: input.conversationId,
    profileId: scope?.profile?.id ?? null,
    intent: row.intent,
    mood: row.mood,
    summary: row.summary,
    recommended,
    chosen: input.chosen.slice(0, 500),
    custom: input.custom,
    tookRecommended: !input.custom && input.chosen === recommended,
  });
}

/* ───────────── Кейси mode: the run's queue ───────────── */

export type CaseyOrder = "urgent" | "stores" | "oldest" | "newest";
export type CaseyQueueItem = {
  id: string;
  customer: string;
  channelType: string;
  storeId: string | null;
  store: string | null;
  storeColor: string | null;
  waitingSince: string | null;
  lastMessageAt: string;
  mood: Mood | null;
  urgency: number | null;
};

/**
 * The cases for a Кейси mode run: open and waiting for us, whose last message is from `since` on,
 * in the order the agent picked. For "urgent", cases Кейси hasn't read yet are read first (up to 48).
 */
export async function caseyQueue(opts: { order: CaseyOrder; since: Date | null; until?: Date | null; storeOrder: string[]; analyze: boolean; only?: string | null }) {
  const scope = await getProfileScope();
  const where = and(
    eq(conversations.status, "open"),
    eq(conversations.spam, false),
    isNotNull(conversations.waitingSince),
    opts.since ? gte(conversations.lastMessageAt, opts.since) : undefined,
    opts.until ? lt(conversations.lastMessageAt, opts.until) : undefined,
    sql`not ${noiseSql}`,
    scopeWhere(scope),
  );
  // Every store counts all its waiting cases (no cap), even when the run is about one of them.
  const counted = await db
    .select({ storeId: stores.id, name: stores.name, color: stores.color, count: sql<number>`count(*)`.mapWith(Number) })
    .from(conversations)
    .innerJoin(channels, eq(channels.id, conversations.channelId))
    .leftJoin(stores, eq(stores.id, channels.storeId))
    .where(where)
    .groupBy(stores.id, stores.name, stores.color);
  const counts = new Map(counted.map((c) => [c.storeId ?? "none", { name: c.name ?? "Без магазин", color: c.color, count: c.count }]));
  // One store: filter in the query, so a busy store isn't cut off by the other stores' newer cases.
  const runWhere = !opts.only ? where : opts.only === "none" ? and(where, isNull(channels.storeId)) : and(where, eq(channels.storeId, opts.only));
  let rows = await loadCases(runWhere, 300);
  if (opts.order === "urgent" && opts.analyze) {
    const todo = rows.filter((r) => !r.insight).slice(0, 48);
    if (todo.length) {
      await ensureThreads(todo.map((c) => c.id));
      await analyzeList(todo.map((r) => ({ ...r, waitingSince: r.waitingSince ?? r.lastMessageAt })));
      rows = await loadCases(runWhere, 300);
    }
  }

  const waited = (r: (typeof rows)[number]) => new Date(r.waitingSince ?? r.lastMessageAt).getTime();
  const sorted = [...rows];
  if (opts.order === "urgent") {
    const score = (r: (typeof rows)[number]) => caseScore({ ...r, waitingSince: r.waitingSince ?? r.lastMessageAt });
    sorted.sort((a, b) => score(b) - score(a));
  } else if (opts.order === "oldest") sorted.sort((a, b) => waited(a) - waited(b));
  else if (opts.order === "newest") sorted.sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
  else {
    // By store, in the agent's order (stores they haven't placed go last, by name); oldest first inside each.
    const rank = (id: string | null) => {
      const i = id ? opts.storeOrder.indexOf(id) : -1;
      return i < 0 ? 1e6 : i;
    };
    sorted.sort((a, b) => rank(a.storeId) - rank(b.storeId) || (a.store ?? "~").localeCompare(b.store ?? "~") || waited(a) - waited(b));
  }

  const items: CaseyQueueItem[] = sorted.map((r) => ({
    id: r.id,
    customer: r.customer,
    channelType: r.channelType,
    storeId: r.storeId,
    store: r.store,
    storeColor: r.storeColor,
    waitingSince: r.waitingSince,
    lastMessageAt: r.lastMessageAt,
    mood: r.insight?.mood ?? null,
    urgency: r.insight?.urgency ?? null,
  }));
  // Every store the agent works with is listed (with 0 when nothing waits), so the order can be set ahead.
  const storeMap = new Map<string, { id: string; name: string; color: string | null; count: number }>();
  const allStores = await db.select({ id: stores.id, name: stores.name, color: stores.color }).from(stores);
  for (const st of allStores) if (!scope || scope.storeIds.has(st.id)) storeMap.set(st.id, { ...st, count: 0 });
  for (const [key, c] of counts) storeMap.set(key, { id: key, ...(storeMap.get(key) ?? c), count: c.count });
  return { items, stores: [...storeMap.values()].sort((a, b) => a.name.localeCompare(b.name)) };
}

export type CaseyPlanItem = CaseyQueueItem & { intent: Intent | null; score: number };

/**
 * Every customer waiting for us (not the non-customers), for Кейси's plan of action: the agent picks goals and
 * the plan is built from these in the browser. With `analyze`, recent cases Кейси hasn't read are read first
 * (up to 48), so "urgent", "where's my order" and "returns" know about them.
 */
export async function caseyPlanPool(opts: { only?: string | null; analyze: boolean }) {
  const scope = await getProfileScope();
  const where = and(
    eq(conversations.status, "open"),
    eq(conversations.spam, false),
    isNotNull(conversations.waitingSince),
    sql`not ${noiseSql}`,
    scopeWhere(scope),
    !opts.only ? undefined : opts.only === "none" ? isNull(channels.storeId) : eq(channels.storeId, opts.only),
  );
  let rows = await loadCases(where, 2000);
  if (opts.analyze) {
    const stale = Date.now() - STALE_DAYS * 24 * HOUR;
    const todo = rows.filter((r) => !r.insight && new Date(r.waitingSince ?? r.lastMessageAt).getTime() >= stale).slice(0, 48);
    if (todo.length) {
      await ensureThreads(todo.map((c) => c.id));
      await analyzeList(todo.map((r) => ({ ...r, waitingSince: r.waitingSince ?? r.lastMessageAt })));
      rows = await loadCases(where, 2000);
    }
  }
  const items: CaseyPlanItem[] = rows.map((r) => ({
    id: r.id,
    customer: r.customer,
    channelType: r.channelType,
    storeId: r.storeId,
    store: r.store,
    storeColor: r.storeColor,
    waitingSince: r.waitingSince,
    lastMessageAt: r.lastMessageAt,
    mood: r.insight?.mood ?? null,
    urgency: r.insight?.urgency ?? null,
    intent: r.insight?.intent ?? null,
    score: caseScore({ ...r, waitingSince: r.waitingSince ?? r.lastMessageAt }),
  }));
  return { items, unread: rows.filter((r) => !r.insight).length };
}

/** Кейси reminds the agent of a case they put off. */
export async function addReminder(conversationId: string, at: Date) {
  await db.insert(caseyReminders).values({ conversationId, remindAt: at });
}

/** Reminders that are due (each is handed out once). */
export async function takeDueReminders() {
  const due = await db
    .update(caseyReminders)
    .set({ firedAt: new Date() })
    .where(and(isNull(caseyReminders.firedAt), lt(caseyReminders.remindAt, new Date())))
    .returning({ id: caseyReminders.id, conversationId: caseyReminders.conversationId, remindAt: caseyReminders.remindAt });
  if (!due.length) return [];
  const convs = await db
    .select({ id: conversations.id, subject: conversations.subject, preview: conversations.lastMessagePreview, customer: customers.name, store: stores.name })
    .from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .innerJoin(channels, eq(channels.id, conversations.channelId))
    .leftJoin(stores, eq(stores.id, channels.storeId))
    .where(inArray(conversations.id, due.map((d) => d.conversationId)));
  return convs;
}
