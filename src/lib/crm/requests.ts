import "server-only";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { crmRequests, type CrmRequestKind } from "@/db/schema";
import { CrmError, crmErrorText, crmFetch } from "./client";

/*
 * A replacement / return asked for from a conversation. The CRM only opens a task for a person to
 * approve; nothing is shipped or refunded from here (the CRM owner's rule: AI and the inbox never
 * cancel, ship or change money on their own).
 *
 * The CRM's contract (POST /api/v1/requests, scope requests:write, key crm_rw_; email must match the order):
 *   { order_number, email, kind: "replacement" | "return", reason, ticket_url?, inbox_url, agent }
 *   → 201 { id, url, status: "pending_review" } · 404 order not found · 409 { error: "duplicate", id, url }
 */

export type CrmRequestInput = {
  conversationId: string | null;
  orderNumber: string;
  email: string | null;
  kind: CrmRequestKind;
  reason: string;
  ticketUrl: string | null;
  inboxUrl: string;
  agent: { id: string; name: string } | null;
};

export async function sendCrmRequest(input: CrmRequestInput) {
  const order = input.orderNumber.replace(/^#/, "").trim();
  let crmId: string | null = null;
  let crmUrl: string | null = null;
  let error: string | null = null;
  const send = (inboxUrl: string | null) =>
    crmFetch<{ id: string; url?: string }>("/requests", {
      method: "POST",
      body: JSON.stringify({
        order_number: order,
        email: input.email,
        kind: input.kind,
        reason: input.reason,
        ticket_url: input.ticketUrl,
        inbox_url: inboxUrl,
        agent: input.agent?.name ?? null,
      }),
    });
  try {
    // The CRM takes inbox_url only on the host set in its INBOX_BASE_URL (400 otherwise): then once more without it.
    const r = await send(input.inboxUrl).catch((e) => {
      if (e instanceof CrmError && e.status === 400) return send(null);
      throw e;
    });
    crmId = r.id ?? null;
    crmUrl = r.url ?? null;
  } catch (e) {
    if (e instanceof CrmError && e.status === 409) error = "Вече има такава заявка в CRM-а.";
    else if (e instanceof CrmError && e.status === 404) error = "CRM-ът не намери поръчка с този номер и имейл.";
    else if (e instanceof CrmError && e.status === 403) error = "Ключът към CRM-а няма право requests:write.";
    else error = crmErrorText(e);
  }
  await db.insert(crmRequests).values({
    conversationId: input.conversationId,
    orderNumber: order,
    kind: input.kind,
    reason: input.reason,
    status: error ? "failed" : "sent",
    crmId,
    crmUrl,
    error,
    agentId: input.agent?.id ?? null,
  });
  return error ? { ok: false as const, error } : { ok: true as const, url: crmUrl };
}

export async function requestsFor(conversationId: string) {
  return db.select().from(crmRequests).where(eq(crmRequests.conversationId, conversationId)).orderBy(desc(crmRequests.createdAt)).limit(20);
}
