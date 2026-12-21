import "server-only";
import { asc, eq, inArray, ne, notInArray } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/db";
import { channels, profileStores, profiles, stores } from "@/db/schema";
import { TEST_CHANNEL_IDS, TEST_STORE_ID, isTestMode } from "@/lib/test-mode";

/** The profile shown in the app: a profile id, or missing for "Всички профили". */
export const PROFILE_COOKIE = "profile";

export async function listProfiles() {
  return db.select().from(profiles).orderBy(asc(profiles.position), asc(profiles.createdAt));
}

/** The profile picked in the switcher, or null for all of them (also when it was deleted). */
export async function getActiveProfile() {
  const id = (await cookies()).get(PROFILE_COOKIE)?.value;
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [p] = await db.select().from(profiles).where(eq(profiles.id, id)).limit(1);
  return p ?? null;
}

/**
 * What the app is limited to: in test mode only the test store; otherwise the active profile's stores
 * and their channels, and never the test store. Null = everything (there is no test store yet).
 * `profile` is null when no profile is picked.
 */
export async function getProfileScope(): Promise<{ profile: { id: string | null; name: string } | null; storeIds: Set<string>; channelIds: string[]; test: boolean } | null> {
  if (await isTestMode()) return { profile: { id: null, name: "Тест мод" }, storeIds: new Set([TEST_STORE_ID]), channelIds: TEST_CHANNEL_IDS, test: true };
  const profile = await getActiveProfile();
  if (!profile) {
    const [hasTest] = await db.select({ id: stores.id }).from(stores).where(eq(stores.id, TEST_STORE_ID));
    if (!hasTest) return null;
    const [storeRows, channelRows] = await Promise.all([
      db.select({ id: stores.id }).from(stores).where(ne(stores.id, TEST_STORE_ID)),
      db.select({ id: channels.id }).from(channels).where(notInArray(channels.id, TEST_CHANNEL_IDS)),
    ]);
    return { profile: null, storeIds: new Set(storeRows.map((s) => s.id)), channelIds: channelRows.map((c) => c.id), test: false };
  }
  const storeRows = await db.select({ id: profileStores.storeId }).from(profileStores).where(eq(profileStores.profileId, profile.id));
  const storeIds = storeRows.map((s) => s.id);
  const channelRows = storeIds.length
    ? await db.select({ id: channels.id }).from(channels).where(inArray(channels.storeId, storeIds))
    : [];
  return { profile: { id: profile.id, name: profile.name }, storeIds: new Set(storeIds), channelIds: channelRows.map((c) => c.id), test: false };
}
export type ProfileScope = Awaited<ReturnType<typeof getProfileScope>>;
