import "server-only";
import { getConversation } from "@/lib/inbox/queries";

export type CaseyThreadMsg = {
  id: string;
  kind: "inbound" | "outbound" | "note";
  who: string;
  at: string;
  text: string;
  original: string | null;
  fullText: string | null;
  files: { name: string; url: string; image: boolean }[];
};

/** The conversation itself, for reading it next to Кейси mode. */
export async function caseyThread(conversationId: string): Promise<CaseyThreadMsg[] | null> {
  const conv = await getConversation(conversationId);
  if (!conv) return null;
  return conv.messages
    .filter((m) => !m.deletedAt)
    .map((m) => ({
      id: m.id,
      kind: m.kind,
      who: m.kind === "inbound" ? (m.senderName ?? conv.customer.name) : (m.agent?.name ?? "Екип"),
      at: m.createdAt.toISOString(),
      text: (m.kind === "inbound" && m.translation) || m.body,
      original: m.kind === "inbound" && m.translation ? m.body : null,
      fullText: m.fullText,
      files: m.attachments.map((a) => ({ name: a.name, url: a.url, image: (a.type ?? "").startsWith("image/") || /\.(jpe?g|png|webp|gif)$/i.test(a.name) })),
    }));
}
