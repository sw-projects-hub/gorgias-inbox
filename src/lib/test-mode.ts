import "server-only";
import { cache } from "react";
import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { channels, conversationInsights, conversations, customers, deliveryNotices, messages, returnRequests, stores, syncState } from "@/db/schema";
import type { ShopOrder, ShopOrders } from "@/lib/shopify/orders";

/*
 * Test mode: the app shows only a test store with fake customers and fake Shopify orders, so whole
 * processes (like returns) can be tried end to end. Test conversations have no Gorgias id, so replies
 * stay in this app, and the fake orders never reach Shopify.
 */

export const TEST_STORE_ID = "7e570000-0000-4000-8000-000000000001";
export const TEST_CHANNEL_ID = "7e570000-0000-4000-8000-000000000002";
/** Test Instagram inbox: chats from people whose orders sit under another email or name. */
export const TEST_IG_CHANNEL_ID = "7e570000-0000-4000-8000-000000000003";
export const TEST_CHANNEL_IDS = [TEST_CHANNEL_ID, TEST_IG_CHANNEL_ID];
const KEY = "test_mode";

type State = { on: boolean; seededAt?: string };

async function state(): Promise<State> {
  const [row] = await db.select({ value: syncState.value }).from(syncState).where(eq(syncState.key, KEY));
  return (row?.value as State | undefined) ?? { on: false };
}

/** Whether the app is in test mode (once per request). */
export const isTestMode = cache(async () => (await state()).on);

async function save(v: State) {
  await db
    .insert(syncState)
    .values({ key: KEY, value: v })
    .onConflictDoUpdate({ target: syncState.key, set: { value: v, updatedAt: sql`now()` } });
}

export async function setTestMode(on: boolean) {
  const s = await state();
  if (on && !s.seededAt) {
    const seededAt = await seed();
    return save({ on, seededAt });
  }
  await save({ ...s, on });
}

/** Deletes every test case and test return, and makes the fake cases again (fresh dates). */
export async function resetTestData() {
  const s = await state();
  await wipe();
  const seededAt = await seed();
  await save({ ...s, seededAt });
}

async function wipe() {
  const convs = await db.select({ id: conversations.id, customerId: conversations.customerId }).from(conversations).where(inArray(conversations.channelId, TEST_CHANNEL_IDS));
  await db.delete(returnRequests).where(eq(returnRequests.test, true));
  await db.delete(deliveryNotices).where(eq(deliveryNotices.test, true));
  if (convs.length) {
    await db.delete(conversations).where(inArray(conversations.id, convs.map((c) => c.id)));
    await db.delete(customers).where(inArray(customers.id, [...new Set(convs.map((c) => c.customerId))]));
  }
}

/* ───────────── Fake customers and orders ───────────── */

const DAY = 86_400_000;

type Item = { sku: string; title: string; variant: string; price: string; color: string; type: string; qty?: number };
type Case = {
  name: string;
  email: string;
  lang: string;
  order: string;
  /** Days ago: ordered, delivered (null = still on the way). */
  orderedDaysAgo: number;
  deliveredDaysAgo: number | null;
  items: Item[];
  subject: string;
  messages: string[];
  hoursAgo: number;
  /** What this case lets you try, for the demo list. */
  tryIt: string;
};

const HOODIE: Omit<Item, "variant"> = { sku: "hoodie", title: "Oversize худи с качулка", price: "49.90", color: "#4b5563", type: "Hoodie" };
const JEANS: Omit<Item, "variant"> = { sku: "jeans", title: "Дънки Straight Fit", price: "59.90", color: "#1e3a8a", type: "Jeans" };
const JACKET: Omit<Item, "variant"> = { sku: "jacket", title: "Яке Bomber", price: "89.90", color: "#365314", type: "Jacket" };
const TEE: Omit<Item, "variant"> = { sku: "tee", title: "Тениска Basic", price: "19.90", color: "#f5f5f4", type: "T-Shirt" };
const SWIM: Omit<Item, "variant"> = { sku: "swim", title: "Бански Bikini Set", price: "39.90", color: "#db2777", type: "Swimwear" };
const DRESS: Omit<Item, "variant"> = { sku: "dress", title: "Рокля Midi", price: "69.90", color: "#9f1239", type: "Dress" };

const CASES: Case[] = [
  {
    name: "Petra Nováková",
    email: "petra.novakova@test.example",
    lang: "sk",
    order: "TST1001",
    orderedDaysAgo: 8,
    deliveredDaysAgo: 3,
    items: [
      { ...HOODIE, variant: "Сив / M" },
      { ...JEANS, variant: "Син / 30" },
    ],
    subject: "Výmena veľkosti",
    messages: ["Dobrý deň, mikina mi je trochu malá. Môžem ju vymeniť za veľkosť L? Ďakujem, Petra"],
    hoursAgo: 5,
    tryIt: "Замяна за друг размер (някои размери са изчерпани)",
  },
  {
    name: "Ivana Horvat",
    email: "ivana.horvat@test.example",
    lang: "hr",
    order: "TST1002",
    orderedDaysAgo: 10,
    deliveredDaysAgo: 5,
    items: [{ ...JACKET, variant: "Маслинен / S" }],
    subject: "Oštećena jakna",
    messages: ["Pozdrav, jakna je stigla s poderanim šavom na rukavu. Želim povrat novca.", "Ima li ikakvih vijesti?"],
    hoursAgo: 26,
    tryIt: "Дефект: иска снимка, доставката е за наша сметка",
  },
  {
    name: "Kovács Anna",
    email: "kovacs.anna@test.example",
    lang: "hu",
    order: "TST1003",
    orderedDaysAgo: 28,
    deliveredDaysAgo: 20,
    items: [{ ...DRESS, variant: "Бордо / M" }],
    subject: "Visszaküldés",
    messages: ["Jó napot! Szeretném visszaküldeni a ruhát, nem tetszik a színe. Hogyan tehetem meg?"],
    hoursAgo: 3,
    tryIt: "Изтекъл срок: формата не позволява връщане",
  },
  {
    name: "Jan Kowalski",
    email: "jan.kowalski@test.example",
    lang: "pl",
    order: "TST1004",
    orderedDaysAgo: 6,
    deliveredDaysAgo: 2,
    items: [
      { ...SWIM, variant: "Розов / M" },
      { ...TEE, variant: "Бял / L", qty: 2 },
    ],
    subject: "Zwrot",
    messages: ["Dzień dobry, chciałbym zwrócić strój kąpielowy i koszulki, rozmiar nie pasuje."],
    hoursAgo: 8,
    tryIt: "Бански (не се връща) + 2 тениски с избор на брой",
  },
  {
    name: "Γιώργος Παπαδόπουλος",
    email: "giorgos.papadopoulos@test.example",
    lang: "el",
    order: "TST1005",
    orderedDaysAgo: 4,
    deliveredDaysAgo: 1,
    items: [{ ...HOODIE, variant: "Черен / L" }],
    subject: "Λάθος προϊόν",
    messages: ["Γεια σας, παρήγγειλα μαύρο φούτερ αλλά ήρθε γκρι. Θέλω να το αλλάξω."],
    hoursAgo: 2,
    tryIt: "Грешен артикул на гръцки, с куриер до адрес",
  },
  {
    name: "Мария Иванова",
    email: "maria.ivanova@test.example",
    lang: "bg",
    order: "TST1006",
    orderedDaysAgo: 3,
    deliveredDaysAgo: null,
    items: [{ ...JEANS, variant: "Син / 28" }],
    subject: "Връщане",
    messages: ["Здравейте, ако дънките не ми станат, как мога да ги върна?"],
    hoursAgo: 1,
    tryIt: "Поръчка, която още пътува (без потвърдена доставка)",
  },
];

/** Every size of the fake products, with stock: what the customer can exchange for. */
const SIZES: Record<string, { colors: string[]; sizes: string[] }> = {
  hoodie: { colors: ["Сив", "Черен"], sizes: ["S", "M", "L", "XL"] },
  jeans: { colors: ["Син"], sizes: ["28", "30", "32", "34"] },
  jacket: { colors: ["Маслинен", "Черен"], sizes: ["S", "M", "L"] },
  tee: { colors: ["Бял", "Черен"], sizes: ["S", "M", "L", "XL"] },
  swim: { colors: ["Розов"], sizes: ["S", "M", "L"] },
  dress: { colors: ["Бордо", "Черен"], sizes: ["S", "M", "L"] },
};

const productGid = (sku: string) => `gid://test/Product/${sku}`;
const skuOf = (productId: string) => productId.replace("gid://test/Product/", "");

/** A simple drawing of the item in its color, so the form has pictures without any network. */
function picture(color: string, label: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="16" fill="#f4f4f5"/><path d="M38 30l14-8h16l14 8 16 14-10 14-8-6v46H40V52l-8 6-10-14z" fill="${color}" stroke="#00000022" stroke-width="2"/><text x="60" y="112" font-family="sans-serif" font-size="11" text-anchor="middle" fill="#71717a">${label}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/** Stock of a fake variant: a few sizes are sold out, so the form shows that too. */
const stockOf = (sku: string, color: string, size: string) => ((sku.length + color.length + size.charCodeAt(0)) % 5 === 0 ? 0 : 3 + (size.length % 4));

export function testVariants(productId: string) {
  const sku = skuOf(productId);
  const p = SIZES[sku];
  const item = [HOODIE, JEANS, JACKET, TEE, SWIM, DRESS].find((x) => x.sku === sku);
  if (!p || !item) return null;
  return {
    title: item.title,
    variants: p.colors.flatMap((color) =>
      p.sizes.map((size) => {
        const stock = stockOf(sku, color, size);
        return {
          id: `gid://test/ProductVariant/${sku}-${color}-${size}`,
          title: `${color} / ${size}`,
          price: item.price,
          available: stock > 0,
          stock,
          options: [
            { name: "Цвят", value: color },
            { name: "Размер", value: size },
          ],
          image: picture(color === "Черен" ? "#18181b" : item.color, `${color} ${size}`),
        };
      }),
    ),
  };
}

function orderOf(c: Case, seededAt: Date): ShopOrder {
  const at = (days: number) => new Date(seededAt.getTime() - days * DAY).toISOString();
  const total = c.items.reduce((s, i) => s + Number(i.price) * (i.qty ?? 1), 0).toFixed(2);
  const money = (amount: string) => ({ shopMoney: { amount, currencyCode: "EUR" } });
  return {
    id: `gid://test/Order/${c.order}`,
    legacyResourceId: c.order,
    name: `#${c.order}`,
    createdAt: at(c.orderedDaysAgo),
    cancelledAt: null,
    displayFinancialStatus: "PAID",
    displayFulfillmentStatus: "FULFILLED",
    email: c.email,
    statusPageUrl: null,
    note: null,
    tags: ["тест"],
    phone: null,
    totalOutstandingSet: money("0.00"),
    totalPriceSet: money(total),
    totalRefundedSet: money("0.00"),
    customer: { id: `gid://test/Customer/${c.order}`, displayName: c.name, numberOfOrders: "1", amountSpent: { amount: total, currencyCode: "EUR" } },
    shippingAddress: null,
    lineItems: {
      nodes: c.items.map((i, n) => ({
        id: `gid://test/LineItem/${c.order}-${n}`,
        title: i.title,
        variantTitle: i.variant,
        sku: i.sku,
        quantity: i.qty ?? 1,
        currentQuantity: i.qty ?? 1,
        unfulfilledQuantity: 0,
        image: { url: picture(i.color, i.variant) },
        originalUnitPriceSet: money(i.price),
        variant: { id: `gid://test/ProductVariant/${i.sku}-${i.variant.replace(" / ", "-")}`, product: { id: productGid(i.sku), productType: i.type, tags: [] } },
      })),
    },
    fulfillments: [
      {
        status: "SUCCESS",
        createdAt: at(c.orderedDaysAgo - 1),
        displayStatus: c.deliveredDaysAgo === null ? "IN_TRANSIT" : "DELIVERED",
        deliveredAt: c.deliveredDaysAgo === null ? null : at(c.deliveredDaysAgo),
        trackingInfo: [{ number: `TEST${c.order.slice(3)}BG`, url: null, company: "Тест куриер" }],
      },
    ],
  };
}

export const TEST_SHOP: ShopOrders["shop"] = { id: "test-shop", name: "Тест магазин (фалшив Shopify)", shopDomain: "test-shop.myshopify.com", storeId: TEST_STORE_ID, currency: "EUR" };

/** The fake orders of a test customer, by email or by an order number they mention. */
export async function testOrdersFor(emails: (string | null)[], names: string[], people: string[] = []): Promise<ShopOrders> {
  const s = await state();
  const seededAt = new Date(s.seededAt ?? Date.now());
  const fold = (v: string) => v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  const found = CASES.filter(
    (c) => emails.some((e) => e && c.email === e) || names.some((n) => n.replace(/^#/, "") === c.order) || people.some((p) => fold(p) === fold(c.name)),
  );
  return { shop: TEST_SHOP, orders: found.map((c) => orderOf(c, seededAt)) };
}

export type DemoCase = { conversationId: string; name: string; lang: string; order: string; tryIt: string };

/** The test customers with what each lets you try, for "try the form as a customer". */
export async function demoCases(): Promise<DemoCase[]> {
  const rows = await db
    .select({ id: conversations.id, email: customers.email })
    .from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .where(eq(conversations.channelId, TEST_CHANNEL_ID));
  return CASES.flatMap((c) => {
    const row = rows.find((r) => r.email === c.email);
    return row ? [{ conversationId: row.id, name: c.name, lang: c.lang, order: `#${c.order}`, tryIt: c.tryIt }] : [];
  });
}

const IG_CASES = [
  {
    name: "Mimi",
    handle: "mimi.iv92",
    lang: "bg",
    message: "Здравейте! Направих поръчка TST1006 преди няколко дни, но тениската ми е малка 😕 Може ли да я сменя с размер M?",
  },
  {
    name: "Tomislav",
    handle: "tomi.h_zg",
    lang: "hr",
    message: "Bok, imam narudžbu na ime Ivana Horvat (moja supruga) i želio bih je otkazati, molim vas. Hvala!",
  },
];

/** Makes the test store, its channel and the fake conversations. Returns the time the dates count from. */
async function seed() {
  const now = new Date();
  await db
    .insert(stores)
    .values({ id: TEST_STORE_ID, name: "Тест магазин", nameManual: true, color: "#f59e0b", position: 999 })
    .onConflictDoNothing();
  await db
    .insert(channels)
    .values({ id: TEST_CHANNEL_ID, type: "email", provider: "imap", name: "Тест имейл", address: "test@test.example", color: "#f59e0b", storeId: TEST_STORE_ID, storeManual: true, config: { test: true } })
    .onConflictDoNothing();

  await db
    .insert(channels)
    .values({ id: TEST_IG_CHANNEL_ID, type: "instagram_dm", provider: "meta", name: "Тест Instagram", address: "@test.store", color: "#ec4899", storeId: TEST_STORE_ID, storeManual: true, config: { test: true } })
    .onConflictDoNothing();
  // Instagram chats with no email: Кейси links them to the order by its number, or suggests one by name.
  for (const [i, c] of IG_CASES.entries()) {
    const [cust] = await db.insert(customers).values({ name: c.name, instagramHandle: c.handle }).returning({ id: customers.id });
    const last = new Date(now.getTime() - (i + 1) * 1.5 * 3_600_000);
    const [conv] = await db
      .insert(conversations)
      .values({
        channelId: TEST_IG_CHANNEL_ID,
        customerId: cust.id,
        status: "open",
        lastMessageAt: last,
        lastMessagePreview: c.message.slice(0, 200),
        waitingSince: last,
        messagesSyncedAt: now,
      })
      .returning({ id: conversations.id });
    await db.insert(messages).values({ conversationId: conv.id, kind: "inbound", authorType: "customer", body: c.message, lang: c.lang, senderName: c.name, createdAt: last });
  }

  for (const c of CASES) {
    const [cust] = await db.insert(customers).values({ name: c.name, email: c.email }).returning({ id: customers.id });
    const last = new Date(now.getTime() - c.hoursAgo * 3_600_000);
    const [conv] = await db
      .insert(conversations)
      .values({
        channelId: TEST_CHANNEL_ID,
        customerId: cust.id,
        subject: `${c.subject} · ${c.order}`,
        status: "open",
        lastMessageAt: last,
        lastMessagePreview: c.messages.at(-1)!.slice(0, 200),
        waitingSince: new Date(last.getTime() - (c.messages.length - 1) * 3 * 3_600_000),
        messagesSyncedAt: now,
      })
      .returning({ id: conversations.id });
    await db.insert(messages).values(
      c.messages.map((body, i) => ({
        conversationId: conv.id,
        kind: "inbound" as const,
        authorType: "customer" as const,
        body: i === 0 ? `${body}\n\nПоръчка: ${c.order}` : body,
        lang: c.lang,
        senderName: c.name,
        senderAddress: c.email,
        createdAt: new Date(last.getTime() - (c.messages.length - 1 - i) * 3 * 3_600_000),
      })),
    );
  }
  // Fresh cases get a fresh analysis.
  await db.delete(conversationInsights).where(inArray(conversationInsights.conversationId, db.select({ id: conversations.id }).from(conversations).where(inArray(conversations.channelId, TEST_CHANNEL_IDS))));
  return now.toISOString();
}
