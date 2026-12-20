"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { channels, conversations, conversationTags, messages, priority, conversationStatus, stores, tags } from "@/db/schema";
import { getCurrentAgent } from "@/lib/current-agent";
import { hasAccounts } from "@/lib/gorgias/accounts";
import { pushAssignee, pushCommentVisibility, pushMessage, pushNewTag, pushPriority, pushSnooze, pushSpam, pushStatus, pushTagChange } from "@/lib/gorgias/push";
import { extendHistory, runGorgiasSync } from "@/lib/gorgias/sync";

/*
 * Every change goes to Gorgias first (for conversations that came from Gorgias),
 * then to the local copy. If Gorgias refuses, the action throws and nothing changes locally.
 * Starred / read state are local-only.
 */

const ids = z.array(z.uuid()).min(1).max(500);
const done = () => revalidatePath("/inbox");

export async function setStatus(conversationIds: string[], status: (typeof conversationStatus.enumValues)[number]) {
  const parsed = ids.parse(conversationIds);
  z.enum(conversationStatus.enumValues).parse(status);
  if (status !== "snoozed") await pushStatus(parsed, status === "closed" ? "closed" : "open");
  await db
    .update(conversations)
    .set({ status, snoozedUntil: status === "snoozed" ? undefined : null })
    .where(inArray(conversations.id, parsed));
  done();
}

/** Marks tickets as spam (in Gorgias too); they leave the inbox. */
export async function markSpam(conversationIds: string[]) {
  const parsed = ids.parse(conversationIds);
  await pushSpam(parsed, true);
  await db.update(conversations).set({ spam: true }).where(inArray(conversations.id, parsed));
  done();
}

export async function snooze(conversationIds: string[], untilIso: string) {
  const parsed = ids.parse(conversationIds);
  const until = new Date(z.iso.datetime().parse(untilIso));
  await pushSnooze(parsed, until);
  await db.update(conversations).set({ status: "snoozed", snoozedUntil: until }).where(inArray(conversations.id, parsed));
  done();
}

export async function setPriority(conversationIds: string[], value: (typeof priority.enumValues)[number]) {
  const parsed = ids.parse(conversationIds);
  z.enum(priority.enumValues).parse(value);
  await pushPriority(parsed, value);
  await db.update(conversations).set({ priority: value }).where(inArray(conversations.id, parsed));
  done();
}

export async function assign(conversationIds: string[], agentId: string | null) {
  const parsed = ids.parse(conversationIds);
  z.uuid().nullable().parse(agentId);
  await pushAssignee(parsed, agentId);
  await db.update(conversations).set({ assigneeId: agentId }).where(inArray(conversations.id, parsed));
  done();
}

export async function setStarred(conversationIds: string[], starred: boolean) {
  await db.update(conversations).set({ starred }).where(inArray(conversations.id, ids.parse(conversationIds)));
  done();
}

/**
 * `refresh: false` skips re-rendering the current page: the open case calls it that way, since
 * re-rendering a case marks it read again. It navigates to the list itself, which loads fresh data.
 */
export async function setUnread(conversationIds: string[], unread: boolean, refresh = true) {
  await db.update(conversations).set({ unread }).where(inArray(conversations.id, ids.parse(conversationIds)));
  if (refresh) done();
}

export async function addTag(conversationIds: string[], tagId: string) {
  const parsed = ids.parse(conversationIds);
  z.uuid().parse(tagId);
  await pushTagChange(parsed, tagId, true);
  await db
    .insert(conversationTags)
    .values(parsed.map((conversationId) => ({ conversationId, tagId })))
    .onConflictDoNothing();
  done();
}

export async function removeTag(conversationIds: string[], tagId: string) {
  const parsed = ids.parse(conversationIds);
  await pushTagChange(parsed, z.uuid().parse(tagId), false);
  await db
    .delete(conversationTags)
    .where(and(inArray(conversationTags.conversationId, parsed), eq(conversationTags.tagId, tagId)));
  done();
}

export async function createTag(name: string, color?: string): Promise<{ id: string } | { error: string }> {
  const clean = z.string().trim().min(1).max(40).safeParse(name);
  if (!clean.success) return { error: "Невалидно име на таг." };
  const [dupe] = await db.select({ id: tags.id }).from(tags).where(eq(tags.name, clean.data));
  if (dupe) return { error: "Вече има таг с това име." };
  try {
    const [row] = await db
      .insert(tags)
      .values({ name: clean.data, color: color ?? "#3b82f6" })
      .returning({ id: tags.id });
    // Tags are shared by name across stores: create it in every connected Gorgias account.
    if (await hasAccounts()) {
      try {
        await pushNewTag(row.id);
      } catch (e) {
        await db.delete(tags).where(eq(tags.id, row.id));
        throw e;
      }
    }
    done();
    return row;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Неуспешно създаване на таг." };
  }
}

/** Sends through Gorgias when linked; otherwise (demo data) only stores the message. */
export async function sendMessage(input: { conversationId: string; body: string; note: boolean; close?: boolean }) {
  const data = z
    .object({ conversationId: z.uuid(), body: z.string().trim().min(1).max(20000), note: z.boolean(), close: z.boolean().optional() })
    .parse(input);
  const me = await getCurrentAgent();

  const sent = await pushMessage(data.conversationId, data.body, data.note, me?.id ?? null);
  if (sent) {
    if (data.close) await setStatus([data.conversationId], "closed");
    done();
    return;
  }

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.insert(messages).values({
      conversationId: data.conversationId,
      kind: data.note ? "note" : "outbound",
      authorType: "agent",
      agentId: me?.id ?? null,
      body: data.body,
      createdAt: now,
    });
    if (!data.note) {
      await tx
        .update(conversations)
        .set({
          lastMessageAt: now,
          lastMessagePreview: data.body.slice(0, 200),
          waitingSince: null,
          unread: false,
          status: data.close ? "closed" : "pending",
        })
        .where(eq(conversations.id, data.conversationId));
    } else if (data.close) {
      await tx.update(conversations).set({ status: "closed" }).where(eq(conversations.id, data.conversationId));
    }
  });
  done();
}

/** Pull fresh changes from Gorgias (used by the auto-sync timer and the "Синхронизирай" button). */
export async function syncNow(force = false) {
  const res = await runGorgiasSync({ force });
  if (res.ok && res.changed > 0) done();
  return res;
}

const sidebarOrder = z.object({
  storeIds: z.array(z.uuid()).max(200),
  groups: z
    .array(z.object({ storeId: z.uuid().nullable(), channelIds: z.array(z.uuid()).max(500) }))
    .max(201),
});

/**
 * Saves the sidebar order after drag & drop: store order, channel order inside each store,
 * and channels dragged to another store (marked manual so sync leaves them there).
 */
export async function saveSidebarOrder(raw: z.input<typeof sidebarOrder>) {
  const { storeIds, groups } = sidebarOrder.parse(raw);
  const current = new Map(
    (await db.select({ id: channels.id, storeId: channels.storeId }).from(channels)).map((c) => [c.id, c.storeId]),
  );
  await db.transaction(async (tx) => {
    for (const [i, id] of storeIds.entries()) await tx.update(stores).set({ position: i }).where(eq(stores.id, id));
    for (const g of groups) {
      for (const [i, id] of g.channelIds.entries()) {
        if (!current.has(id)) continue;
        const moved = current.get(id) !== g.storeId;
        await tx
          .update(channels)
          .set(moved ? { position: i, storeId: g.storeId, storeManual: true } : { position: i })
          .where(eq(channels.id, id));
      }
    }
  });
  done();
  revalidatePath("/settings/channels");
}

/** "Зареди по-стари": the next sync runs also pull the previous month from Gorgias. */
export async function loadOlder() {
  const from = await extendHistory();
  return { from: from?.toISOString() ?? null };
}

/** Hide / show a Facebook or Instagram comment for everyone but its author (via Gorgias). */
export async function setCommentHidden(messageId: string, hide: boolean): Promise<{ ok: true } | { error: string }> {
  z.uuid().parse(messageId);
  try {
    await pushCommentVisibility(messageId, hide);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  done();
  return { ok: true };
}

/** Translates the customer's foreign-language messages in a conversation (once per message). */
export async function translateMessages(conversationId: string): Promise<{ ok: true; translated: number } | { ok: false; error: string }> {
  const { translateConversation } = await import("@/lib/ai/translate");
  const { aiErrorMessage } = await import("@/lib/ai/client");
  try {
    const r = await translateConversation(z.uuid().parse(conversationId));
    if (r.translated) done();
    return { ok: true, translated: r.translated };
  } catch (e) {
    return { ok: false, error: aiErrorMessage(e) };
  }
}

/** Translates the agent's draft into the customer's language. */
export async function translateDraft(text: string, lang: string): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const { translateReply } = await import("@/lib/ai/translate");
  const { aiErrorMessage } = await import("@/lib/ai/client");
  const body = z.string().trim().min(1).max(20000).safeParse(text);
  const code = z.string().regex(/^[a-z]{2,3}$/).safeParse(lang);
  if (!body.success || !code.success) return { ok: false, error: "Няма текст за превод." };
  try {
    return { ok: true, text: await translateReply(body.data, code.data) };
  } catch (e) {
    return { ok: false, error: aiErrorMessage(e) };
  }
}

/** A Bulgarian draft reply written by Claude; text already in the reply box is used as instructions. */
export async function aiDraft(conversationId: string, instructions: string): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const { draftReply } = await import("@/lib/ai/draft");
  const { aiErrorMessage } = await import("@/lib/ai/client");
  try {
    const me = await getCurrentAgent();
    return { ok: true, text: await draftReply(z.uuid().parse(conversationId), instructions.slice(0, 4000), me?.name ?? null) };
  } catch (e) {
    return { ok: false, error: aiErrorMessage(e) };
  }
}
