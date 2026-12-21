import "server-only";
import { and, desc, eq, gt, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { channels, conversations, gorgiasAccounts, customers, deliveryNotices, messages, shopifyShops, stores, syncState, type NoticeKind } from "@/db/schema";
import { shopifyQuery } from "@/lib/shopify/client";
import { asFormLang, storeLang, type FormLang } from "@/lib/returns/i18n";
import { pickupSince, readTracking, type Tracking } from "@/lib/tracking";
import { estimate, transitFor, transitStats } from "@/lib/tracking/transit";
import { isTestMode, TEST_STORE_ID, TEST_CHANNEL_ID } from "@/lib/test-mode";
import { moneyText, noticeText, windowText } from "./texts";

/**
 * Delivery notices: once a day the parcels on their way are checked against their tracking, and a
 * message is prepared when one is about to arrive (1–2 days), is waiting at an office / locker, or is
 * still waiting 3+ days later. Nothing goes out until the team approves it on the notices page.
 */

const DAY = 86_400_000;
const SCAN_KEY = "delivery_scan";
const PER_SHOP = 300; // tracking pages read per store per scan, to stay gentle with the tracking site
const ORDER_PAGES = 10; // up to 1000 shipped orders per store from the last 21 days
const TAG = "delivery_notice";

type OrderRow = {
  id: string;
  name: string;
  createdAt: string;
  email: string | null;
  cancelledAt: string | null;
  customer: { firstName: string | null; displayName: string | null } | null;
  shippingAddress: { firstName: string | null; countryCodeV2: string | null } | null;
  totalOutstandingSet: { shopMoney: { amount: string; currencyCode: string } };
  fulfillments: { displayStatus: string | null; trackingInfo: { number: string | null; url: string | null; company: string | null }[] }[];
};

const ORDERS = `query($q: String!, $cursor: String) {
  orders(first: 100, after: $cursor, sortKey: CREATED_AT, reverse: true, query: $q) {
    pageInfo { hasNextPage endCursor }
    nodes { id name createdAt email cancelledAt customer { firstName displayName } shippingAddress { firstName countryCodeV2 }
      totalOutstandingSet { shopMoney { amount currencyCode } }
      fulfillments(first: 3) { displayStatus trackingInfo(first: 2) { number url company } } }
  }
}`;

type Candidate = { shopName: string; storeId: string; storeName: string; lang: FormLang; o: OrderRow; number: string; link: string | null; company: string | null; priority: number };

const firstName = (o: OrderRow) => o.shippingAddress?.firstName?.trim() || o.customer?.firstName?.trim() || o.customer?.displayName?.split(" ")[0] || "";

/** What, if anything, to tell the customer about this parcel now. */
function decide(t: Tracking, c: Candidate, transit: ReturnType<typeof transitFor>, sentPickupAt: Date | null, now: number) {
  if (t.facts.state === "at_pickup_point") {
    const since = pickupSince(t) ?? now;
    const days = Math.max(0, Math.floor((now - since) / DAY));
    // Waiting 3+ days and the customer has heard nothing yet: go straight to the more urgent reminder.
    if (!sentPickupAt && days >= 3) return { kind: "pickup_reminder" as const, reason: `Чака в офис / автомат от ${days} дни (без предишно известие)`, days };
    if (!sentPickupAt) return { kind: "at_pickup" as const, reason: `Чака в офис / автомат ${days === 0 ? "от днес" : days === 1 ? "от вчера" : `от ${days} дни`}`, days };
    if (days >= 3 && now - sentPickupAt.getTime() >= 2 * DAY) return { kind: "pickup_reminder" as const, reason: `Още чака в офис / автомат: ${days} дни`, days };
    return null;
  }
  if (t.facts.state === "in_transit" && transit) {
    const eta = estimate(t, Date.parse(c.o.createdAt), transit, c.o.shippingAddress?.countryCodeV2 ?? null, now);
    if (eta && !eta.late && eta.loMs <= now + 2.5 * DAY) return { kind: "arriving" as const, reason: `Пристига ${eta.from === eta.to ? eta.from : `${eta.from} – ${eta.to}`}`, eta };
  }
  return null;
}

/** Reads the parcels on their way and prepares the notices due today. Returns how many were prepared. */
export async function scanDeliveries(): Promise<{ checked: number; created: number }> {
  if (await isTestMode()) return scanTest();
  const now = Date.now();
  const stats = await transitStats().catch(() => null);
  const shops = await db
    .select({ shop: shopifyShops, storeName: stores.name })
    .from(shopifyShops)
    .innerJoin(stores, eq(stores.id, shopifyShops.storeId));
  const day = (d: number) => new Date(now - d * DAY).toISOString().slice(0, 10);

  // Notices already made, so a parcel gets each kind once.
  const existing = await db
    .select({ number: deliveryNotices.trackingNumber, kind: deliveryNotices.kind, status: deliveryNotices.status, decidedAt: deliveryNotices.decidedAt })
    .from(deliveryNotices)
    .where(and(eq(deliveryNotices.test, false), gt(deliveryNotices.createdAt, new Date(now - 40 * DAY))));
  const has = (n: string, k: NoticeKind) => existing.find((e) => e.number === n && e.kind === k);

  let checked = 0;
  let created = 0;
  for (const { shop, storeName } of shops) {
    const lang = storeLang(storeName) ?? "en";
    const transit = transitFor(stats, shop.name);
    const typical = transit?.total?.med ?? 4;
    const candidates: Candidate[] = [];
    try {
      let cursor: string | null = null;
      for (let page = 0; page < ORDER_PAGES; page++) {
        const d: { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: OrderRow[] } } = await shopifyQuery(shop, ORDERS, {
          q: `fulfillment_status:shipped created_at:>=${day(21)}`,
          cursor,
        });
        for (const o of d.orders.nodes) {
          if (o.cancelledAt || !o.email) continue;
          const age = (now - Date.parse(o.createdAt)) / DAY;
          for (const f of o.fulfillments) {
            if (f.displayStatus === "DELIVERED" || f.displayStatus === "CANCELED") continue;
            for (const t of f.trackingInfo) {
              if (!t.number) continue;
              // Read only parcels that could be due: a missed delivery, or near this store's usual delivery time.
              const priority = f.displayStatus === "NOT_DELIVERED" ? 0 : age >= typical - 2.5 ? 1 + Math.abs(age - typical) : -1;
              if (priority < 0) continue;
              candidates.push({ shopName: shop.name, storeId: shop.storeId!, storeName, lang, o, number: t.number.trim(), link: t.url, company: t.company, priority });
            }
          }
        }
        if (!d.orders.pageInfo.hasNextPage) break;
        cursor = d.orders.pageInfo.endCursor;
      }
    } catch (e) {
      console.error(`[notices] ${shop.name}:`, e instanceof Error ? e.message : e);
      continue;
    }

    const pick = candidates.sort((a, b) => a.priority - b.priority).slice(0, PER_SHOP);
    for (let i = 0; i < pick.length; i += 3) {
      const batch = pick.slice(i, i + 3);
      const tracks = await readTracking(batch.map((c) => c.number));
      checked += batch.length;
      for (const c of batch) {
        const t = tracks.get(c.number);
        if (!t) continue;
        const pickupNotice = has(c.number, "at_pickup");
        const sentPickupAt = pickupNotice?.status === "sent" ? (pickupNotice.decidedAt ?? null) : pickupNotice ? new Date(now) : null;
        const d = decide(t, c, transit, sentPickupAt, now);
        if (!d || has(c.number, d.kind)) continue;
        if (d.kind === "arriving" && (pickupNotice || has(c.number, "arriving"))) continue;
        const outstanding = Number(c.o.totalOutstandingSet.shopMoney.amount);
        const cod = outstanding > 0 ? moneyText(c.lang, c.o.totalOutstandingSet.shopMoney.amount, c.o.totalOutstandingSet.shopMoney.currencyCode) : null;
        const courier = t.courier ?? c.company ?? "";
        const link = d.kind === "arriving" ? (c.link ?? t.pageUrl) : (t.carrierUrl ?? c.link ?? t.pageUrl);
        const text = noticeText(c.lang, d.kind, {
          name: firstName(c.o),
          order: c.o.name,
          store: c.storeName.replace(/\s*-\s*[^-]+$/, ""),
          courier,
          link,
          cod,
          days: "days" in d ? d.days : undefined,
          window: "eta" in d && d.eta ? windowText(c.lang, d.eta.loMs, d.eta.hiMs) : undefined,
        });
        const [row] = await db
          .insert(deliveryNotices)
          .values({
            kind: d.kind,
            storeId: c.storeId,
            shopName: c.shopName,
            orderId: c.o.id,
            orderName: c.o.name,
            trackingNumber: c.number,
            courier,
            customerName: c.o.customer?.displayName ?? firstName(c.o),
            customerEmail: c.o.email!,
            lang: c.lang,
            subject: text.subject,
            body: text.body,
            reason: d.reason,
            codAmount: cod,
          })
          .onConflictDoNothing()
          .returning({ id: deliveryNotices.id });
        if (row) created++;
      }
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  await dropStale(now);
  await db
    .insert(syncState)
    .values({ key: SCAN_KEY, value: { at: new Date(now).toISOString(), checked, created } })
    .onConflictDoUpdate({ target: syncState.key, set: { value: { at: new Date(now).toISOString(), checked, created }, updatedAt: new Date() } });
  return { checked, created };
}

/** Pending notices nobody approved in 2 days are out of date: drop them (the next scan makes fresh ones if still due). */
async function dropStale(now: number) {
  const old = await db
    .select({ id: deliveryNotices.id, createdAt: deliveryNotices.createdAt })
    .from(deliveryNotices)
    .where(and(eq(deliveryNotices.status, "pending"), eq(deliveryNotices.test, false)));
  const ids = old.filter((r) => now - r.createdAt.getTime() > 2 * DAY).map((r) => r.id);
  if (ids.length) await db.delete(deliveryNotices).where(inArray(deliveryNotices.id, ids));
}

let scanning: Promise<unknown> | null = null;

/** Starts the daily scan in the background when it hasn't run today (after 7:00). Never waits for it. */
export async function maybeScanDeliveries() {
  if (scanning) return;
  const [row] = await db.select({ value: syncState.value }).from(syncState).where(eq(syncState.key, SCAN_KEY));
  const last = row?.value?.at ? Date.parse(String(row.value.at)) : 0;
  const now = new Date();
  const today7 = new Date(now.toLocaleString("en-US", { timeZone: "Europe/Sofia" }));
  if (today7.getHours() < 7) return;
  const startOfDay = now.getTime() - (today7.getHours() * 3600 + today7.getMinutes() * 60) * 1000;
  if (last >= startOfDay) return;
  if (await isTestMode()) return;
  scanning = scanDeliveries()
    .catch((e) => console.error("[notices] scan failed:", e))
    .finally(() => (scanning = null));
}

export async function lastScan(test = false) {
  const [row] = await db.select({ value: syncState.value }).from(syncState).where(eq(syncState.key, test ? `${SCAN_KEY}_test` : SCAN_KEY));
  return (row?.value as { at: string; checked: number; created: number } | undefined) ?? null;
}

export const isScanning = () => !!scanning;

/** The last two weeks of notices; with `storeIds` (the chosen profile's stores) only theirs. */
export async function listNotices(test: boolean, storeIds?: Set<string> | null) {
  if (storeIds && !storeIds.size) return [];
  return db
    .select()
    .from(deliveryNotices)
    .where(
      and(
        eq(deliveryNotices.test, test),
        gt(deliveryNotices.createdAt, new Date(Date.now() - 14 * DAY)),
        storeIds ? inArray(deliveryNotices.storeId, [...storeIds]) : undefined,
      ),
    )
    .orderBy(desc(deliveryNotices.createdAt))
    .limit(500);
}
export type Notice = Awaited<ReturnType<typeof listNotices>>[number];

/** The Gorgias helpdesk domain, for links to the tickets the notices went out as. */
export async function gorgiasDomain() {
  const [a] = await db.select({ domain: gorgiasAccounts.domain }).from(gorgiasAccounts).limit(1);
  return a?.domain ?? null;
}

export async function skipNotices(ids: string[]) {
  await db
    .update(deliveryNotices)
    .set({ status: "skipped", decidedAt: new Date() })
    .where(and(inArray(deliveryNotices.id, ids), eq(deliveryNotices.status, "pending")));
}

export async function editNotice(id: string, subject: string, body: string) {
  await db.update(deliveryNotices).set({ subject, body }).where(and(eq(deliveryNotices.id, id), eq(deliveryNotices.status, "pending")));
}

/**
 * Sends approved notices, one by one: the parcel is checked again first (a parcel delivered or
 * collected since the scan gets no message). Test notices only land in the test conversation.
 */
export async function sendNotices(ids: string[]) {
  const rows = await db
    .select()
    .from(deliveryNotices)
    .where(and(inArray(deliveryNotices.id, ids), inArray(deliveryNotices.status, ["pending", "failed"])));
  const result = { sent: 0, skipped: 0, failed: 0, errors: [] as string[] };
  for (const n of rows) {
    try {
      if (n.test) {
        await sendTest(n);
      } else {
        const t = (await readTracking([n.trackingNumber])).get(n.trackingNumber);
        const still = t && (n.kind === "arriving" ? t.facts.state === "in_transit" || t.facts.state === "out_for_delivery" : t.facts.state === "at_pickup_point");
        if (!still) {
          await db
            .update(deliveryNotices)
            .set({ status: "skipped", error: "Пратката вече не е в това състояние (доставена, взета или върната).", decidedAt: new Date() })
            .where(eq(deliveryNotices.id, n.id));
          result.skipped++;
          continue;
        }
        const [ch] = await db
          .select({ accountId: channels.accountId, integrationId: channels.gorgiasIntegrationId, address: channels.address })
          .from(channels)
          .where(and(eq(channels.storeId, n.storeId!), eq(channels.type, "email"), isNotNull(channels.gorgiasIntegrationId), isNotNull(channels.accountId)))
          .limit(1);
        if (!ch) throw new Error("Магазинът няма имейл канал в Gorgias.");
        const { pushNewEmail } = await import("@/lib/gorgias/push");
        const ticketId = await pushNewEmail({
          accountId: ch.accountId!,
          integrationId: ch.integrationId!,
          fromAddress: ch.address,
          fromName: n.shopName.replace(/\s*-\s*[^-]+$/, ""),
          to: n.customerEmail,
          toName: n.customerName,
          subject: n.subject,
          body: n.body,
          note: `Известие за доставка (${n.reason}), поръчка ${n.orderName}, пратка ${n.trackingNumber}. Изпратено от приложението.`,
          tag: TAG,
        });
        await db.update(deliveryNotices).set({ gorgiasTicketId: ticketId }).where(eq(deliveryNotices.id, n.id));
      }
      await db.update(deliveryNotices).set({ status: "sent", error: null, decidedAt: new Date() }).where(eq(deliveryNotices.id, n.id));
      result.sent++;
    } catch (e) {
      await db
        .update(deliveryNotices)
        .set({ status: "failed", error: e instanceof Error ? e.message.slice(0, 500) : String(e), decidedAt: new Date() })
        .where(eq(deliveryNotices.id, n.id));
      result.failed++;
      result.errors.push(`${n.orderName}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 200));
    }
  }
  return result;
}

/* ───────────── Test mode ───────────── */

/**
 * Test mode: one sample notice per test customer, with the courier of their country, so every kind
 * and language can be tried. Each "check" starts over, so they can be sent again and again.
 */
async function scanTest() {
  await db.delete(deliveryNotices).where(eq(deliveryNotices.test, true));
  const rows = await db
    .select({ name: customers.name, email: customers.email, lang: messages.lang })
    .from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .innerJoin(messages, eq(messages.conversationId, conversations.id))
    .where(and(eq(conversations.channelId, TEST_CHANNEL_ID), eq(messages.kind, "inbound")));
  const byEmail = new Map(rows.filter((r) => r.email).map((r) => [r.email!, r]));
  const now = Date.now();
  const plan: { email: string; kind: NoticeKind; order: string; courier: string; link: string; days?: number; cod?: string; reason: string; window?: [number, number] }[] = [
    { email: "maria.ivanova@test.example", kind: "arriving", order: "#TST1006", courier: "Speedy", link: "https://www.speedy.bg/bg/track-shipment?shipmentNumber=63800000001", cod: "59,90 €", reason: "Пристига утре – вдругиден", window: [now + DAY, now + 2 * DAY] },
    { email: "jan.kowalski@test.example", kind: "at_pickup", order: "#TST1004", courier: "InPost", link: "https://inpost.pl/sledzenie-przesylek?number=523000000000000000000001", cod: "77,70 zł", reason: "Чака в автомат от вчера", days: 1 },
    { email: "petra.novakova@test.example", kind: "pickup_reminder", order: "#TST1001", courier: "SPS", link: "https://mysps.sk/sk/tracking/SK0TEST0000001", reason: "Още чака в офис: 4 дни", days: 4 },
    { email: "ivana.horvat@test.example", kind: "arriving", order: "#TST1002", courier: "DPD", link: "https://www.dpdgroup.com/hr/mydpd/my-parcels/search?parcelNumber=17500000000001", reason: "Пристига вдругиден", window: [now + 2 * DAY, now + 2 * DAY] },
    { email: "kovacs.anna@test.example", kind: "at_pickup", order: "#TST1003", courier: "Express One", link: "https://tracking.expressone.hu/?plc_number=643500000000000000000001", cod: "24 990 Ft", reason: "Чака в автомат от днес", days: 0 },
    { email: "giorgos.papadopoulos@test.example", kind: "arriving", order: "#TST1005", courier: "ACS", link: "https://www.acscourier.net/el/track-and-trace?generalCode=9800000001", cod: "49,90 €", reason: "Пристига до 2 дни", window: [now + DAY, now + 2 * DAY] },
  ];
  let created = 0;
  for (const p of plan) {
    const r = byEmail.get(p.email);
    if (!r?.email) continue;
    const lang = asFormLang(r.lang) ?? "bg";
    const text = noticeText(lang, p.kind, {
      name: r.name.split(" ")[0],
      order: p.order,
      store: "Тест магазин",
      courier: p.courier,
      link: p.link,
      cod: p.cod ?? null,
      days: p.days,
      window: p.window ? windowText(lang, p.window[0], p.window[1]) : undefined,
    });
    const [row] = await db
      .insert(deliveryNotices)
      .values({
        kind: p.kind,
        test: true,
        storeId: TEST_STORE_ID,
        shopName: "Тест магазин",
        orderId: `test-${p.order}`,
        orderName: p.order,
        trackingNumber: `TEST-${p.order}`,
        courier: p.courier,
        customerName: r.name,
        customerEmail: r.email,
        lang,
        subject: text.subject,
        body: text.body,
        reason: p.reason,
        codAmount: p.cod ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: deliveryNotices.id });
    if (row) created++;
  }
  await db
    .insert(syncState)
    .values({ key: `${SCAN_KEY}_test`, value: { at: new Date(now).toISOString(), checked: plan.length, created } })
    .onConflictDoUpdate({ target: syncState.key, set: { value: { at: new Date(now).toISOString(), checked: plan.length, created }, updatedAt: new Date() } });
  return { checked: plan.length, created };
}

/** Test notices go only into the test customer's conversation in the app. */
async function sendTest(n: typeof deliveryNotices.$inferSelect) {
  const [c] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .innerJoin(customers, eq(customers.id, conversations.customerId))
    .where(and(eq(conversations.channelId, TEST_CHANNEL_ID), eq(customers.email, n.customerEmail)))
    .limit(1);
  if (!c) throw new Error("Тест разговорът не е намерен.");
  await db.insert(messages).values({ conversationId: c.id, kind: "outbound", authorType: "agent", body: `${n.subject}\n\n${n.body}`, lang: n.lang, senderName: n.shopName });
}
