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
 * Contract proposed to the CRM (POST /api/v1/requests, scope requests:write):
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
  try {
    const r = await crmFetch<{ id: string; url?: string }>("/requests", {
      method: "POST",
      body: JSON.stringify({
        order_number: order,
        email: input.email,
        kind: input.kind,
        reason: input.reason,
        ticket_url: input.ticketUrl,
        inbox_url: input.inboxUrl,
        agent: input.agent?.name ?? null,
      }),
    });
    crmId = r.id ?? null;
    crmUrl = r.url ?? null;
  } catch (e) {
    if (e instanceof CrmError && e.status === 409) error = "Вече има такава заявка в CRM-а.";
    else if (e instanceof CrmError && e.status === 404) error = "CRM-ът не намери поръчката (или още не поддържа заявки).";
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
