import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { conversations, gorgiasAccounts, messages } from "@/db/schema";
import { configOf } from "./accounts";

/** Attachments Gorgias stores itself; these need a signed link (private files show a placeholder otherwise). */
export const isGorgiasUpload = (url: string) => /^https:\/\/uploads\.gorgias\.io\//.test(url);

/** The app URL that serves attachment `index` of a message (see app/api/files). */
export const fileHref = (messageId: string, index: number) => `/api/files/${messageId}/${index}`;

const signed = new Map<string, { url: string; until: number }>();

/**
 * A short-lived signed link to the file. Uses Gorgias' download endpoint
 * (GET /api/attachment/download/<path> → 307 to a signed URL), cached until shortly before it expires.
 */
export async function signedFileUrl(messageId: string, index: number) {
  const [row] = await db
    .select({ attachments: messages.attachments, account: gorgiasAccounts })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .leftJoin(gorgiasAccounts, eq(gorgiasAccounts.id, conversations.accountId))
    .where(eq(messages.id, messageId));
  const file = row?.attachments[index];
  if (!file) return null;
  if (!isGorgiasUpload(file.url) || !row.account) return file.url;

  const hit = signed.get(file.url);
  if (hit && hit.until > Date.now()) return hit.url;

  const cfg = configOf(row.account);
  const res = await fetch(`${cfg.baseUrl}/attachment/download${new URL(file.url).pathname}`, {
    headers: { authorization: "Basic " + Buffer.from(`${cfg.email}:${cfg.apiKey}`).toString("base64") },
    redirect: "manual",
    cache: "no-store",
  });
  const loc = res.headers.get("location");
  if (!loc) return file.url;
  // X-Goog-Expires is the link's lifetime in seconds; reuse it for most of that time.
  const life = Number(new URL(loc).searchParams.get("X-Goog-Expires")) || 600;
  signed.set(file.url, { url: loc, until: Date.now() + Math.max(30, life - 60) * 1000 });
  if (signed.size > 2000) signed.delete(signed.keys().next().value!);
  return loc;
}
