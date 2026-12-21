"use server";

import { revalidatePath } from "next/cache";
import { eq, max } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { shopifyShops, stores } from "@/db/schema";
import { encrypt } from "@/lib/crypto";
import { normalizeShopDomain, probeShop, shopifyQuery, type ShopCredentials } from "@/lib/shopify/client";
import { getShop } from "@/lib/shopify/shops";

type Result = { ok: true } | { ok: false; error: string };

const refresh = () => {
  revalidatePath("/settings", "layout");
  revalidatePath("/inbox");
};
const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Shopify не отговори.");
const storeId = z.union([z.uuid(), z.literal("new")]).nullable();

/** "new" = a store made only in the app (no Gorgias), named after the shop, so profiles and Мапи can use it. */
async function storeFor(sid: string | null, name: string): Promise<string | null> {
  if (sid !== "new") return sid;
  const [{ last }] = await db.select({ last: max(stores.position) }).from(stores);
  const [row] = await db
    .insert(stores)
    .values({ name: name.slice(0, 60), nameManual: true, accountId: null, color: "#0d9488", position: (last ?? -1) + 1 })
    .returning({ id: stores.id });
  return row.id;
}

type CredInput = { authType: "token" | "client"; accessToken?: string; clientId?: string; clientSecret?: string };

function credentials(shopDomain: string, c: CredInput): ShopCredentials | { error: string } {
  if (c.authType === "token") {
    const t = (c.accessToken ?? "").trim();
    if (t.length < 20) return { error: "Токенът изглежда непълен (започва с shpat_)." };
    return { authType: "token", shopDomain, accessToken: t };
  }
  const id = (c.clientId ?? "").trim();
  const secret = (c.clientSecret ?? "").trim();
  if (id.length < 10) return { error: "Client ID изглежда непълен." };
  if (secret.length < 10) return { error: "Client secret изглежда непълен." };
  return { authType: "client", shopDomain, clientId: id, clientSecret: secret };
}

const secretColumns = (c: ShopCredentials, token: string | null) =>
  c.authType === "token"
    ? { authType: "token" as const, accessTokenEnc: encrypt(c.accessToken), tokenExpiresAt: null, clientId: null, clientSecretEnc: null }
    : {
        authType: "client" as const,
        clientId: c.clientId,
        clientSecretEnc: encrypt(c.clientSecret),
        accessTokenEnc: token ? encrypt(token) : null,
        tokenExpiresAt: token ? new Date(Date.now() + 23 * 3600_000) : null,
      };

/** Checks the credentials against Shopify (and that orders can be read) before saving. */
export async function addShopifyShop(input: { domain: string; name?: string; storeId: string | null } & CredInput): Promise<Result> {
  const shopDomain = normalizeShopDomain(input.domain);
  if (!shopDomain) return { ok: false, error: "Невалиден магазин. Пример: mystore (от mystore.myshopify.com)." };
  const sid = storeId.parse(input.storeId || null);
  const c = credentials(shopDomain, input);
  if ("error" in c) return { ok: false, error: c.error };
  const [dupe] = await db.select({ id: shopifyShops.id }).from(shopifyShops).where(eq(shopifyShops.shopDomain, shopDomain));
  if (dupe) return { ok: false, error: `${shopDomain} вече е добавен.` };
  try {
    const info = await probeShop(c);
    const name = (input.name ?? "").trim() || info.name;
    await db.insert(shopifyShops).values({
      name,
      shopDomain,
      storeId: await storeFor(sid, name),
      currency: info.currencyCode,
      primaryDomain: info.primaryDomain?.host ?? null,
      ...secretColumns(c, info.token),
    });
  } catch (e) {
    return { ok: false, error: errMsg(e) };
  }
  refresh();
  return { ok: true };
}

/** Rename, re-link to a store, or replace the credentials (checked first). */
export async function editShopifyShop(id: string, input: { name: string; storeId: string | null } & Partial<CredInput>): Promise<Result> {
  z.uuid().parse(id);
  const shop = await getShop(id);
  if (!shop) return { ok: false, error: "Няма такъв магазин." };
  const sid = storeId.parse(input.storeId || null);
  let secrets = {};
  const newCreds = input.authType && (input.accessToken || input.clientSecret);
  if (newCreds) {
    const c = credentials(shop.shopDomain, input as CredInput);
    if ("error" in c) return { ok: false, error: c.error };
    try {
      const info = await probeShop(c);
      secrets = { ...secretColumns(c, info.token), currency: info.currencyCode, primaryDomain: info.primaryDomain?.host ?? null };
    } catch (e) {
      return { ok: false, error: errMsg(e) };
    }
  }
  await db
    .update(shopifyShops)
    .set({ name: input.name.trim() || shop.name, storeId: await storeFor(sid, input.name.trim() || shop.name), ...secrets, ...(newCreds ? { lastError: null } : {}) })
    .where(eq(shopifyShops.id, id));
  refresh();
  return { ok: true };
}

export async function removeShopifyShop(id: string): Promise<Result> {
  z.uuid().parse(id);
  await db.delete(shopifyShops).where(eq(shopifyShops.id, id));
  refresh();
  return { ok: true };
}

/** Re-check saved credentials. */
export async function testShopifyShop(id: string): Promise<Result & { name?: string }> {
  z.uuid().parse(id);
  const shop = await getShop(id);
  if (!shop) return { ok: false, error: "Няма такъв магазин." };
  try {
    const d = await shopifyQuery<{ shop: { name: string } }>(shop, `{ shop { name } orders(first: 1) { nodes { id } } }`);
    await db.update(shopifyShops).set({ lastError: null }).where(eq(shopifyShops.id, id));
    refresh();
    return { ok: true, name: d.shop.name };
  } catch (e) {
    await db.update(shopifyShops).set({ lastError: errMsg(e) }).where(eq(shopifyShops.id, id));
    refresh();
    return { ok: false, error: errMsg(e) };
  }
}
