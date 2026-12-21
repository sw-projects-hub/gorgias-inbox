"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentAgent } from "@/lib/current-agent";
import { getConversation } from "@/lib/inbox/queries";
import { sendCrmRequest } from "@/lib/crm/requests";
import { isTestMode } from "@/lib/test-mode";

const Input = z.object({
  conversationId: z.uuid(),
  orderNumber: z.string().trim().min(1).max(60),
  email: z.string().max(200).nullable(),
  kind: z.enum(["replacement", "return"]),
  reason: z.string().trim().min(5, "Напиши накратко защо (поне няколко думи).").max(1000),
});

/** Asks the CRM for a replacement / return; a person approves it there. */
export async function requestFromCrm(input: z.input<typeof Input>) {
  const p = Input.safeParse(input);
  if (!p.success) return { ok: false as const, error: p.error.issues[0]?.message ?? "Невалидни данни." };
  // Test mode's orders are fake: a request would open a real task in the CRM.
  if (await isTestMode()) return { ok: false as const, error: "В тест мод заявки към CRM не се пращат." };
  const me = await getCurrentAgent();
  const conv = await getConversation(p.data.conversationId);
  if (!conv) return { ok: false as const, error: "Разговорът не е намерен." };
  const h = await headers();
  const origin = process.env.APP_URL?.replace(/\/$/, "") || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const ticketUrl = conv.account?.domain && conv.gorgiasId ? `https://${conv.account.domain}.gorgias.com/app/ticket/${conv.gorgiasId}` : null;
  const r = await sendCrmRequest({
    conversationId: conv.id,
    orderNumber: p.data.orderNumber,
    email: p.data.email,
    kind: p.data.kind,
    reason: p.data.reason,
    ticketUrl,
    inboxUrl: `${origin}/inbox?c=${conv.id}`,
    agent: me ? { id: me.id, name: me.name } : null,
  });
  revalidatePath("/inbox");
  return r;
}
