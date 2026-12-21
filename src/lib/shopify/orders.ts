import "server-only";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { shopifyShops, type ShopifyShop } from "@/db/schema";
import { shopifyQuery } from "./client";

export interface Money {
  amount: string;
  currencyCode: string;
}

export interface ShopAddress {
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  zip: string | null;
  province: string | null;
  provinceCode: string | null;
  country: string | null;
  countryCodeV2: string | null;
  phone: string | null;
}

export interface ShopOrder {
  id: string;
  legacyResourceId: string;
  name: string;
  createdAt: string;
  cancelledAt: string | null;
  displayFinancialStatus: string | null;
  displayFulfillmentStatus: string;
  email: string | null;
  statusPageUrl: string | null;
  note: string | null;
  tags: string[];
  phone: string | null;
  totalOutstandingSet: { shopMoney: Money };
  totalPriceSet: { shopMoney: Money };
  totalRefundedSet: { shopMoney: Money };
  customer: { id: string; displayName: string; numberOfOrders: string; amountSpent: Money } | null;
  shippingAddress: ShopAddress | null;
  lineItems: {
    nodes: {
      id: string;
      title: string;
      variantTitle: string | null;
      sku: string | null;
      quantity: number;
      currentQuantity: number;
      unfulfilledQuantity: number;
      image: { url: string } | null;
      originalUnitPriceSet: { shopMoney: Money };
      variant: { id: string; product: { id: string; productType: string; tags: string[] } } | null;
    }[];
  };
  fulfillments: { status: string; createdAt: string; displayStatus: string | null; deliveredAt: string | null; trackingInfo: { number: string | null; url: string | null; company: string | null }[] }[];
}

export const ORDER_FIELDS = `
  id legacyResourceId name createdAt cancelledAt displayFinancialStatus displayFulfillmentStatus email statusPageUrl note tags phone
  totalOutstandingSet { shopMoney { amount currencyCode } }
  totalPriceSet { shopMoney { amount currencyCode } }
  totalRefundedSet { shopMoney { amount currencyCode } }
  customer { id displayName numberOfOrders amountSpent { amount currencyCode } }
  shippingAddress { name firstName lastName company address1 address2 city zip province provinceCode country countryCodeV2 phone }
  lineItems(first: 30) {
    nodes {
      id title variantTitle sku quantity currentQuantity unfulfilledQuantity
      image { url(transform: { maxWidth: 120, maxHeight: 120 }) }
      originalUnitPriceSet { shopMoney { amount currencyCode } }
      variant { id product { id productType tags } }
    }
  }
  fulfillments(first: 5) { status createdAt displayStatus deliveredAt trackingInfo(first: 3) { number url company } }
`;

/** Order numbers a customer mentions ("PL4807", "1-BG8358", "#10234"), to find orders placed with another email. */
export function orderNamesIn(text: string) {
  const found = new Set<string>();
  for (const m of text.matchAll(/(?:^|[^\w-])(\d-[A-Z]{1,4}\d{3,7}|[A-Z]{1,4}-?\d{3,7}|#\d{3,7})(?![\w-])/g)) {
    const v = m[1].replace(/^#/, "");
    // Skip things that look like years, times or postcodes rather than orders.
    if (/^\d+$/.test(v) && (v.length < 4 || /^(19|20)\d\d$/.test(v))) continue;
    found.add(v);
    if (found.size >= 5) break;
  }
  return [...found];
}

export type ShopOrders = { shop: Pick<ShopifyShop, "id" | "name" | "shopDomain" | "storeId" | "currency">; orders: ShopOrder[]; error?: string };

const cache = new Map<string, { at: number; value: ShopOrders }>();
const TTL = 60_000;
/** After a change in Shopify, so the panel shows the new state. */
export const clearOrdersCache = (shopId: string) => {
  for (const k of cache.keys()) if (k.startsWith(`${shopId}|`)) cache.delete(k);
};

export async function ordersIn(shop: ShopifyShop, emails: string[], names: string[], extra: string[] = []): Promise<ShopOrders> {
  const terms = [
    ...emails.map((e) => `email:"${e.replace(/"/g, "")}"`),
    ...extra,
    ...names.flatMap((n) => [`name:"#${n}"`, `name:"${n}"`]),
  ];
  const meta = { id: shop.id, name: shop.name, shopDomain: shop.shopDomain, storeId: shop.storeId, currency: shop.currency };
  if (!terms.length) return { shop: meta, orders: [] };
  const key = `${shop.id}|${terms.join(" OR ")}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  try {
    const data = await shopifyQuery<{ orders: { nodes: ShopOrder[] } }>(
      shop,
      `query($q: String!) { orders(first: 15, sortKey: CREATED_AT, reverse: true, query: $q) { nodes { ${ORDER_FIELDS} } } }`,
      { q: terms.join(" OR ") },
    );
    const value = { shop: meta, orders: data.orders.nodes };
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch (e) {
    return { shop: meta, orders: [], error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * The customer's orders in every connected shop (by email, plus any order number they mention).
 * Shops linked to the conversation's store come first.
 */
export async function findCustomerOrders(input: { email: string | null; text: string; storeId: string | null; customerId?: string | null }) {
  // What Кейси or the team linked to this customer: orders given by number in a chat, other emails.
  const { linkedFor } = await import("@/lib/links/service");
  const linked = input.customerId ? await linkedFor(input.customerId) : { emails: [] as string[], names: [] as string[] };
  // Test cases have fake orders: nothing is asked from Shopify.
  const { TEST_STORE_ID, testOrdersFor } = await import("@/lib/test-mode");
  if (input.storeId === TEST_STORE_ID) {
    const email = input.email?.trim().toLowerCase() ?? null;
    const names = [...new Set([...orderNamesIn(input.text), ...linked.names])];
    return { connected: true as const, results: [await testOrdersFor([email, ...linked.emails], names)], names };
  }
  const shops = await db.select().from(shopifyShops).orderBy(asc(shopifyShops.createdAt));
  if (!shops.length) return { connected: false as const, results: [] as ShopOrders[], names: [] as string[] };
  const email = input.email && /@/.test(input.email) ? input.email.trim().toLowerCase() : null;
  const names = [...new Set([...orderNamesIn(input.text), ...linked.names])];
  const emails = [...new Set([...(email ? [email] : []), ...linked.emails])];
  const results = await Promise.all(shops.map((s) => ordersIn(s, emails, names)));
  results.sort((a, b) => Number(b.shop.storeId === input.storeId) - Number(a.shop.storeId === input.storeId));
  return { connected: true as const, results, names };
}

export const adminOrderUrl = (shopDomain: string, legacyId: string) =>
  `https://admin.shopify.com/store/${shopDomain.replace(/\.myshopify\.com$/, "")}/orders/${legacyId}`;
