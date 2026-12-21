"use server";

import { and, eq, max } from "drizzle-orm";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { profileStores, profiles } from "@/db/schema";
import { PROFILE_COOKIE } from "@/lib/profiles";

type Result = { ok: true } | { ok: false; error: string };
const Id = z.string().uuid();
const Color = z.string().regex(/^#[0-9a-f]{6}$/i);
const Name = z.string().trim().min(1, "Дай име на профила.").max(40, "Името е твърде дълго.");

function done() {
  revalidatePath("/", "layout");
}

/** Switches the app to a profile (null = all profiles). */
export async function switchProfile(id: string | null): Promise<Result> {
  const jar = await cookies();
  if (id === null) jar.delete(PROFILE_COOKIE);
  else {
    if (!Id.safeParse(id).success) return { ok: false, error: "Няма такъв профил." };
    jar.set(PROFILE_COOKIE, id, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  }
  done();
  return { ok: true };
}

export async function createProfile(input: { name: string; color: string; storeIds: string[] }): Promise<Result & { id?: string }> {
  const parsed = z.object({ name: Name, color: Color, storeIds: z.array(Id) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Невалидни данни." };
  const { name, color, storeIds } = parsed.data;
  const [{ last }] = await db.select({ last: max(profiles.position) }).from(profiles);
  const [p] = await db
    .insert(profiles)
    .values({ name, color, position: (last ?? -1) + 1 })
    .returning({ id: profiles.id });
  if (storeIds.length) await db.insert(profileStores).values(storeIds.map((storeId) => ({ profileId: p.id, storeId }))).onConflictDoNothing();
  done();
  return { ok: true, id: p.id };
}

export async function updateProfile(id: string, input: { name?: string; color?: string }): Promise<Result> {
  const parsed = z.object({ id: Id, name: Name.optional(), color: Color.optional() }).safeParse({ id, ...input });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Невалидни данни." };
  const { name, color } = parsed.data;
  if (name === undefined && color === undefined) return { ok: true };
  await db.update(profiles).set({ ...(name !== undefined && { name }), ...(color !== undefined && { color }) }).where(eq(profiles.id, id));
  done();
  return { ok: true };
}

/** Deletes a profile; its stores stay (and stay in any other profile they are in). */
export async function deleteProfile(id: string): Promise<Result> {
  if (!Id.safeParse(id).success) return { ok: false, error: "Няма такъв профил." };
  await db.delete(profiles).where(eq(profiles.id, id));
  const jar = await cookies();
  if (jar.get(PROFILE_COOKIE)?.value === id) jar.delete(PROFILE_COOKIE);
  done();
  return { ok: true };
}

/** Adds a store to a profile or takes it out. A store can be in several profiles; the others aren't touched. */
export async function setStoreInProfile(storeId: string, profileId: string, inProfile: boolean): Promise<Result> {
  if (!Id.safeParse(storeId).success || !Id.safeParse(profileId).success) return { ok: false, error: "Невалидни данни." };
  if (inProfile) {
    const [p] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, profileId)).limit(1);
    if (!p) return { ok: false, error: "Профилът вече не съществува." };
    await db.insert(profileStores).values({ profileId, storeId }).onConflictDoNothing();
  } else {
    await db.delete(profileStores).where(and(eq(profileStores.profileId, profileId), eq(profileStores.storeId, storeId)));
  }
  done();
  return { ok: true };
}
