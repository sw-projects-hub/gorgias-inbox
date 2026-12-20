import "server-only";
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  agentAccounts,
  agents,
  channels,
  conversations,
  conversationTags,
  customers,
  gorgiasAccounts,
  messages,
  tagAccounts,
  tags,
  type ChannelType,
  type ConversationStatus,
  type GorgiasAccount,
  type Priority,
} from "@/db/schema";
import { GorgiasError, gorgiasApi, messagePage, paginate, ticketPage, type GIntegration, type GMessage, type GTag, type GTicket, type GUser } from "./client";
import { configOf, listAccounts, type GorgiasConfig } from "./accounts";
import { syncStores } from "./stores";

/* ───────────── Mapping ───────────── */

export function mapChannelType(ch: string | null | undefined): ChannelType {
  switch (ch) {
    case "email":
    case "contact_form":
    case "help-center":
      return "email";
    case "facebook-messenger":
      return "facebook_messenger";
    case "facebook":
    case "facebook-mention":
    case "facebook-recommendations":
      return "facebook_comments";
    case "instagram-direct-message":
      return "instagram_dm";
    case "instagram-comment":
    case "instagram-ad-comment":
    case "instagram-mention":
      return "instagram_comments";
    case "chat":
      return "chat";
    default:
      return "other";
  }
}

export function mapPriority(p: string | null | undefined): Priority {
  if (p === "critical" || p === "urgent") return "urgent";
  if (p === "high") return "high";
  if (p === "low") return "low";
  return "normal";
}
export const toGorgiasPriority = (p: Priority) => (p === "urgent" ? "critical" : p);

function mapStatus(t: GTicket): ConversationStatus {
  if (t.status === "closed") return "closed";
  if (t.snooze_datetime && new Date(t.snooze_datetime) > new Date()) return "snoozed";
  const last = t.last_message_datetime ? Date.parse(t.last_message_datetime) : 0;
  const lastIn = t.last_received_message_datetime ? Date.parse(t.last_received_message_datetime) : 0;
  // We spoke last → waiting on the customer.
  return last > lastIn + 1000 ? "pending" : "open";
}

const PALETTE = ["#ef4444", "#f97316", "#eab308", "#10b981", "#0ea5e9", "#3b82f6", "#8b5cf6", "#ec4899", "#14b8a6", "#71717a"];
function colorFor(seed: string) {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length];
}
const AGENT_COLORS = ["#6366f1", "#ec4899", "#14b8a6", "#f97316", "#8b5cf6", "#0ea5e9", "#10b981", "#ef4444"];

const personName = (u: { name?: string | null; firstname?: string | null; lastname?: string | null; email?: string | null } | null | undefined) =>
  u?.name?.trim() || [u?.firstname, u?.lastname].filter(Boolean).join(" ").trim() || u?.email || "Без име";

function htmlToText(html: string) {
  return html
    .replace(/<(br|\/p|\/div|\/li)\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/* ───────────── Per-account context ───────────── */

/** Integrations are cached per account for the life of the server process. */
const integrationCache = new Map<string, Map<number, GIntegration>>();

export interface Ctx {
  cfg: GorgiasConfig;
  accountId: string;
  integrations: Map<number, GIntegration>;
}

export function ctxFor(cfg: GorgiasConfig): Ctx {
  let integrations = integrationCache.get(cfg.accountId);
  if (!integrations) integrationCache.set(cfg.accountId, (integrations = new Map()));
  return { cfg, accountId: cfg.accountId, integrations };
}

/* ───────────── Reference data: integrations → channels, users → agents, tags ───────────── */

const integrationLabel = (i: GIntegration, type: ChannelType) => {
  if (type === "email") return i.meta?.address || i.name || "Имейл";
  if (type.startsWith("instagram")) return i.meta?.instagram?.username ? `@${i.meta.instagram.username}` : i.name || "Instagram";
  return i.name || i.meta?.name || "Facebook";
};

const integrationTypes = (i: GIntegration): ChannelType[] => {
  const t = i.type.toLowerCase();
  if (["email", "gmail", "outlook"].includes(t)) return ["email"];
  if (t === "facebook") {
    const types: ChannelType[] = ["facebook_messenger", "facebook_comments"];
    if (i.meta?.instagram) types.push("instagram_dm", "instagram_comments");
    return types;
  }
  if (t === "instagram") return ["instagram_dm", "instagram_comments"];
  if (t.includes("chat")) return ["chat"];
  return [];
};

export async function syncReferenceData(ctx: Ctx) {
  const all: GIntegration[] = [];
  await paginate<GIntegration>(ctx.cfg, "/integrations", {}, (items) => void all.push(...items));
  for (const i of all) ctx.integrations.set(i.id, i);
  for (const i of all) {
    if (i.deactivated_datetime) continue;
    for (const type of integrationTypes(i)) await upsertChannel(ctx, type, i);
  }

  const users: GUser[] = [];
  await paginate<GUser>(ctx.cfg, "/users", {}, (items) => void users.push(...items));
  for (const u of users) await upsertAgent(ctx, u);

  const gTags: GTag[] = [];
  await paginate<GTag>(ctx.cfg, "/tags", {}, (items) => void gTags.push(...items));
  for (const t of gTags) await upsertTag(ctx, t);

  await syncStores(ctx);
}

async function upsertChannel(ctx: Ctx, type: ChannelType, i?: GIntegration) {
  const key = `${ctx.accountId}:${i?.id ?? "none"}:${type}`;
  const [existing] = await db.select({ id: channels.id }).from(channels).where(eq(channels.gorgiasKey, key));
  if (existing) return existing.id;
  const name = i ? integrationLabel(i, type) : ctx.cfg.domain;
  const [row] = await db
    .insert(channels)
    .values({
      type,
      provider: "gorgias",
      name,
      address: i ? (i.meta?.address ?? name) : `${ctx.cfg.domain}.gorgias.com`,
      status: "connected",
      color: colorFor(key),
      accountId: ctx.accountId,
      gorgiasIntegrationId: i?.id ?? null,
      gorgiasKey: key,
      lastSyncedAt: new Date(),
    })
    .onConflictDoNothing()
    .returning({ id: channels.id });
  if (row) return row.id;
  const [again] = await db.select({ id: channels.id }).from(channels).where(eq(channels.gorgiasKey, key));
  return again.id;
}

/** Agents are shared across stores by email. */
async function upsertAgent(ctx: Ctx, u: GUser) {
  if (!u.email) return null;
  const email = u.email.toLowerCase();
  const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(agents);
  const [a] = await db
    .insert(agents)
    .values({ name: personName(u), email, color: AGENT_COLORS[(n?.n ?? 0) % AGENT_COLORS.length] })
    .onConflictDoUpdate({ target: agents.email, set: { name: personName(u) } })
    .returning({ id: agents.id });
  await db
    .insert(agentAccounts)
    .values({ agentId: a.id, accountId: ctx.accountId, gorgiasId: u.id })
    .onConflictDoUpdate({ target: [agentAccounts.accountId, agentAccounts.gorgiasId], set: { agentId: a.id } });
  return a.id;
}

/** Tags are shared across stores by name, so "Връщане" is one tag in the inbox. */
export async function upsertTag(ctx: Ctx, t: GTag) {
  const [mapped] = await db
    .select({ id: tagAccounts.tagId })
    .from(tagAccounts)
    .where(and(eq(tagAccounts.accountId, ctx.accountId), eq(tagAccounts.gorgiasId, t.id)));
  if (mapped) return mapped.id;
  const [row] = await db
    .insert(tags)
    .values({ name: t.name, color: t.decoration?.color || colorFor(t.name) })
    .onConflictDoUpdate({ target: tags.name, set: { name: t.name } })
    .returning({ id: tags.id });
  await db.insert(tagAccounts).values({ tagId: row.id, accountId: ctx.accountId, gorgiasId: t.id }).onConflictDoNothing();
  return row.id;
}

/* ───────────── Tickets ───────────── */

async function agentIdFor(ctx: Ctx, gorgiasUserId: number | null | undefined) {
  if (!gorgiasUserId) return null;
  const [a] = await db
    .select({ id: agentAccounts.agentId })
    .from(agentAccounts)
    .where(and(eq(agentAccounts.accountId, ctx.accountId), eq(agentAccounts.gorgiasId, gorgiasUserId)));
  return a?.id ?? null;
}

async function upsertCustomer(ctx: Ctx, t: GTicket, type: ChannelType) {
  const c = t.customer;
  if (!c) return null;
  const name = personName(c);
  const loc = c.meta?.location_info;
  const values = {
    accountId: ctx.accountId,
    gorgiasId: c.id,
    name,
    email: c.email ?? null,
    location: loc?.city ? [loc.city, loc.country_name].filter(Boolean).join(", ") : null,
    ...(type.startsWith("instagram") && !c.email ? { instagramHandle: name.startsWith("@") ? name : `@${name}` } : {}),
    ...(type.startsWith("facebook") ? { facebookName: name } : {}),
  };
  const [row] = await db
    .insert(customers)
    .values(values)
    .onConflictDoUpdate({ target: [customers.accountId, customers.gorgiasId], set: values })
    .returning({ id: customers.id });
  return row.id;
}

const byTicket = (ctx: Ctx, gid: number) => and(eq(conversations.accountId, ctx.accountId), eq(conversations.gorgiasId, gid));

/** Upsert one ticket (not its messages). Returns the local conversation id, or null if skipped. */
export async function upsertTicket(ctx: Ctx, t: GTicket): Promise<string | null> {
  if (t.spam) {
    await db.delete(conversations).where(byTicket(ctx, t.id));
    return null;
  }
  const type = mapChannelType(t.channel);
  const customerId = await upsertCustomer(ctx, t, type);
  if (!customerId) return null;

  // Keep a channel the messages already resolved; otherwise use the per-type bucket.
  const [existing] = await db
    .select({
      id: conversations.id,
      channelId: conversations.channelId,
      gorgiasChannel: conversations.gorgiasChannel,
      unread: conversations.unread,
      lastMessageAt: conversations.lastMessageAt,
    })
    .from(conversations)
    .where(byTicket(ctx, t.id));
  let channelId = existing && existing.gorgiasChannel === t.channel ? existing.channelId : undefined;
  if (!channelId) {
    const integ = t.integrations?.find((i) => i.id && ctx.integrations.has(i.id));
    channelId = await upsertChannel(ctx, type, integ?.id ? ctx.integrations.get(integ.id) : undefined);
  }

  const status = mapStatus(t);
  const lastIn = t.last_received_message_datetime;
  const values = {
    accountId: ctx.accountId,
    gorgiasId: t.id,
    gorgiasChannel: t.channel,
    gorgiasUpdatedAt: new Date(t.updated_datetime),
    channelId,
    customerId,
    // DMs and comments get auto-generated subjects in Gorgias; the UI titles those by customer instead.
    subject: type === "email" || type === "other" ? t.subject : null,
    status,
    priority: mapPriority(t.priority),
    assigneeId: await agentIdFor(ctx, t.assignee_user?.id),
    // Read state is ours: new tickets follow Gorgias, later only a new customer message marks it unread.
    unread: existing ? existing.unread || (!!lastIn && new Date(lastIn) > existing.lastMessageAt) : !!t.is_unread,
    snoozedUntil: t.snooze_datetime ? new Date(t.snooze_datetime) : null,
    lastMessageAt: new Date(t.last_message_datetime ?? t.updated_datetime),
    lastMessagePreview: (t.excerpt ?? "").slice(0, 300),
    waitingSince: status === "open" && lastIn ? new Date(lastIn) : null,
    spam: false,
    createdAt: t.created_datetime ? new Date(t.created_datetime) : new Date(),
  };
  const [row] = await db
    .insert(conversations)
    .values(values)
    .onConflictDoUpdate({ target: [conversations.accountId, conversations.gorgiasId], set: values })
    .returning({ id: conversations.id });
  if (row && values.waitingSince) await recomputeWaiting(row.id);

  // Tags mirror Gorgias exactly.
  const tagIds: string[] = [];
  for (const tg of t.tags ?? []) tagIds.push(await upsertTag(ctx, tg));
  await db
    .delete(conversationTags)
    .where(and(eq(conversationTags.conversationId, row.id), tagIds.length ? notInArray(conversationTags.tagId, tagIds) : sql`true`));
  if (tagIds.length) {
    await db
      .insert(conversationTags)
      .values(tagIds.map((tagId) => ({ conversationId: row.id, tagId })))
      .onConflictDoNothing();
  }
  return row.id;
}

/* ───────────── Messages ───────────── */

/** Gorgias meta timestamps come without a zone ("2026-04-19T19:22:42.17"); they are UTC. */
const utcDate = (v?: string | null) => (v ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : v + "Z") : null);

/** The full email when the stripped text hides part of it (a quoted earlier message), else null. */
function fullTextOf(m: GMessage, body: string) {
  const full = (m.body_text || (m.body_html ? htmlToText(m.body_html) : "")).trim();
  return full.length > body.length + 40 ? full.slice(0, 20000) : null;
}

export async function upsertMessage(ctx: Ctx, conversationId: string, m: GMessage) {
  const note = m.public === false || m.channel === "internal-note";
  const out = !!m.from_agent;
  const body = (m.stripped_text || m.body_text || (m.body_html ? htmlToText(m.body_html) : "")).trim();
  const values = {
    conversationId,
    gorgiasId: m.id,
    kind: note ? ("note" as const) : out ? ("outbound" as const) : ("inbound" as const),
    authorType: out ? ("agent" as const) : ("customer" as const),
    agentId: out ? await agentIdFor(ctx, m.sender?.id) : null,
    body: body || "(празно съобщение)",
    bodyHtml: m.body_html,
    fullText: fullTextOf(m, body),
    subject: m.subject,
    senderName: m.sender ? personName(m.sender) : null,
    senderAddress: m.source?.from?.address ?? m.sender?.email ?? null,
    gorgiasChannel: m.channel,
    gorgiasIntegrationId: m.integration_id,
    source: m.source,
    externalId: m.message_id ?? null,
    hiddenAt: utcDate(m.meta?.hidden_datetime),
    deletedAt: utcDate(m.meta?.deleted_datetime),
    attachments: (m.attachments ?? [])
      .filter((a) => a.url)
      .map((a) => ({ name: a.name ?? "файл", url: a.url!, size: a.size ?? undefined, type: a.content_type ?? undefined })),
    createdAt: new Date(m.sent_datetime ?? m.created_datetime),
  };
  await db
    .insert(messages)
    .values(values)
    .onConflictDoUpdate({ target: [messages.conversationId, messages.gorgiasId], set: values });
}

/**
 * The customer waits since their first message after our last reply, not since their latest one: a
 * customer who wrote on the 9th and again on the 16th has waited since the 9th. Gorgias only gives the
 * latest, so this fixes it from the messages we have. Leaves conversations nobody waits on alone.
 */
export async function recomputeWaiting(conversationId: string) {
  await db.execute(sql`
    update ${conversations} c set waiting_since = least(c.waiting_since, first_in.at)
    from (
      select min(m.created_at) as at from ${messages} m
      where m.conversation_id = ${conversationId} and m.kind = 'inbound'
        and m.created_at > coalesce((select max(o.created_at) from ${messages} o where o.conversation_id = ${conversationId} and o.kind = 'outbound'), 'epoch'::timestamptz)
    ) first_in
    where c.id = ${conversationId} and c.waiting_since is not null and first_in.at is not null`);
}

/** Pull all messages of one ticket and pin the conversation to its real channel (integration). */
export async function syncTicketMessages(ctx: Ctx, conversationId: string, gorgiasTicketId: number) {
  const list = await gorgiasApi.ticketMessages(ctx.cfg, gorgiasTicketId);
  for (const m of list) await upsertMessage(ctx, conversationId, m);

  const integId = list.find((m) => m.integration_id)?.integration_id;
  const channelId = integId ? await channelForIntegration(ctx, conversationId, integId) : undefined;
  await db
    .update(conversations)
    .set({ messagesSyncedAt: new Date(), ...(channelId ? { channelId } : {}) })
    .where(eq(conversations.id, conversationId));
  await recomputeWaiting(conversationId);
}

/** The real channel (integration) of a conversation, from one of its messages. */
async function channelForIntegration(ctx: Ctx, conversationId: string, integId: number) {
  if (!ctx.integrations.has(integId)) await syncReferenceData(ctx).catch(() => {});
  const integ = ctx.integrations.get(integId);
  if (!integ) return undefined;
  const [conv] = await db
    .select({ gorgiasChannel: conversations.gorgiasChannel })
    .from(conversations)
    .where(eq(conversations.id, conversationId));
  return upsertChannel(ctx, mapChannelType(conv?.gorgiasChannel), integ);
}

/** Messages for a conversation opened in the UI. */
export async function syncConversationMessages(conversationId: string) {
  const [c] = await db
    .select({ accountId: conversations.accountId, gid: conversations.gorgiasId })
    .from(conversations)
    .where(eq(conversations.id, conversationId));
  if (!c?.accountId || !c.gid) return;
  const [account] = await db.select().from(gorgiasAccounts).where(eq(gorgiasAccounts.id, c.accountId));
  if (!account) return;
  await syncTicketMessages(ctxFor(configOf(account)), conversationId, c.gid);
}

/* ───────────── Sync runs ───────────── */

/** How far back the first sync goes; "Зареди по-стари" adds HISTORY_STEP_DAYS at a time. */
export const HISTORY_DAYS = Number(process.env.GORGIAS_HISTORY_DAYS ?? 60);
export const HISTORY_STEP_DAYS = 30;
/** Each run works this long, then returns; the inbox calls again right away while there's more. */
const RUN_BUDGET_MS = 20_000;

export const historyStart = (a: Pick<GorgiasAccount, "historyFrom">) =>
  a.historyFrom ?? new Date(Date.now() - HISTORY_DAYS * 86_400_000);

/** Conversations whose messages are missing or older than the ticket. */
const needsMessages = (accountId: string) =>
  and(
    eq(conversations.accountId, accountId),
    or(isNull(conversations.messagesSyncedAt), lt(conversations.messagesSyncedAt, conversations.gorgiasUpdatedAt)),
  );

type RunResult = { ok: true; changed: number; more: boolean } | { ok: false; error: string; changed: 0; more: false };

/**
 * One time-boxed run for an account, in this order:
 * 1. new and updated tickets since the last run;
 * 2. the history walk, page by page down to historyFrom (resumes where the last run stopped);
 * 3. messages for tickets that lack them, open ones first, newest first.
 */
async function syncAccount(account: GorgiasAccount, force: boolean): Promise<RunResult> {
  if (!force && account.syncRunningSince && Date.now() - account.syncRunningSince.getTime() < 2 * 60_000) {
    return { ok: false, error: "already-running", changed: 0, more: false };
  }
  const startedAt = new Date();
  const deadline = startedAt.getTime() + RUN_BUDGET_MS;
  await db
    .update(gorgiasAccounts)
    .set({ syncRunningSince: startedAt, lastRunAt: startedAt })
    .where(eq(gorgiasAccounts.id, account.id));

  const h = {
    historyFrom: historyStart(account),
    historyCursor: account.historyCursor,
    historyReached: account.historyReached,
    historyDone: account.historyDone,
    historyEnd: account.historyEnd,
  };
  let maxSeen = account.syncCursor?.getTime() ?? 0;
  let changed = 0;

  try {
    const ctx = ctxFor(configOf(account));
    // Channels, agents, tags and stores change rarely: on the first run, and on every manual sync.
    if (force || !account.syncCursor || ctx.integrations.size === 0) await syncReferenceData(ctx);

    // 1. What changed since last time.
    if (account.syncCursor) {
      const floor = account.syncCursor.getTime();
      await paginate<GTicket>(ctx.cfg, "/tickets", { order_by: "updated_datetime:desc" }, async (items) => {
        for (const t of items) {
          const updated = Date.parse(t.updated_datetime);
          if (updated <= floor) return true;
          maxSeen = Math.max(maxSeen, updated);
          if (await upsertTicket(ctx, t)) changed++;
        }
      }, 50);
    }

    // 2. History, down to historyFrom.
    while (!h.historyDone && Date.now() < deadline) {
      let page;
      try {
        page = await ticketPage(ctx.cfg, h.historyCursor ?? undefined);
      } catch (e) {
        // A stale cursor: start over from the newest (upserts are idempotent).
        if (h.historyCursor && e instanceof GorgiasError && e.status >= 400 && e.status < 500 && e.status !== 429) {
          h.historyCursor = null;
          continue;
        }
        throw e;
      }
      let reachedFloor = false;
      for (const t of page.data ?? []) {
        const updated = Date.parse(t.updated_datetime);
        maxSeen = Math.max(maxSeen, updated);
        if (updated < h.historyFrom.getTime()) {
          reachedFloor = true;
          break;
        }
        if (await upsertTicket(ctx, t)) changed++;
        if (!h.historyReached || updated < h.historyReached.getTime()) h.historyReached = new Date(updated);
      }
      const next = page.meta?.next_cursor;
      if (reachedFloor) {
        // Keep the cursor on this page: "Зареди по-стари" continues from here.
        h.historyDone = true;
      } else if (!next || !page.data?.length) {
        h.historyDone = true;
        h.historyEnd = true;
        h.historyCursor = null;
      } else {
        h.historyCursor = next;
      }
      // Save progress as we go, so an interrupted run doesn't redo pages.
      await db.update(gorgiasAccounts).set({ ...h, syncCursor: maxSeen ? new Date(maxSeen) : null }).where(eq(gorgiasAccounts.id, account.id));
    }

    // 3a. Messages in bulk: walk /messages (100 per call) down to historyFrom.
    const m = {
      messagesCursor: account.messagesCursor,
      messagesReached: account.messagesReached,
      messagesDone: account.messagesDone,
      messagesWalkStart: account.messagesWalkStart ?? new Date(),
    };
    const markCovered = async (since: Date) =>
      db
        .update(conversations)
        .set({ messagesSyncedAt: m.messagesWalkStart })
        .where(
          and(
            eq(conversations.accountId, account.id),
            isNull(conversations.messagesSyncedAt),
            gte(conversations.createdAt, since),
          ),
        );
    while (h.historyDone && !m.messagesDone && Date.now() < deadline) {
      let page;
      try {
        page = await messagePage(ctx.cfg, m.messagesCursor ?? undefined);
      } catch (e) {
        if (m.messagesCursor && e instanceof GorgiasError && e.status >= 400 && e.status < 500 && e.status !== 429) {
          m.messagesCursor = null;
          continue;
        }
        throw e;
      }
      const items = page.data ?? [];
      const ticketIds = [...new Set(items.map((x) => x.ticket_id).filter(Boolean))];
      const convs = ticketIds.length
        ? await db
            .select({ id: conversations.id, gid: conversations.gorgiasId, channelId: conversations.channelId })
            .from(conversations)
            .where(and(eq(conversations.accountId, account.id), inArray(conversations.gorgiasId, ticketIds)))
        : [];
      const convByTicket = new Map(convs.map((c) => [c.gid, c.id]));
      const pinned = new Set<string>();
      let reachedFloor = false;
      for (const msg of items) {
        const created = Date.parse(msg.created_datetime);
        if (created < h.historyFrom.getTime()) {
          reachedFloor = true;
          break;
        }
        if (!m.messagesReached || created < m.messagesReached.getTime()) m.messagesReached = new Date(created);
        const convId = convByTicket.get(msg.ticket_id);
        if (!convId) continue; // spam or a ticket outside the loaded range
        await upsertMessage(ctx, convId, msg);
        if (msg.integration_id && !pinned.has(convId)) {
          pinned.add(convId);
          const channelId = await channelForIntegration(ctx, convId, msg.integration_id);
          if (channelId) await db.update(conversations).set({ channelId }).where(eq(conversations.id, convId));
        }
      }
      const next = page.meta?.next_cursor;
      if (reachedFloor || !next || !items.length) {
        m.messagesDone = true;
        if (!reachedFloor) m.messagesCursor = null;
        // Everything created since historyFrom now has all its messages.
        await markCovered(h.historyFrom);
      } else {
        m.messagesCursor = next;
        // Tickets created after the oldest message seen have all their messages.
        if (m.messagesReached) await markCovered(m.messagesReached);
      }
      await db.update(gorgiasAccounts).set(m).where(eq(gorgiasAccounts.id, account.id));
    }

    // 3b. Per ticket, for whatever the walk didn't cover (updated tickets, older ones), with the time left.
    while (m.messagesDone && Date.now() < deadline) {
      const batch = await db
        .select({ id: conversations.id, gid: conversations.gorgiasId })
        .from(conversations)
        .where(needsMessages(account.id))
        .orderBy(sql`case when ${conversations.status} in ('open','pending') then 0 else 1 end`, desc(conversations.lastMessageAt))
        .limit(10);
      if (!batch.length) break;
      for (const c of batch) {
        if (Date.now() >= deadline) break;
        try {
          await syncTicketMessages(ctx, c.id, c.gid!);
        } catch (e) {
          if (e instanceof GorgiasError && e.status === 404) {
            await db.delete(conversations).where(eq(conversations.id, c.id));
          } else if (e instanceof GorgiasError && e.status !== 429 && e.status < 500) {
            // Don't retry this one every run; opening it in the UI tries again.
            await db.update(conversations).set({ messagesSyncedAt: new Date() }).where(eq(conversations.id, c.id));
          } else throw e;
        }
      }
    }

    const [pending] = await db.select({ n: count() }).from(conversations).where(needsMessages(account.id));
    await db
      .update(gorgiasAccounts)
      .set({
        ...h,
        ...m,
        syncCursor: maxSeen ? new Date(maxSeen) : account.syncCursor,
        lastSuccessAt: new Date(),
        lastError: null,
        syncRunningSince: null,
      })
      .where(eq(gorgiasAccounts.id, account.id));
    return { ok: true, changed, more: !h.historyDone || !m.messagesDone || pending.n > 0 };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db
      .update(gorgiasAccounts)
      .set({ lastError: msg, syncRunningSince: null, syncCursor: maxSeen ? new Date(maxSeen) : account.syncCursor })
      .where(eq(gorgiasAccounts.id, account.id));
    return { ok: false, error: msg, changed: 0, more: false };
  }
}

/** Move every account's history start back by HISTORY_STEP_DAYS. Returns the new oldest date. */
export async function extendHistory() {
  const accounts = await listAccounts();
  let oldest: Date | null = null;
  for (const a of accounts) {
    if (a.historyEnd) continue;
    const from = new Date(historyStart(a).getTime() - HISTORY_STEP_DAYS * 86_400_000);
    // Both walks continue from where they stopped, down to the new date.
    await db
      .update(gorgiasAccounts)
      .set({ historyFrom: from, historyDone: false, messagesDone: false })
      .where(eq(gorgiasAccounts.id, a.id));
    if (!oldest || from < oldest) oldest = from;
  }
  return oldest;
}

/** Sync every connected account (or one). Accounts run in parallel; each has its own rate limit. */
export async function runGorgiasSync({ force = false, accountId }: { force?: boolean; accountId?: string } = {}) {
  const accounts = (await listAccounts()).filter((a) => !accountId || a.id === accountId);
  if (!accounts.length) return { ok: false as const, error: "not-configured", changed: 0, errors: [] as string[], more: false };
  const results = await Promise.all(accounts.map((a) => syncAccount(a, force).then((r) => ({ ...r, name: a.name }))));
  const more = results.some((r) => r.more);
  const errors = results.flatMap((r) => (!r.ok && r.error !== "already-running" ? [`${r.name}: ${r.error}`] : []));
  const changed = results.reduce((n, r) => n + r.changed, 0);
  if (errors.length === results.length) return { ok: false as const, error: errors.join("; "), changed, errors, more: false };
  return { ok: true as const, changed, errors, more };
}

/** Remove the demo data (rows not linked to Gorgias). */
export async function clearDemoData() {
  await db.delete(conversations).where(isNull(conversations.accountId));
  await db.delete(channels).where(isNull(channels.accountId));
  await db.delete(customers).where(isNull(customers.accountId));
  const usedTags = db.select({ id: tagAccounts.tagId }).from(tagAccounts);
  await db.delete(tags).where(notInArray(tags.id, usedTags));
  const linkedAgents = db.select({ id: agentAccounts.agentId }).from(agentAccounts);
  const assigned = db.select({ id: conversations.assigneeId }).from(conversations).where(isNotNull(conversations.assigneeId));
  // Agents who can sign in stay (an admin who isn't a Gorgias user, for one).
  await db.delete(agents).where(and(notInArray(agents.id, linkedAgents), notInArray(agents.id, assigned), isNull(agents.passwordHash)));
}
