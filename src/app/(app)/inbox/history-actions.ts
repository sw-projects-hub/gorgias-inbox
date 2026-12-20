"use server";

import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { conversations, messages } from "@/db/schema";

/**
 * The messages of one of the customer's past conversations, to show folded inside the current one.
 * A conversation never opened in the app is read from Gorgias first (read only).
 */
export async function pastThread(id: string) {
  const cid = z.uuid().parse(id);
  const [c] = await db.select({ synced: conversations.messagesSyncedAt }).from(conversations).where(eq(conversations.id, cid));
  if (!c) return [];
  if (!c.synced) {
    const { syncConversationMessages } = await import("@/lib/gorgias/sync");
    await syncConversationMessages(cid).catch(() => undefined);
  }
  const rows = await db
    .select({
      id: messages.id,
      kind: messages.kind,
      authorType: messages.authorType,
      body: messages.body,
      translation: messages.translation,
      senderName: messages.senderName,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(and(eq(messages.conversationId, cid), isNull(messages.deletedAt)))
    .orderBy(asc(messages.createdAt))
    .limit(60);
  return rows.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() }));
}
