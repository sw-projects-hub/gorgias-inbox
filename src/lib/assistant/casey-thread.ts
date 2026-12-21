import "server-only";
import { getConversation } from "@/lib/inbox/queries";
import { customerHistory } from "@/lib/ai/history";

export type CaseyThreadMsg = {
  id: string;
  /** The case the message belongs to (the customer's other cases are shown too). */
  caseId: string;
  kind: "inbound" | "outbound" | "note";
  who: string;
  at: string;
  text: string;
  original: string | null;
  /** A customer message whose language was never checked: "Преведи" can translate it. */
  untranslated: boolean;
  fullText: string | null;
  files: { name: string; url: string; image: boolean }[];
};

/** One of the customer's cases, as a divider in the thread. */
export type CaseyThreadCase = {
  id: string;
  current: boolean;
  subject: string | null;
  status: string;
  channelType: string;
  store: string | null;
  from: string | null;
};

/** Who the customer is, for the top of the thread: their name and, on Instagram/Messenger, their username. */
export type CaseyThreadWho = { name: string; handle: string | null };

type Conv = NonNullable<Awaited<ReturnType<typeof getConversation>>>;

function toMsgs(conv: Conv): CaseyThreadMsg[] {
  return conv.messages
    .filter((m) => !m.deletedAt)
    .map((m) => ({
      id: m.id,
      caseId: conv.id,
      kind: m.kind,
      who: m.kind === "inbound" ? (m.senderName ?? conv.customer.name) : (m.agent?.name ?? "Екип"),
      at: m.createdAt.toISOString(),
      text: (m.kind === "inbound" && m.translation) || m.body,
      original: m.kind === "inbound" && m.translation ? m.body : null,
      untranslated: m.kind === "inbound" && !m.lang && !!m.body.trim(),
      fullText: m.fullText,
      files: m.attachments.map((a) => ({ name: a.name, url: a.url, image: (a.type ?? "").startsWith("image/") || /\.(jpe?g|png|webp|gif)$/i.test(a.name) })),
    }));
}

/**
 * The conversation, for reading it next to Кейси mode, together with the customer's other cases
 * (the same person by email, Instagram, Messenger…), oldest case first.
 */
export async function caseyThread(conversationId: string): Promise<{ messages: CaseyThreadMsg[]; cases: CaseyThreadCase[]; who: CaseyThreadWho } | null> {
  const conv = await getConversation(conversationId);
  if (!conv) return null;
  const past = await customerHistory(conversationId)
    .then((h) => h.cases)
    .catch(() => []);
  const others = (await Promise.all(past.map((p) => getConversation(p.id)))).filter((c): c is Conv => !!c);

  const all = [conv, ...others].map((c) => {
    const msgs = toMsgs(c);
    return {
      msgs,
      info: {
        id: c.id,
        current: c.id === conv.id,
        subject: c.subject,
        status: c.status,
        channelType: c.channel.type,
        store: c.channel.store?.name ?? null,
        from: msgs[0]?.at ?? c.lastMessageAt.toISOString(),
      } satisfies CaseyThreadCase,
    };
  });
  // Oldest case first, so the story reads in order; the open case ends up last as a rule.
  all.sort((a, b) => (a.info.from ?? "").localeCompare(b.info.from ?? ""));
  const name = conv.customer.name;
  const sender = conv.messages.find((m) => m.kind === "inbound" && m.senderName && m.senderName !== name)?.senderName ?? null;
  return { messages: all.flatMap((c) => c.msgs), cases: all.map((c) => c.info), who: { name, handle: sender } };
}
