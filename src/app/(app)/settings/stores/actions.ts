"use server";

/*
 * Stores are edited only in this app: nothing here calls Gorgias. Sync keeps these edits
 * (renamed stores keep their name, deleted ones stay deleted, moved channels stay put).
 */

import { eq, inArray, max, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { channels, gorgiasAccounts, stores } from "@/db/schema";

type Result = { ok: true } | { ok: false; error: string };
const Id = z.uuid();
const Color = z.string().regex(/^#[0-9a-f]{6}$/i);
const Name = z.string().trim().min(1, "Дай име на магазина.").max(60, "Името е твърде дълго.");

const done = () => revalidatePath("/", "layout");

export async function createStore(input: { name: string; color: string; channelIds: string[] }): Promise<Result> {
  const parsed = z.object({ name: Name, color: Color, channelIds: z.array(Id) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Невалидни данни." };
  const { name, color, channelIds } = parsed.data;

  // A store made of one Gorgias account's channels belongs to that account.
  const chs = channelIds.length
    ? await db.select({ accountId: channels.accountId }).from(channels).where(inArray(channels.id, channelIds))
    : [];
  const accs = [...new Set(chs.map((c) => c.accountId))];
  const [{ last }] = await db.select({ last: max(stores.position) }).from(stores);

  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(stores)
      .values({ name, color, nameManual: true, accountId: accs.length === 1 ? accs[0] : null, position: (last ?? -1) + 1 })
      .returning({ id: stores.id });
    if (channelIds.length)
      await tx.update(channels).set({ storeId: row.id, storeManual: true }).where(inArray(channels.id, channelIds));
  });
  done();
  return { ok: true };
}

export async function updateStore(id: string, input: { name?: string; color?: string }): Promise<Result> {
  const parsed = z.object({ id: Id, name: Name.optional(), color: Color.optional() }).safeParse({ id, ...input });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Невалидни данни." };
  const { name, color } = parsed.data;
  if (name === undefined && color === undefined) return { ok: true };
  await db
    .update(stores)
    .set({ ...(name !== undefined && { name, nameManual: true }), ...(color !== undefined && { color }) })
    .where(eq(stores.id, id));
  done();
  return { ok: true };
}

/** Deletes a store in the app; its channels go to "Без магазин". Conversations are untouched. */
export async function deleteStore(id: string): Promise<Result> {
  if (!Id.safeParse(id).success) return { ok: false, error: "Няма такъв магазин." };
  const [st] = await db.select().from(stores).where(eq(stores.id, id));
  if (!st) return { ok: true };
  await db.transaction(async (tx) => {
    await tx.update(channels).set({ storeId: null, storeManual: true }).where(eq(channels.storeId, id));
    // A store mirrored from a Gorgias section would come back on the next sync without this.
    if (st.accountId && st.gorgiasSectionId != null)
      await tx
        .update(gorgiasAccounts)
        .set({ ignoredSections: sql`array_append(${gorgiasAccounts.ignoredSections}, ${st.gorgiasSectionId}::bigint)` })
        .where(eq(gorgiasAccounts.id, st.accountId));
    await tx.delete(stores).where(eq(stores.id, id));
  });
  done();
  return { ok: true };
}

/** Puts channels in a store (or takes them out with null). Sync won't move them back. */
export async function moveChannels(channelIds: string[], storeId: string | null): Promise<Result> {
  if (!z.array(Id).min(1).safeParse(channelIds).success || (storeId !== null && !Id.safeParse(storeId).success))
    return { ok: false, error: "Невалидни данни." };
  await db.update(channels).set({ storeId, storeManual: true }).where(inArray(channels.id, channelIds));
  done();
  return { ok: true };
}
