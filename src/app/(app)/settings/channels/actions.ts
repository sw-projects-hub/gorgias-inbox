"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { channelProvider, channels, channelType, stores } from "@/db/schema";
import { STORE_PALETTE } from "@/lib/gorgias/palette";

const input = z.object({
  type: z.enum(channelType.enumValues),
  provider: z.enum(channelProvider.enumValues),
  name: z.string().trim().min(1, "Въведи име").max(80),
  address: z.string().trim().min(1, "Въведи адрес").max(200),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  config: z.record(z.string(), z.string().max(500)).default({}),
});

export async function createChannel(raw: z.input<typeof input>): Promise<{ ok: true } | { error: string }> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Невалидни данни" };
  const d = parsed.data;
  if (d.type === "email" && !z.email().safeParse(d.address).success) return { error: "Невалиден имейл адрес" };

  await db.insert(channels).values({
    ...d,
    // Nothing is actually connected yet: the sync/OAuth step comes next.
    status: "disconnected",
  });
  revalidatePath("/settings/channels");
  revalidatePath("/inbox");
  return { ok: true };
}

export async function deleteChannel(id: string) {
  await db.delete(channels).where(eq(channels.id, z.uuid().parse(id)));
  revalidatePath("/settings/channels");
  revalidatePath("/inbox");
}

export async function renameChannel(id: string, name: string) {
  await db
    .update(channels)
    .set({ name: z.string().trim().min(1).max(80).parse(name) })
    .where(eq(channels.id, z.uuid().parse(id)));
  revalidatePath("/settings/channels");
  revalidatePath("/inbox");
}

/** Move a channel to a store by hand (sync won't move it back). A new store name creates the store. */
export async function setChannelStore(
  id: string,
  target: { storeId: string | null } | { newStore: string },
): Promise<{ ok: true } | { error: string }> {
  const channelId = z.uuid().parse(id);
  let storeId: string | null;
  if ("newStore" in target) {
    const name = z.string().trim().min(1).max(60).safeParse(target.newStore);
    if (!name.success) return { error: "Невалидно име на магазин." };
    const [ch] = await db.select({ accountId: channels.accountId }).from(channels).where(eq(channels.id, channelId));
    const existing = await db.select({ id: stores.id }).from(stores);
    const [row] = await db
      .insert(stores)
      .values({
        name: name.data,
        accountId: ch?.accountId ?? null,
        position: 1000 + existing.length,
        color: STORE_PALETTE[existing.length % STORE_PALETTE.length],
      })
      .returning({ id: stores.id });
    storeId = row.id;
  } else {
    storeId = target.storeId ? z.uuid().parse(target.storeId) : null;
  }
  await db.update(channels).set({ storeId, storeManual: true }).where(eq(channels.id, channelId));
  revalidatePath("/settings/channels");
  revalidatePath("/inbox");
  return { ok: true };
}
