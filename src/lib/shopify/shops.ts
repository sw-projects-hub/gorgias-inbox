import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { shopifyShops, stores } from "@/db/schema";

/** Shops for the settings page: never the token or secret, only a hint of it. */
export async function listShopsPublic() {
  const rows = await db.select().from(shopifyShops).orderBy(asc(shopifyShops.createdAt));
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    shopDomain: s.shopDomain,
    primaryDomain: s.primaryDomain,
    authType: s.authType,
    clientId: s.clientId,
    storeId: s.storeId,
    currency: s.currency,
    lastError: s.lastError,
    createdAt: s.createdAt.toISOString(),
  }));
}
export type PublicShop = Awaited<ReturnType<typeof listShopsPublic>>[number];

export const listStoreOptions = () =>
  db.select({ id: stores.id, name: stores.name, color: stores.color }).from(stores).orderBy(asc(stores.position), asc(stores.name));

export const getShop = async (id: string) => (await db.select().from(shopifyShops).where(eq(shopifyShops.id, id)))[0] ?? null;
