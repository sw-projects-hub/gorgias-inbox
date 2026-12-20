"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createManualReturn, createReturnLink, returnOrders, searchOrdersForReturn, setReturnStatus } from "@/lib/returns/service";
import { REASONS } from "@/lib/returns/rules";

const Id = z.uuid();
type Fail = { ok: false; error: string };
const fail = (e: unknown): Fail => ({ ok: false, error: e instanceof Error ? e.message : String(e) });

/** The customer's orders, to pick which one the return form is for. */
export async function returnOrdersFor(conversationId: string) {
  try {
    return { ok: true as const, orders: await returnOrders(Id.parse(conversationId)) };
  } catch (e) {
    return fail(e);
  }
}

/** The form link for an order and the sentence to send with it. The link uses the address the app is opened at. */
export async function makeReturnLink(conversationId: string, orderId: string) {
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3100";
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
    const origin = process.env.APP_URL?.replace(/\/$/, "") || `${proto}://${host}`;
    const r = await createReturnLink(Id.parse(conversationId), z.string().max(200).parse(orderId), origin);
    revalidatePath("/returns");
    return { ok: true as const, ...r };
  } catch (e) {
    return fail(e);
  }
}

/** Test mode only: a fresh form link for a test customer, to fill it in as they would. */
export async function demoReturnLink(conversationId: string) {
  const { isTestMode, demoCases } = await import("@/lib/test-mode");
  if (!(await isTestMode())) return { ok: false as const, error: "Демото работи само в Тест мод." };
  const c = (await demoCases()).find((x) => x.conversationId === conversationId);
  if (!c) return { ok: false as const, error: "Няма такъв тест клиент." };
  const [order] = (await returnOrders(c.conversationId)).filter((o) => o.name === c.order);
  if (!order) return { ok: false as const, error: "Тест поръчката не е намерена." };
  // Reuse a link that's still waiting for this customer, so trying again doesn't pile up requests.
  const { db } = await import("@/db");
  const { returnRequests } = await import("@/db/schema");
  const { and, eq, gt } = await import("drizzle-orm");
  const [open] = await db
    .select({ token: returnRequests.token })
    .from(returnRequests)
    .where(and(eq(returnRequests.conversationId, c.conversationId), eq(returnRequests.orderId, order.id), eq(returnRequests.status, "sent"), gt(returnRequests.expiresAt, new Date())))
    .limit(1);
  if (open) return { ok: true as const, url: `/r/${open.token}` };
  const r = await makeReturnLink(c.conversationId, order.id);
  return r.ok ? { ok: true as const, url: new URL(r.url).pathname } : r;
}

const Status = z.enum(["approved", "rejected", "received", "done"]);

export async function moveReturn(id: string, status: string, note: string | null) {
  try {
    await setReturnStatus(Id.parse(id), Status.parse(status), note);
    revalidatePath("/returns");
    return { ok: true as const };
  } catch (e) {
    return fail(e);
  }
}

/** Orders to start a return by hand: by number, email or customer name. */
export async function findOrdersForReturn(query: string) {
  try {
    const { isTestMode } = await import("@/lib/test-mode");
    return { ok: true as const, orders: await searchOrdersForReturn(z.string().max(200).parse(query), await isTestMode()) };
  } catch (e) {
    return fail(e);
  }
}

const Manual = z.object({
  query: z.string().max(200),
  orderId: z.string().max(200),
  status: z.enum(["submitted", "approved"]),
  choice: z.object({
    items: z
      .array(
        z.object({
          lineId: z.string().max(200),
          quantity: z.number().int().min(1).max(99),
          reason: z.enum(REASONS),
          note: z.string().max(600).nullable(),
          action: z.enum(["refund", "exchange"]),
          exchange: z.object({ variantId: z.string().max(200), title: z.string().max(200) }).nullable(),
        }),
      )
      .min(1)
      .max(30),
    shipping: z.object({
      method: z.enum(["locker", "courier"]),
      address: z.string().max(300).nullable(),
      phone: z.string().max(40).nullable(),
      date: z.string().max(10).nullable(),
    }),
    comment: z.string().max(1000).nullable(),
  }),
});

/** Saves a return the team filled in itself. */
export async function createReturnByHand(input: z.input<typeof Manual>) {
  try {
    const { isTestMode } = await import("@/lib/test-mode");
    const r = await createManualReturn(Manual.parse(input), await isTestMode());
    revalidatePath("/returns");
    return { ok: true as const, ...r };
  } catch (e) {
    return fail(e);
  }
}
