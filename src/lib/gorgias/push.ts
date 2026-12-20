import "server-only";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import {
  agentAccounts,
  agents,
  conversations,
  conversationTags,
  customers,
  gorgiasAccounts,
  messages,
  tagAccounts,
  tags,
  type Priority,
} from "@/db/schema";
import { gorgiasApi } from "./client";
import { configOf } from "./accounts";
import { ctxFor, toGorgiasPriority, upsertMessage, upsertTag, upsertTicket, type Ctx } from "./sync";

type Linked = { id: string; gid: number; ctx: Ctx; accountName: string };

/** Conversations that came from Gorgias, each with the context of its own account. */
async function linked(conversationIds: string[]): Promise<Linked[]> {
  const rows = await db
    .select({ id: conversations.id, gid: conversations.gorgiasId, account: gorgiasAccounts })
    .from(conversations)
    .innerJoin(gorgiasAccounts, eq(gorgiasAccounts.id, conversations.accountId))
    .where(and(inArray(conversations.id, conversationIds), isNotNull(conversations.gorgiasId)));
  const ctxs = new Map<string, Ctx>();
  return rows.map((r) => {
    let ctx = ctxs.get(r.account.id);
    if (!ctx) ctxs.set(r.account.id, (ctx = ctxFor(configOf(r.account))));
    return { id: r.id, gid: r.gid!, ctx, accountName: r.account.name };
  });
}

/** PUT the same change on every linked ticket (in its own account), then mirror Gorgias' answer. */
async function updateAll(conversationIds: string[], body: Record<string, unknown> | ((c: Linked) => Promise<Record<string, unknown>>)) {
  for (const c of await linked(conversationIds)) {
    const payload = typeof body === "function" ? await body(c) : body;
    const t = await gorgiasApi.updateTicket(c.ctx.cfg, c.gid, payload);
    await upsertTicket(c.ctx, t);
  }
}

export const pushStatus = (ids: string[], status: "open" | "closed") =>
  updateAll(ids, { status, ...(status === "open" ? { snooze_datetime: null } : {}) });

export const pushSpam = (ids: string[], spam: boolean) => updateAll(ids, { spam });

export const pushSnooze = (ids: string[], until: Date) => updateAll(ids, { snooze_datetime: until.toISOString() });

export const pushPriority = (ids: string[], p: Priority) => updateAll(ids, { priority: toGorgiasPriority(p) });

async function gorgiasUserId(agentId: string, accountId: string) {
  const [m] = await db
    .select({ gid: agentAccounts.gorgiasId })
    .from(agentAccounts)
    .where(and(eq(agentAccounts.agentId, agentId), eq(agentAccounts.accountId, accountId)));
  return m?.gid ?? null;
}

export async function pushAssignee(ids: string[], agentId: string | null) {
  const [agent] = agentId ? await db.select({ name: agents.name }).from(agents).where(eq(agents.id, agentId)) : [];
  await updateAll(ids, async (c) => {
    if (!agentId) return { assignee_user: null };
    const gid = await gorgiasUserId(agentId, c.ctx.accountId);
    if (!gid) throw new Error(`${agent?.name ?? "Агентът"} няма достъп до „${c.accountName}“ в Gorgias.`);
    return { assignee_user: { id: gid } };
  });
}

/** Make sure the tag exists in this account's Gorgias; returns its name. */
async function ensureTagInAccount(ctx: Ctx, tagId: string) {
  const [t] = await db.select().from(tags).where(eq(tags.id, tagId));
  if (!t) throw new Error("Няма такъв таг.");
  const [m] = await db
    .select()
    .from(tagAccounts)
    .where(and(eq(tagAccounts.tagId, tagId), eq(tagAccounts.accountId, ctx.accountId)));
  if (!m) {
    const g = await gorgiasApi.createTag(ctx.cfg, t.name, t.color);
    await upsertTag(ctx, g);
  }
  return t.name;
}

/** Create a tag in every connected account (so it can be used on any store). */
export async function pushNewTag(tagId: string) {
  const accounts = await db.select().from(gorgiasAccounts);
  for (const a of accounts) await ensureTagInAccount(ctxFor(configOf(a)), tagId);
}

/** Tags are written as the ticket's full list, so add/remove both send the final set. */
export async function pushTagChange(ids: string[], tagId: string, add: boolean) {
  for (const c of await linked(ids)) {
    const name = await ensureTagInAccount(c.ctx, tagId);
    const current = await db
      .select({ name: tags.name })
      .from(conversationTags)
      .innerJoin(tags, eq(tags.id, conversationTags.tagId))
      .where(eq(conversationTags.conversationId, c.id));
    const names = new Set(current.map((r) => r.name));
    if (add) names.add(name);
    else names.delete(name);
    const t = await gorgiasApi.updateTicket(c.ctx.cfg, c.gid, { tags: [...names].map((n) => ({ name: n })) });
    await upsertTicket(c.ctx, t);
  }
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Send a reply (or internal note) through the ticket's own Gorgias account, which delivers it
 * on the ticket's channel. Returns false when the conversation isn't from Gorgias (demo data).
 */
export async function pushMessage(conversationId: string, body: string, note: boolean, meAgentId: string | null) {
  const [c] = await linked([conversationId]);
  if (!c) return false;
  const { cfg } = c.ctx;

  const [conv] = await db
    .select({ channel: conversations.gorgiasChannel, subject: conversations.subject, customerGid: customers.gorgiasId })
    .from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .where(eq(conversations.id, conversationId));
  const meGid = meAgentId ? await gorgiasUserId(meAgentId, c.ctx.accountId) : null;
  const sender = meGid ? { id: meGid } : { email: cfg.email };
  const html = escapeHtml(body).replace(/\n/g, "<br>");

  let payload: Record<string, unknown>;
  if (note) {
    payload = {
      channel: "internal-note",
      via: "api",
      from_agent: true,
      public: false,
      sender,
      body_text: body,
      body_html: html,
      source: { type: "internal-note" },
    };
  } else {
    // Reply on the same thread: reuse the addressing of the latest public message.
    const [last] = await db
      .select({ kind: messages.kind, source: messages.source, integrationId: messages.gorgiasIntegrationId, channel: messages.gorgiasChannel })
      .from(messages)
      .where(and(eq(messages.conversationId, conversationId), inArray(messages.kind, ["inbound", "outbound"]), isNotNull(messages.source)))
      .orderBy(desc(messages.createdAt))
      .limit(1);
    if (!last?.source) throw new Error("Не намирам предишно съобщение, към което да отговоря. Синхронизирай разговора и опитай пак.");

    const s = last.source;
    const inbound = last.kind === "inbound";
    const from = inbound ? s.to?.[0] : s.from;
    const to = inbound ? (s.from ? [s.from] : []) : (s.to ?? []);
    const channel = last.channel ?? conv.channel ?? "email";
    const subject = conv.subject ? (/^re:/i.test(conv.subject) ? conv.subject : `Re: ${conv.subject}`) : undefined;

    payload = {
      channel,
      via: "api",
      from_agent: true,
      public: true,
      sender,
      ...(conv.customerGid ? { receiver: { id: conv.customerGid } } : {}),
      ...(last.integrationId ? { integration_id: last.integrationId } : {}),
      ...(channel === "email" && subject ? { subject } : {}),
      body_text: body,
      body_html: html,
      source: { type: s.type ?? channel, from, to, ...(s.extra ? { extra: s.extra } : {}) },
    };
  }

  const msg = await gorgiasApi.createMessage(cfg, c.gid, payload);
  await upsertMessage(c.ctx, conversationId, msg);
  await upsertTicket(c.ctx, await gorgiasApi.ticket(cfg, c.gid));
  return true;
}

/**
 * Hide or show a Facebook / Instagram comment, as the Hide button in Gorgias does.
 * Gorgias runs it in the background, so wait for its result and report Facebook's / Instagram's error if any.
 */
export async function pushCommentVisibility(messageId: string, hide: boolean) {
  const [row] = await db
    .select({ msg: messages, conv: conversations, account: gorgiasAccounts })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .innerJoin(gorgiasAccounts, eq(gorgiasAccounts.id, conversations.accountId))
    .where(eq(messages.id, messageId));
  if (!row?.conv.gorgiasId) throw new Error("Коментарът не е от Gorgias.");
  const ctx = ctxFor(configOf(row.account));
  const ticketId = row.conv.gorgiasId;

  // The comment id lives on the Gorgias message; older copies don't have it stored yet.
  let commentId = row.msg.externalId;
  let integrationId = row.msg.gorgiasIntegrationId;
  if (!commentId) {
    const fresh = (await gorgiasApi.ticketMessages(ctx.cfg, ticketId)).find((m) => m.id === row.msg.gorgiasId);
    commentId = fresh?.message_id ?? null;
    integrationId = fresh?.integration_id ?? integrationId;
  }
  if (!commentId) throw new Error("Gorgias не даде ID на коментара.");

  const network = (row.conv.gorgiasChannel ?? row.msg.gorgiasChannel ?? "").startsWith("instagram") ? "instagram" : "facebook";
  const action = `${network}${hide ? "Hide" : "Unhide"}Comment`;
  const since = Date.now() - 2000;
  await gorgiasApi.executeAction(ctx.cfg, { action_name: action, ticket_id: ticketId, integration_id: integrationId, payload: { comment_id: commentId } });

  // Wait (up to ~10 s) for Gorgias to report how it went.
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const ev = (await gorgiasApi.actionEvents(ctx.cfg, ticketId)).data.find(
      (e) =>
        e.data?.action_name === action &&
        e.data?.payload?.comment_id === commentId &&
        new Date(e.created_datetime.replace(/(\.\d+)?(\+00:00)?$/, "Z")).getTime() >= since,
    );
    if (!ev) continue;
    if (ev.data?.status !== "success") throw new Error(ev.data?.msg?.replace(/^\[[^\]]+\]\[[^\]]+\]\s*/, "") || "Gorgias не успя.");
    break;
  }
  // Gorgias writes the hidden flag on its message a moment after the action reports success: wait for it,
  // then mirror the thread (hidden/deleted flags).
  let list = await gorgiasApi.ticketMessages(ctx.cfg, ticketId);
  for (let i = 0; i < 6; i++) {
    const mine = list.find((m) => m.id === row.msg.gorgiasId);
    if (!mine || !!mine.meta?.hidden_datetime === hide) break;
    await new Promise((r) => setTimeout(r, 1000));
    list = await gorgiasApi.ticketMessages(ctx.cfg, ticketId);
  }
  for (const m of list) await upsertMessage(ctx, row.conv.id, m);
  return { network };
}

/**
 * A new email from a store to a customer, as its own Gorgias ticket (closed, tagged), sent from the
 * store's email integration. The customer's reply reopens it like any other ticket.
 */
export async function pushNewEmail(v: {
  accountId: string;
  integrationId: number;
  fromAddress: string;
  fromName: string;
  to: string;
  toName: string;
  subject: string;
  body: string;
  note: string;
  tag: string;
}) {
  const { getAccountConfig } = await import("./accounts");
  const cfg = await getAccountConfig(v.accountId);
  if (!cfg) throw new Error("Gorgias акаунтът на магазина не е намерен.");
  const html = escapeHtml(v.body).replace(/\n/g, "<br>");
  // 1) The ticket, opened with an internal note (nothing goes to the customer yet).
  const ticket = await gorgiasApi.createTicket(cfg, {
    channel: "email",
    via: "api",
    subject: v.subject,
    customer: { email: v.to, name: v.toName },
    tags: [{ name: v.tag }],
    messages: [
      {
        channel: "internal-note",
        via: "api",
        from_agent: true,
        public: false,
        sender: { email: cfg.email },
        body_text: v.note,
        body_html: escapeHtml(v.note),
        source: { type: "internal-note" },
      },
    ],
  });
  // 2) The email itself, the same way replies are sent.
  await gorgiasApi.createMessage(cfg, ticket.id, {
    channel: "email",
    via: "api",
    from_agent: true,
    public: true,
    sender: { email: cfg.email },
    receiver: { email: v.to },
    integration_id: v.integrationId,
    subject: v.subject,
    body_text: v.body,
    body_html: html,
    source: { type: "email", from: { address: v.fromAddress, name: v.fromName }, to: [{ address: v.to, name: v.toName }] },
  });
  // 3) Closed, so it doesn't wait in the inbox; mirrored into the app.
  const ctx = ctxFor(cfg);
  const closed = await gorgiasApi.updateTicket(cfg, ticket.id, { status: "closed" });
  await upsertTicket(ctx, closed).catch(() => null);
  return ticket.id;
}
