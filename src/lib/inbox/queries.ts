import "server-only";
import { and, asc, desc, eq, exists, ilike, inArray, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { fileHref, isGorgiasUpload } from "@/lib/gorgias/files";
import {
  agents,
  channels,
  gorgiasAccounts,
  stores,
  conversations,
  conversationTags,
  customers,
  messages,
  tags,
  type ChannelType,
} from "@/db/schema";
import { listLimit, STALE_DAYS, type InboxFilters, type ViewKey } from "./filters";

/** Automated senders (couriers, platforms): their mails are notices, not customers. Shopify relays real customers. */
const AUTO_SENDER = "^([a-z0-9._-]*no-?reply|do-?not-?reply|mailer-daemon|postmaster|notifications?|notify|alerts?)[a-z0-9._-]*@";

/**
 * Not a customer: an automated sender, or what Кейси judged as spam / marketing / notifications.
 * Such conversations leave the working views for "Не са клиенти" (nothing changes in Gorgias).
 */
export const noiseSql = sql<boolean>`(exists (select 1 from customers nc where nc.id = ${conversations.customerId} and nc.email ~* ${AUTO_SENDER} and nc.email !~* '@(.+\.)?shopify\.com$') or exists (select 1 from conversation_insights ni where ni.conversation_id = ${conversations.id} and ni.spam))`;
const staleBefore = () => new Date(Date.now() - STALE_DAYS * 86_400_000);

function viewCondition(view: ViewKey, meId: string | null): SQL | undefined {
  const notClosed = ne(conversations.status, "closed");
  const customer = sql`not ${noiseSql}`;
  const waiting = and(eq(conversations.status, "open"), isNotNull(conversations.waitingSince), customer);
  switch (view) {
    case "inbox":
      return and(inArray(conversations.status, ["open", "pending"]), customer);
    case "stale":
      return and(waiting, sql`${conversations.waitingSince} < ${staleBefore().toISOString()}::timestamptz`);
    case "noise":
      return and(notClosed, noiseSql);
    case "mine":
      return meId ? and(notClosed, eq(conversations.assigneeId, meId)) : sql`false`;
    case "unassigned":
      return and(notClosed, isNull(conversations.assigneeId));
    case "waiting":
      return and(waiting, sql`${conversations.waitingSince} >= ${staleBefore().toISOString()}::timestamptz`);
    case "urgent":
      return and(notClosed, inArray(conversations.priority, ["urgent", "high"]));
    case "starred":
      return eq(conversations.starred, true);
    case "snoozed":
      return eq(conversations.status, "snoozed");
    case "closed":
      return eq(conversations.status, "closed");
    case "all":
      return undefined;
  }
}

const priorityRank = sql`case ${conversations.priority} when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end`;

/** `channelIds` limits the list to the active profile's channels (null = all). */
export async function listConversations(f: InboxFilters, meId: string | null, channelIds: string[] | null = null) {
  const where: (SQL | undefined)[] = [viewCondition(f.view, meId)];
  if (channelIds) where.push(inArray(conversations.channelId, channelIds.length ? channelIds : ["00000000-0000-0000-0000-000000000000"]));

  if (f.channel?.startsWith("type:")) {
    const type = f.channel.slice(5) as ChannelType;
    where.push(
      exists(
        db
          .select({ x: sql`1` })
          .from(channels)
          .where(and(eq(channels.id, conversations.channelId), eq(channels.type, type))),
      ),
    );
  } else if (f.channel) {
    where.push(eq(conversations.channelId, f.channel));
  }
  if (f.tag) {
    where.push(
      exists(
        db
          .select({ x: sql`1` })
          .from(conversationTags)
          .where(and(eq(conversationTags.conversationId, conversations.id), eq(conversationTags.tagId, f.tag))),
      ),
    );
  }
  if (f.store && /^[0-9a-f-]{36}$/i.test(f.store)) {
    where.push(inArray(conversations.channelId, db.select({ id: channels.id }).from(channels).where(eq(channels.storeId, f.store))));
  }
  if (f.priority) where.push(eq(conversations.priority, f.priority));
  if (f.assignee === "none") where.push(isNull(conversations.assigneeId));
  else if (f.assignee) where.push(eq(conversations.assigneeId, f.assignee));
  if (f.q) {
    const like = `%${f.q.replace(/[%_\\]/g, "\\$&")}%`;
    where.push(
      or(
        ilike(conversations.subject, like),
        ilike(conversations.lastMessagePreview, like),
        exists(
          db
            .select({ x: sql`1` })
            .from(customers)
            .where(
              and(
                eq(customers.id, conversations.customerId),
                or(ilike(customers.name, like), ilike(customers.email, like), ilike(customers.instagramHandle, like)),
              ),
            ),
        ),
        exists(
          db
            .select({ x: sql`1` })
            .from(messages)
            .where(and(eq(messages.conversationId, conversations.id), ilike(messages.body, like))),
        ),
      ),
    );
  }

  const orderBy = {
    newest: [desc(conversations.lastMessageAt)],
    oldest: [asc(conversations.lastMessageAt)],
    waiting: [sql`${conversations.waitingSince} asc nulls last`, desc(conversations.lastMessageAt)],
    priority: [asc(priorityRank), desc(conversations.lastMessageAt)],
    unread: [desc(conversations.unread), desc(conversations.lastMessageAt)],
  }[f.sort];

  return db.query.conversations.findMany({
    where: and(...where),
    orderBy,
    limit: listLimit(f),
    with: {
      channel: { columns: { config: false }, with: { store: { columns: { id: true, name: true, color: true } } } },
      customer: true,
      assignee: true,
      conversationTags: { with: { tag: true } },
    },
  });
}
export type ConversationListItem = Awaited<ReturnType<typeof listConversations>>[number];

export async function getConversation(id: string) {
  // Ids come from the URL: ignore anything that isn't a uuid instead of throwing.
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const conv = await db.query.conversations.findFirst({
    where: eq(conversations.id, id),
    with: {
      channel: { columns: { config: false }, with: { store: { columns: { id: true, name: true, color: true } } } },
      customer: true,
      assignee: true,
      account: { columns: { id: true, name: true, domain: true } },
      conversationTags: { with: { tag: true } },
      messages: { orderBy: [asc(messages.createdAt)], with: { agent: true } },
    },
  });
  if (!conv) return null;

  // The customer's other chats, and those of the same person under another profile (linked by Кейси).
  const { relatedCustomerIds, linkedIdentity } = await import("@/lib/links/service");
  const [related, linked] = await Promise.all([
    relatedCustomerIds(conv.customerId).catch(() => [] as string[]),
    linkedIdentity(conv.customerId).catch(() => ({ ties: [], profiles: [] })),
  ]);
  const history = await db.query.conversations.findMany({
    where: and(inArray(conversations.customerId, [conv.customerId, ...related]), ne(conversations.id, conv.id)),
    orderBy: [desc(conversations.lastMessageAt)],
    limit: 30,
    with: { channel: { columns: { config: false } }, customer: { columns: { id: true, name: true } } },
  });
  // Comment threads: Gorgias sends the post itself as the first "agent" message. Show it as the post card
  // (caption, picture, link to it) instead of as a reply from us.
  const isPost = (m: (typeof conv.messages)[number]) => POST_SOURCES.has((m.source as MsgSource | null)?.type ?? "");
  const postMsg = conv.messages.find(isPost);
  const post = postMsg
    ? {
        caption: postMsg.body === "(празно съобщение)" ? "" : postMsg.body,
        imageUrl: (() => {
          const i = postMsg.attachments.findIndex((a) => (a.type ?? "").startsWith("image/") || /\.(jpe?g|png|webp|gif)/i.test(a.name));
          if (i < 0) return undefined;
          const url = postMsg.attachments[i].url;
          return isGorgiasUpload(url) ? fileHref(postMsg.id, i) : url;
        })(),
        url: (postMsg.source as MsgSource | null)?.extra?.permalink ?? undefined,
      }
    : conv.post;
  // Gorgias files open through the app, which signs them (private ones would show a placeholder otherwise).
  const withFiles = conv.messages.map((m) =>
    m.attachments.some((a) => isGorgiasUpload(a.url))
      ? { ...m, attachments: m.attachments.map((a, i) => (isGorgiasUpload(a.url) ? { ...a, url: fileHref(m.id, i) } : a)) }
      : m,
  );
  const thread = postMsg ? withFiles.filter((m) => !isPost(m)) : withFiles;
  return { ...conv, post, messages: thread, history, linked };
}

type MsgSource = { type?: string; extra?: { permalink?: string } };
const POST_SOURCES = new Set(["facebook-post", "instagram-media", "instagram-ad-media"]);

export type ConversationDetail = NonNullable<Awaited<ReturnType<typeof getConversation>>>;

/**
 * Everything the sidebar needs: channels, tags, agents and per-bucket counts.
 * `scope` (the active profile) keeps only its stores, their channels and their conversations.
 */
export async function getSidebarData(meId: string | null, scope: { storeIds: Set<string>; channelIds: string[] } | null = null) {
  // eslint-disable-next-line prefer-const -- narrowed to the profile below
  let [channelRows, tagRows, agentRows, rows, tagLinks, storeRows] = await Promise.all([
    db.select({
      id: channels.id,
      type: channels.type,
      provider: channels.provider,
      name: channels.name,
      address: channels.address,
      status: channels.status,
      color: channels.color,
      storeId: channels.storeId,
    }).from(channels).orderBy(asc(channels.position), asc(channels.type), asc(channels.name)),
    db.select().from(tags).orderBy(asc(tags.name)),
    db.select().from(agents).orderBy(asc(agents.name)),
    db
      .select({
        id: conversations.id,
        status: conversations.status,
        priority: conversations.priority,
        assigneeId: conversations.assigneeId,
        starred: conversations.starred,
        unread: conversations.unread,
        waitingSince: conversations.waitingSince,
        channelId: conversations.channelId,
        noise: noiseSql,
      })
      .from(conversations),
    db
      .select({ conversationId: conversationTags.conversationId, tagId: conversationTags.tagId, channelId: conversations.channelId })
      .from(conversationTags)
      .innerJoin(conversations, eq(conversations.id, conversationTags.conversationId))
      .where(inArray(conversations.status, ["open", "pending"])),
    db
      .select({ id: stores.id, name: stores.name, color: stores.color, profileId: stores.profileId })
      .from(stores)
      .leftJoin(gorgiasAccounts, eq(gorgiasAccounts.id, stores.accountId))
      .orderBy(asc(gorgiasAccounts.createdAt), asc(stores.position), asc(stores.name)),
  ]);

  const inChannels = scope ? new Set(scope.channelIds) : null;
  if (scope) {
    channelRows = channelRows.filter((c) => inChannels!.has(c.id));
    storeRows = storeRows.filter((st) => scope.storeIds.has(st.id));
    rows = rows.filter((r) => inChannels!.has(r.channelId));
    tagLinks = tagLinks.filter((l) => inChannels!.has(l.channelId));
  }

  const noise = rows.filter((r) => r.noise && r.status !== "closed");
  const old = staleBefore().getTime();
  const waiting = rows.filter((r) => r.status === "open" && r.waitingSince && !r.noise);
  // Working counts leave out what isn't a customer.
  rows = rows.filter((r) => !r.noise);
  const open = rows.filter((r) => r.status === "open" || r.status === "pending");
  const notClosed = rows.filter((r) => r.status !== "closed");
  const viewCounts: Record<ViewKey, number> = {
    inbox: open.length,
    mine: notClosed.filter((r) => meId && r.assigneeId === meId).length,
    unassigned: notClosed.filter((r) => !r.assigneeId).length,
    waiting: waiting.filter((r) => new Date(r.waitingSince!).getTime() >= old).length,
    stale: waiting.filter((r) => new Date(r.waitingSince!).getTime() < old).length,
    noise: noise.length,
    urgent: notClosed.filter((r) => r.priority === "urgent" || r.priority === "high").length,
    starred: rows.filter((r) => r.starred).length,
    snoozed: rows.filter((r) => r.status === "snoozed").length,
    closed: rows.filter((r) => r.status === "closed").length,
    all: rows.length,
  };
  const unreadByView = { inbox: open.filter((r) => r.unread).length };

  const channelCounts: Record<string, number> = {};
  for (const r of open) channelCounts[r.channelId] = (channelCounts[r.channelId] ?? 0) + 1;
  const storeOf = new Map(channelRows.map((c) => [c.id, c.storeId]));
  const storeCounts: Record<string, number> = {};
  for (const r of open) {
    const sid = storeOf.get(r.channelId);
    if (sid) storeCounts[sid] = (storeCounts[sid] ?? 0) + 1;
  }
  const tagCounts: Record<string, number> = {};
  for (const l of tagLinks) tagCounts[l.tagId] = (tagCounts[l.tagId] ?? 0) + 1;

  return {
    channels: channelRows,
    tags: tagRows,
    agents: agentRows,
    stores: storeRows,
    viewCounts,
    unreadByView,
    channelCounts,
    tagCounts,
    storeCounts,
  };
}
export type SidebarData = Awaited<ReturnType<typeof getSidebarData>>;
export type ChannelSummary = SidebarData["channels"][number];
