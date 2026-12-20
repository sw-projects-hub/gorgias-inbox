"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { linkOrderByHand, setLinkStatus } from "@/lib/links/service";

/** Confirm Кейси's suggestion, say it's not this customer, or take a link back. */
export async function answerLink(id: string, status: "linked" | "rejected") {
  const p = z.object({ id: z.string().uuid(), status: z.enum(["linked", "rejected"]) }).safeParse({ id, status });
  if (!p.success) return { ok: false as const, error: "Невалидни данни" };
  await setLinkStatus(p.data.id, p.data.status);
  revalidatePath("/inbox");
  return { ok: true as const };
}

/** Link an order to this chat's customer by its number. */
export async function linkOrder(conversationId: string, orderName: string) {
  const p = z.object({ conversationId: z.string().uuid(), orderName: z.string().trim().min(3).max(40) }).safeParse({ conversationId, orderName });
  if (!p.success) return { ok: false as const, error: "Напиши номера на поръчката" };
  const r = await linkOrderByHand(p.data.conversationId, p.data.orderName);
  if (r.ok) revalidatePath("/inbox");
  return r;
}
