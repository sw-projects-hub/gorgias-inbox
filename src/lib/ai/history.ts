import "server-only";
import { and, desc, eq, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { channels, conversations, customers, messages, stores } from "@/db/schema";

const MAX_CASES = 6;
const MAX_MSGS = 6;

/** A notice sent by a platform on the customer's behalf (Shopify complaints, contact forms…), not by the customer. */
export function isRelaySender(email: string | null) {
  if (!email) return false;
  const e = email.toLowerCase();
  return /@(.+\.)?shopify\.com$/.test(e) || /^(no-?reply|do-?not-?reply|mailer|notifications?|noreply)[@+.]/.test(e);
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

/** The real customer of a relayed notice: the address the notice is about. */
async function relayedCustomer(conversationId: string, sender: string) {
  const rows = await db
    .select({ body: messages.body })
    .from(messages)
    .where(and(eq(messages.conversationId, conversationId), eq(messages.kind, "inbound")));
  const ours = new Set((await db.select({ a: channels.address }).from(channels)).map((c) => c.a.toLowerCase()));
  const found = new Set<string>();
  for (const r of rows)
    for (const m of r.body.match(EMAIL_RE) ?? []) {
      const e = m.toLowerCase();
      if (e !== sender.toLowerCase() && !ours.has(e) && !isRelaySender(e)) found.add(e);
    }
  return [...found].slice(0, 3);
}

export type Relay = { emails: string[]; targetId: string | null; targetSubject: string | null };

export type PastCase = { id: string; subject: string | null; status: string; store: string | null; channelType: string; lastMessageAt: string };

/**
 * The customer's other conversations (the same person can come in by email, Instagram and Messenger,
 * so matching records by email / handle count too), newest first, with their latest messages.
 */
export async function customerHistory(conversationId: string): Promise<{ block: string; cases: PastCase[]; relay: Relay | null }> {
  const [cur] = await db
    .select({ customerId: conversations.customerId, email: customers.email, ig: customers.instagramHandle, fb: customers.facebookName })
    .from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .where(eq(conversations.id, conversationId));
  if (!cur) return { block: "", cases: [], relay: null };

  // A notice from Shopify & co. is about someone else: look at that person's cases, not the sender's.
  const relayEmails = isRelaySender(cur.email) ? await relayedCustomer(conversationId, cur.email!) : null;
  const same: SQL[] = [];
  if (relayEmails) for (const e of relayEmails) same.push(sql`lower(${customers.email}) = ${e}`);
  else {
    same.push(eq(customers.id, cur.customerId));
    if (cur.email) same.push(sql`lower(${customers.email}) = ${cur.email.toLowerCase()}`);
    if (cur.ig) same.push(eq(customers.instagramHandle, cur.ig));
    if (cur.fb) same.push(eq(customers.facebookName, cur.fb));
  }
  const ids = same.length ? (await db.select({ id: customers.id }).from(customers).where(or(...same))).map((r) => r.id) : [];
  // The same person under another profile, linked by Кейси (an order number or email they gave in a chat).
  let linkedIds: string[] = [];
  if (!relayEmails) {
    const { relatedCustomerIds } = await import("@/lib/links/service");
    linkedIds = (await relatedCustomerIds(cur.customerId).catch(() => [] as string[])).filter((id) => !ids.includes(id));
    ids.push(...linkedIds);
  }

  const past = await db
    .select({
      id: conversations.id,
      subject: conversations.subject,
      status: conversations.status,
      lastMessageAt: conversations.lastMessageAt,
      channelType: channels.type,
      store: stores.name,
      waitingSince: conversations.waitingSince,
      synced: conversations.messagesSyncedAt,
      customerId: conversations.customerId,
    })
    .from(conversations)
    .innerJoin(channels, eq(channels.id, conversations.channelId))
    .leftJoin(stores, eq(stores.id, channels.storeId))
    .where(and(inArray(conversations.customerId, ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]), ne(conversations.id, conversationId), eq(conversations.spam, false)))
    .orderBy(desc(conversations.lastMessageAt))
    .limit(MAX_CASES);
  // Where a reply to a relayed notice should go: the customer's own case, the one still waiting first.
  const target = past.find((p) => p.status === "open" && p.waitingSince) ?? past.find((p) => p.status !== "closed") ?? past[0] ?? null;
  const relay: Relay | null = relayEmails ? { emails: relayEmails, targetId: target?.id ?? null, targetSubject: target?.subject ?? null } : null;
  const relayNote = relayEmails
    ? `This conversation is a notice sent by a platform (${cur.email}) about the customer ${relayEmails.join(", ") || "(address not found)"}. Replying here goes to the platform, not to the customer. ${target ? `The customer's own conversation is "${target.subject ?? target.id}": replies are written there.` : "The customer has no conversation with us here."}\n`
    : "";
  if (!past.length) return { block: `<customer_history>\n${relayNote}No other conversations with this customer.\n</customer_history>`, cases: [], relay };

  // Past chats never opened in the app have no messages here yet: read the latest few from Gorgias (read only).
  const unread = past.filter((p) => !p.synced).slice(0, 3);
  if (unread.length) {
    const { syncConversationMessages } = await import("@/lib/gorgias/sync");
    await Promise.all(unread.map((p) => syncConversationMessages(p.id).catch(() => undefined)));
  }

  const msgs = await db
    .select({ conversationId: messages.conversationId, kind: messages.kind, body: messages.body, fullText: messages.fullText, translation: messages.translation, at: messages.createdAt })
    .from(messages)
    .where(inArray(messages.conversationId, past.map((p) => p.id)))
    .orderBy(desc(messages.createdAt));

  const parts = past.map((p) => {
    const own = msgs
      .filter((m) => m.conversationId === p.id && m.body.trim() && m.body !== "(празно съобщение)")
      .slice(0, MAX_MSGS)
      .reverse()
      .map((m) => {
        const who = m.kind === "inbound" ? "CUSTOMER" : m.kind === "note" ? "NOTE" : "AGENT";
        const text = ((m.kind === "inbound" && m.translation) || m.fullText || m.body).replace(/\s+/g, " ").slice(0, 500);
        return `  [${who} ${m.at.toISOString().slice(0, 16).replace("T", " ")}] ${text}`;
      });
    return [
      `- ${p.lastMessageAt.toISOString().slice(0, 10)} · ${p.store ?? "?"} · ${p.channelType} · ${p.status}${p.subject ? ` · "${p.subject}"` : ""}${linkedIds.includes(p.customerId) ? " · (another profile of the same person, linked by an order number / email they gave)" : ""}`,
      ...own,
    ].join("\n");
  });

  return {
    block: `<customer_history>\n${relayNote}Earlier and parallel conversations with the same customer (newest first). Use them: the customer may be writing about the same thing again, in several places.\n${parts.join("\n\n")}\n</customer_history>`,
    cases: past.map((p) => ({ id: p.id, subject: p.subject, status: p.status, store: p.store, channelType: p.channelType, lastMessageAt: p.lastMessageAt.toISOString() })),
    relay,
  };
}
