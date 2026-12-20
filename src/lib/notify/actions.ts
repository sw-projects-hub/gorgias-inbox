"use server";

import { and, desc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { channels, conversations, customers } from "@/db/schema";

/** The newest customer message across open conversations (what the notification sound listens to). */
export async function latestCustomerMessage() {
  const [row] = await db
    .select({
      id: conversations.id,
      at: conversations.waitingSince,
      subject: conversations.subject,
      preview: conversations.lastMessagePreview,
      name: customers.name,
      channelType: channels.type,
      channelName: channels.name,
    })
    .from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .innerJoin(channels, eq(channels.id, conversations.channelId))
    .where(and(eq(conversations.status, "open"), isNotNull(conversations.waitingSince), eq(conversations.spam, false)))
    .orderBy(desc(conversations.waitingSince))
    .limit(1);
  return row
    ? {
        id: row.id,
        at: row.at!.toISOString(),
        title: row.subject,
        name: row.name,
        preview: row.preview,
        channelType: row.channelType,
        channelName: row.channelName,
      }
    : null;
}

/** The bell's feed: new cases, replies, angry customers, returns, reminders, delivery notices. */
export async function notifications() {
  const { notificationFeed } = await import("./feed");
  try {
    return { ok: true as const, items: await notificationFeed() };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
  }
}
