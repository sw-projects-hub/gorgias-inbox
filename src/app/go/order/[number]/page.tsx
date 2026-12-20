import { redirect } from "next/navigation";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import { db } from "@/db";
import { conversations, customerLinks, messages } from "@/db/schema";
import { getCurrentAgent } from "@/lib/current-agent";

/**
 * /go/order/<number>: the CRM's link from an order to the conversation about it. Opens the newest
 * conversation tied to the order (Кейси's links first, then a message or subject naming it), else the
 * inbox search for the number.
 */
export default async function GoOrder({ params }: { params: Promise<{ number: string }> }) {
  if (!(await getCurrentAgent())) redirect("/login");
  const raw = decodeURIComponent((await params).number).replace(/^#/, "").trim();
  if (!/^[\w./-]{2,40}$/.test(raw)) redirect("/inbox");
  const number = raw.toUpperCase();
  const like = `%${raw.replace(/[%_\\]/g, "\\$&")}%`;

  const [linked] = await db
    .select({ id: conversations.id })
    .from(customerLinks)
    .innerJoin(conversations, eq(conversations.customerId, customerLinks.customerId))
    .where(and(eq(customerLinks.kind, "order"), eq(customerLinks.value, number), eq(customerLinks.status, "linked")))
    .orderBy(desc(conversations.lastMessageAt))
    .limit(1);
  const found =
    linked ??
    (
      await db
        .select({ id: conversations.id })
        .from(conversations)
        .leftJoin(messages, eq(messages.conversationId, conversations.id))
        .where(or(ilike(conversations.subject, like), ilike(messages.body, like)))
        .orderBy(desc(conversations.lastMessageAt))
        .limit(1)
    )[0];
  redirect(found ? `/inbox?view=all&c=${found.id}` : `/inbox?view=all&q=${encodeURIComponent(raw)}`);
}
