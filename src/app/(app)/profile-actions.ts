"use server";

import { eq, inArray, max } from "drizzle-orm";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { profiles, stores } from "@/db/schema";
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
  if (storeIds.length) await db.update(stores).set({ profileId: p.id }).where(inArray(stores.id, storeIds));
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

/** Deletes a profile; its stores stay, without a profile. */
export async function deleteProfile(id: string): Promise<Result> {
  if (!Id.safeParse(id).success) return { ok: false, error: "Няма такъв профил." };
  await db.delete(profiles).where(eq(profiles.id, id));
  const jar = await cookies();
  if (jar.get(PROFILE_COOKIE)?.value === id) jar.delete(PROFILE_COOKIE);
  done();
  return { ok: true };
}

/** Puts a store in a profile (a store is in one profile at most), or takes it out (null). */
export async function setStoreProfile(storeId: string, profileId: string | null): Promise<Result> {
  if (!Id.safeParse(storeId).success || (profileId !== null && !Id.safeParse(profileId).success))
    return { ok: false, error: "Невалидни данни." };
  if (profileId) {
    const [p] = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, profileId)).limit(1);
    if (!p) return { ok: false, error: "Профилът вече не съществува." };
  }
  await db.update(stores).set({ profileId }).where(eq(stores.id, storeId));
  done();
  return { ok: true };
}
