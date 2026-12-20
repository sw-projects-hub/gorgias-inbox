import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { shopifyShops, type ShopifyShop } from "@/db/schema";
import { decrypt, encrypt } from "@/lib/crypto";

export const SHOPIFY_API_VERSION = "2026-10";

export class ShopifyError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** "CavoWear", "cavowear", "https://cavowear.myshopify.com/admin" → "cavowear.myshopify.com" */
export function normalizeShopDomain(input: string) {
  const d = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.myshopify\.com$/, "");
  // admin.shopify.com/store/<handle>
  const m = input.match(/admin\.shopify\.com\/store\/([a-z0-9-]+)/i);
  const handle = m ? m[1].toLowerCase() : d;
  return /^[a-z0-9][a-z0-9-]*$/.test(handle) ? `${handle}.myshopify.com` : null;
}

export type ShopCredentials =
  | { authType: "token"; shopDomain: string; accessToken: string }
  | { authType: "client"; shopDomain: string; clientId: string; clientSecret: string };

/** Client credentials grant: a Dev Dashboard app's id + secret → a token valid for 24 h. */
async function exchangeClientCredentials(shopDomain: string, clientId: string, clientSecret: string) {
  const res = await fetch(`https://${shopDomain}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret }),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    if (res.status === 404) throw new ShopifyError(404, `Няма такъв магазин: ${shopDomain}.`);
    if (/shop_not_permitted/.test(text))
      throw new ShopifyError(res.status, "Магазинът не е в същата организация като приложението в Dev Dashboard.");
    if (/application_cannot_be_found|invalid_client/.test(text)) throw new ShopifyError(res.status, "Грешен Client ID или Client secret.");
    if (/app_not_installed|not installed/i.test(text)) throw new ShopifyError(res.status, "Приложението не е инсталирано в този магазин.");
    throw new ShopifyError(res.status, `Shopify отказа токен (${res.status}): ${text.slice(0, 160)}`);
  }
  const j = JSON.parse(text) as { access_token: string; expires_in?: number; scope?: string };
  return { token: j.access_token, expiresAt: new Date(Date.now() + ((j.expires_in ?? 86399) - 300) * 1000), scope: j.scope ?? "" };
}

/** A usable token for a saved shop; renews and stores client-credential tokens when they run out. */
async function tokenFor(shop: ShopifyShop) {
  if (shop.authType === "token") return decrypt(shop.accessTokenEnc!);
  if (shop.accessTokenEnc && shop.tokenExpiresAt && shop.tokenExpiresAt > new Date()) return decrypt(shop.accessTokenEnc);
  const t = await exchangeClientCredentials(shop.shopDomain, shop.clientId!, decrypt(shop.clientSecretEnc!));
  await db
    .update(shopifyShops)
    .set({ accessTokenEnc: encrypt(t.token), tokenExpiresAt: t.expiresAt })
    .where(eq(shopifyShops.id, shop.id));
  return t.token;
}

async function credsToken(c: ShopCredentials) {
  if (c.authType === "token") return { token: c.accessToken, scope: null as string | null };
  const t = await exchangeClientCredentials(c.shopDomain, c.clientId, c.clientSecret);
  return { token: t.token, scope: t.scope };
}

async function post<T>(shopDomain: string, token: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`https://${shopDomain}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-shopify-access-token": token },
        body: JSON.stringify({ query, variables }),
        cache: "no-store",
      });
    } catch {
      // The connection dropped ("fetch failed"): usually a blip, so try again before giving up.
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        continue;
      }
      throw new ShopifyError(0, "Няма връзка със Shopify в момента. Опитай пак след малко.");
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      continue;
    }
    const text = await res.text();
    if (res.status === 401) throw new ShopifyError(401, "Shopify не прие токена (401). Провери ключа.");
    if (res.status === 402) throw new ShopifyError(402, "Магазинът е замразен или неплатен (402).");
    if (res.status === 403) throw new ShopifyError(403, "Нямаш права (403). Дай на приложението достъп read_orders и read_customers.");
    if (res.status === 404) throw new ShopifyError(404, `Няма такъв магазин: ${shopDomain}.`);
    if (!res.ok) throw new ShopifyError(res.status, `Shopify върна ${res.status}.`);
    const j = JSON.parse(text) as { data?: T; errors?: { message: string; extensions?: { code?: string } }[] };
    if (j.errors?.length) {
      const e = j.errors[0];
      if (e.extensions?.code === "THROTTLED" && attempt < 2) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      if (/not approved to access/i.test(e.message))
        throw new ShopifyError(
          403,
          `Shopify: „${e.message}“ Приложението няма достъп до защитените данни на клиентите. В Dev Dashboard → приложението → Settings → Access requests → Protected customer data access → Manage избери данните (ниво 1 и полетата име, имейл, телефон, адрес) и натисни Request access.`,
        );
      if (e.extensions?.code === "ACCESS_DENIED")
        throw new ShopifyError(403, `Shopify: „${e.message}“ Липсва scope. Провери, че версията със scopes е пусната (Release) и че магазинът е одобрил промяната.`);
      throw new ShopifyError(400, e.message);
    }
    return j.data as T;
  }
}

/** Errors that mean the connection itself is broken (not one bad query): shown in the rail's status. */
const BROKEN = new Set([401, 402, 403, 404]);

export async function shopifyQuery<T>(shop: ShopifyShop, query: string, variables?: Record<string, unknown>) {
  try {
    const data = await post<T>(shop.shopDomain, await tokenFor(shop), query, variables);
    if (shop.lastError) await db.update(shopifyShops).set({ lastError: null }).where(eq(shopifyShops.id, shop.id));
    return data;
  } catch (e) {
    if (e instanceof ShopifyError && (BROKEN.has(e.status) || e.message.startsWith("Shopify отказа токен") || /Client ID|не е инсталирано|организация/.test(e.message)))
      await db.update(shopifyShops).set({ lastError: e.message }).where(eq(shopifyShops.id, shop.id));
    throw e;
  }
}

/** Checks new credentials: returns the shop's name, currency and domain (and the scopes, when Shopify tells). */
export async function probeShop(c: ShopCredentials) {
  const { token, scope } = await credsToken(c);
  const data = await post<{ shop: { name: string; currencyCode: string; primaryDomain: { host: string } | null } }>(
    c.shopDomain,
    token,
    `{ shop { name currencyCode primaryDomain { host } } }`,
  );
  // An orders query (with the customer's email) proves the app can see what the panel needs.
  try {
    await post(c.shopDomain, token, `{ orders(first: 1) { nodes { id email customer { id } } } }`);
  } catch (e) {
    if (e instanceof ShopifyError && scope !== null)
      throw new ShopifyError(e.status, `${e.message}\n\nДадени права на токена: ${scope || "(няма)"}`);
    throw e;
  }
  return { ...data.shop, scope, token: c.authType === "client" ? token : null };
}
