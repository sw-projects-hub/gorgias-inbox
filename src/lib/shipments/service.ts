import "server-only";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { db } from "@/db";
import {
  shipments,
  shopifyShops,
  stores,
  syncState,
  trackingCache,
  type ShipmentOutcome,
} from "@/db/schema";
import { getAi, logUsage } from "@/lib/ai/client";
import { shopifyQuery } from "@/lib/shopify/client";
import {
  insight,
  readTracking,
  trackingText,
  type Tracking,
} from "@/lib/tracking";

/**
 * Delivery statistics: every parcel shipped in the last 6 months, read from Shopify and its tracking,
 * sorted into taken / not taken / on the way / probably lost. Parcels that reached their end are kept
 * and never read again, so after the first scan only the ones still on the way are looked at.
 */

const DAY = 86_400_000;
export const SHIPMENT_DAYS = 184; // about 6 months, see STATS_MONTHS
const SCAN_KEY = "shipment_scan";
/** No movement for this long, and not delivered or waiting at an office: probably lost. */
const LOST_DAYS = 15;
/** Ordered this long ago and still no tracking at all: probably lost too. */
const NO_TRACK_DAYS = 14;
const AI_BATCH = 15;

type OrderRow = {
  id: string;
  name: string;
  createdAt: string;
  processedAt: string | null;
  cancelledAt: string | null;
  shippingAddress: { countryCodeV2: string | null } | null;
  paymentGatewayNames: string[];
  totalPriceSet: { shopMoney: { amount: string; currencyCode: string } };
  fulfillments: {
    displayStatus: string | null;
    deliveredAt: string | null;
    trackingInfo: { number: string | null; company: string | null }[];
  }[];
};

const ORDERS = `query($q: String!, $cursor: String) {
  orders(first: 100, after: $cursor, sortKey: PROCESSED_AT, reverse: true, query: $q) {
    pageInfo { hasNextPage endCursor }
    nodes { id name createdAt processedAt cancelledAt shippingAddress { countryCodeV2 } paymentGatewayNames
      totalPriceSet { shopMoney { amount currencyCode } }
      fulfillments(first: 3) { displayStatus deliveredAt trackingInfo(first: 2) { number company } } }
  }
}`;

export type ScanState = {
  running: boolean;
  phase: "orders" | "details" | "tracking" | "ai" | "done" | "error";
  done: number;
  total: number;
  startedAt: string;
  finishedAt?: string;
  error?: string;
};

/** One name per courier: Shopify and the tracking page spell them differently ("ACS Courier", "ExpressOne", "PPL Czechia"). */
const COURIERS: [RegExp, string][] = [
  [/^acs/, "ACS"],
  [/^expressone/, "Express One"],
  [/^inpost/, "InPost"],
  [/^ppl/, "PPL"],
  [/^sps/, "SPS"],
  [/^speedy/, "Speedy"],
  [/^dpd/, "DPD"],
  [/^gls/, "GLS"],
  [/^venipak/, "Venipak"],
  [/^posteitaliane|^poste/, "Poste Italiane"],
];
export function courierName(raw: string | null | undefined): string | null {
  const key = (raw ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!key) return null;
  return (
    COURIERS.find(([re]) => re.test(key))?.[1] ??
    (key === "other" ? null : (raw ?? "").trim())
  );
}

let running: Promise<unknown> | null = null;

export async function scanState(): Promise<ScanState | null> {
  const [row] = await db
    .select({ value: syncState.value })
    .from(syncState)
    .where(eq(syncState.key, SCAN_KEY));
  const s = (row?.value as unknown as ScanState | undefined) ?? null;
  // A scan that was cut off (the server restarted) isn't running any more.
  if (s?.running && !running)
    return {
      ...s,
      running: false,
      phase: "error",
      error: "Проверката беше прекъсната. Пусни я отново.",
    };
  return s;
}

async function saveState(s: ScanState) {
  const value = s as unknown as Record<string, unknown>;
  await db
    .insert(syncState)
    .values({ key: SCAN_KEY, value })
    .onConflictDoUpdate({
      target: syncState.key,
      set: { value, updatedAt: new Date() },
    });
}

/** Starts the scan in the background; does nothing when one is already running. */
export function startShipmentScan() {
  if (running) return false;
  running = scan()
    .catch(async (e) => {
      console.error("[shipments]", e);
      const prev = await scanState();
      await saveState({
        ...(prev ?? { done: 0, total: 0, startedAt: new Date().toISOString() }),
        running: false,
        phase: "error",
        error: e instanceof Error ? e.message : String(e),
      });
    })
    .finally(() => (running = null));
  return true;
}

/** Where a parcel ended up, from its tracking (rules). "unclear" goes to Claude. */
function judge(
  t: Tracking | undefined,
  orderedAt: number,
  now: number,
): { outcome: ShipmentOutcome; state: string; final: boolean } | "unclear" {
  if (!t) {
    const age = (now - orderedAt) / DAY;
    return {
      outcome: age >= NO_TRACK_DAYS ? "lost" : "travelling",
      state: "no_tracking",
      final: false,
    };
  }
  const f = t.facts;
  const still = f.daysSinceMove ?? 0;
  switch (f.state) {
    case "delivered":
      return { outcome: "taken", state: f.state, final: true };
    case "returning":
      return { outcome: "not_taken", state: f.state, final: true };
    case "at_pickup_point":
    case "out_for_delivery":
      return {
        outcome: still >= LOST_DAYS + 10 ? "lost" : "travelling",
        state: f.state,
        final: false,
      };
    case "problem":
      return "unclear";
    default:
      return {
        outcome: still >= LOST_DAYS ? "lost" : "travelling",
        state: f.state,
        final: false,
      };
  }
}

const Verdict = z.object({
  results: z.array(
    z.object({
      index: z.number().int(),
      outcome: z.enum(["taken", "not_taken", "travelling", "lost"]),
      note: z
        .string()
        .describe("Short reason in Bulgarian, under 80 characters"),
    }),
  ),
});

const SYSTEM = `You read parcel tracking histories for an online shop and say where each parcel ended up.
- taken: the customer received it (delivered, collected from an office or locker).
- not_taken: it is coming or came back to us: refused, not collected in time, returned to sender.
- travelling: still on its way or waiting for the customer, with recent movement.
- lost: no useful movement for about two weeks or more and nothing says it was delivered or returned, or the courier reports it lost or damaged.
Failed delivery attempts alone are not "not_taken" unless the parcel was sent back. Answer for every index.`;

async function scan() {
  const startedAt = new Date().toISOString();
  const now = Date.now();
  const since = new Date(now - SHIPMENT_DAYS * DAY);
  await saveState({
    running: true,
    phase: "orders",
    done: 0,
    total: 0,
    startedAt,
  });

  // 1. Every shipped parcel of the last 6 months, from each store's Shopify.
  const shops = await db
    .select({ shop: shopifyShops, storeName: stores.name })
    .from(shopifyShops)
    .innerJoin(stores, eq(stores.id, shopifyShops.storeId));
  type Parcel = {
    number: string;
    storeId: string | null;
    shopName: string;
    orderId: string;
    orderName: string;
    orderedAt: Date;
    country: string | null;
    courier: string | null;
    shopifyDelivered: boolean;
    shopifyDeliveredAt: Date | null;
    amount: string;
    currency: string;
    cod: boolean;
  };
  const parcels = new Map<string, Parcel>();
  let shopsDone = 0;
  for (const { shop } of shops) {
    try {
      let cursor: string | null = null;
      for (let page = 0; page < 100; page++) {
        const d: {
          orders: {
            pageInfo: { hasNextPage: boolean; endCursor: string | null };
            nodes: OrderRow[];
          };
        } = await shopifyQuery(shop, ORDERS, {
          // By when the order was really placed: orders copied in from another store (Duplify) are
          // created on the day of the copy but keep their own date in processedAt.
          q: `fulfillment_status:shipped processed_at:>=${since.toISOString().slice(0, 10)}`,
          cursor,
        });
        for (const o of d.orders.nodes) {
          if (o.cancelledAt) continue;
          for (const f of o.fulfillments) {
            if (f.displayStatus === "CANCELED") continue;
            for (const t of f.trackingInfo) {
              const number = t.number?.trim();
              if (!number) continue;
              parcels.set(number, {
                number,
                storeId: shop.storeId,
                shopName: shop.name,
                orderId: o.id,
                orderName: o.name,
                orderedAt: new Date(o.processedAt ?? o.createdAt),
                country: o.shippingAddress?.countryCodeV2 ?? null,
                courier: t.company,
                shopifyDelivered: f.displayStatus === "DELIVERED",
                shopifyDeliveredAt: f.deliveredAt
                  ? new Date(f.deliveredAt)
                  : null,
                amount: o.totalPriceSet.shopMoney.amount,
                currency: o.totalPriceSet.shopMoney.currencyCode,
                cod: o.paymentGatewayNames.some((g) =>
                  /cod|cash|dobírk|dobierk|utánvét|pobran|αντικαταβολ|наложен|contrassegno|išperkam/i.test(
                    g,
                  ),
                ),
              });
            }
          }
        }
        if (!d.orders.pageInfo.hasNextPage) break;
        cursor = d.orders.pageInfo.endCursor;
      }
    } catch (e) {
      console.error(
        `[shipments] ${shop.name}:`,
        e instanceof Error ? e.message : e,
      );
    }
    shopsDone++;
    await saveState({
      running: true,
      phase: "orders",
      done: shopsDone,
      total: shops.length,
      startedAt,
    });
  }

  // 2. Their tracking: only the ones that haven't reached their end yet.
  const known = new Map(
    (
      await db
        .select({ n: shipments.trackingNumber, final: shipments.final })
        .from(shipments)
        .where(gte(shipments.orderedAt, since))
    ).map((r) => [r.n, r.final]),
  );
  const base = (p: Parcel) => ({
    storeId: p.storeId,
    shopName: p.shopName,
    orderId: p.orderId,
    orderName: p.orderName,
    orderedAt: p.orderedAt,
    country: p.country,
    amount: p.amount,
    currency: p.currency,
    cod: p.cod,
  });
  const upsert = async (rows: (typeof shipments.$inferInsert)[]) => {
    if (!rows.length) return;
    await db
      .insert(shipments)
      .values(rows)
      .onConflictDoUpdate({
        target: shipments.trackingNumber,
        set: {
          storeId: sql`excluded.store_id`,
          orderedAt: sql`excluded.ordered_at`,
          courier: sql`excluded.courier`,
          outcome: sql`excluded.outcome`,
          state: sql`excluded.state`,
          decidedBy: sql`excluded.decided_by`,
          note: sql`excluded.note`,
          lastEventAt: sql`excluded.last_event_at`,
          final: sql`excluded.final`,
          checkedAt: sql`excluded.checked_at`,
          amount: sql`excluded.amount`,
          currency: sql`excluded.currency`,
          cod: sql`excluded.cod`,
          reason: sql`excluded.reason`,
          deliveredAt: sql`excluded.delivered_at`,
          pickupDays: sql`excluded.pickup_days`,
        },
      });
  };

  // Parcels already settled aren't read again, but their order details (total, cash on delivery,
  // Shopify's delivery date) are kept up to date, and what their saved tracking tells is filled in.
  await saveState({
    running: true,
    phase: "details",
    done: 0,
    total: known.size,
    startedAt,
  });
  const settled = [...parcels.values()].filter((p) => known.get(p.number));
  for (let i = 0; i < settled.length; i += 200) {
    const part = settled.slice(i, i + 200);
    await db.execute(sql`
      update shipments s set amount = v.amount::numeric, currency = v.currency, cod = v.cod::boolean,
        ordered_at = v.ordered_at::timestamptz,
        delivered_at = coalesce(s.delivered_at, v.delivered_at::timestamptz)
      from (values ${sql.join(
        part.map(
          (p) =>
            sql`(${p.number}, ${p.amount}, ${p.currency}, ${String(p.cod)}, ${p.shopifyDeliveredAt?.toISOString() ?? null}, ${p.orderedAt.toISOString()})`,
        ),
        sql`, `,
      )}) as v(number, amount, currency, cod, delivered_at, ordered_at)
      where s.tracking_number = v.number`);
  }
  const missing = await db
    .select({ number: shipments.trackingNumber, data: trackingCache.data })
    .from(shipments)
    .innerJoin(
      trackingCache,
      eq(trackingCache.number, shipments.trackingNumber),
    )
    .where(
      and(
        eq(shipments.final, true),
        sql`((${shipments.outcome} = 'not_taken' and ${shipments.reason} is null) or (${shipments.outcome} = 'taken' and ${shipments.deliveredAt} is null))`,
      ),
    );
  for (const m of missing) {
    if (!m.data) continue;
    const ins = insight(m.data);
    await db
      .update(shipments)
      .set({
        reason: ins.reason,
        deliveredAt: ins.deliveredAt,
        pickupDays: ins.pickupDays,
      })
      .where(eq(shipments.trackingNumber, m.number));
  }

  // Shopify already knows these were delivered (the courier told it): no need to open the page.
  const fromShopify = [...parcels.values()].filter(
    (p) => p.shopifyDelivered && !known.get(p.number),
  );
  for (let i = 0; i < fromShopify.length; i += 200)
    await upsert(
      fromShopify.slice(i, i + 200).map((p) => ({
        ...base(p),
        trackingNumber: p.number,
        courier: courierName(p.courier),
        outcome: "taken" as const,
        state: "shopify_delivered",
        decidedBy: "shopify",
        deliveredAt: p.shopifyDeliveredAt,
        final: true,
        checkedAt: new Date(),
      })),
    );

  const toRead = [...parcels.values()].filter(
    (p) => !p.shopifyDelivered && !known.get(p.number),
  );
  const unclear: { p: Parcel; t: Tracking }[] = [];
  await saveState({
    running: true,
    phase: "tracking",
    done: 0,
    total: toRead.length,
    startedAt,
  });
  for (let i = 0; i < toRead.length; i += 3) {
    const batch = toRead.slice(i, i + 3);
    const tracks = await readTracking(batch.map((p) => p.number));
    const rows: (typeof shipments.$inferInsert)[] = [];
    for (const p of batch) {
      const t = tracks.get(p.number);
      const v = judge(t, p.orderedAt.getTime(), now);
      if (v === "unclear") {
        unclear.push({ p, t: t! });
        continue;
      }
      rows.push({
        ...base(p),
        trackingNumber: p.number,
        courier: courierName(t?.courier ?? p.courier),
        outcome: v.outcome,
        state: v.state,
        decidedBy: "rules",
        note: null,
        lastEventAt: t?.facts.lastAt ?? null,
        ...(t ? insight(t) : {}),
        final: v.final,
        checkedAt: new Date(),
      });
    }
    await upsert(rows);
    if (i % 30 === 0 || i + 3 >= toRead.length)
      await saveState({
        running: true,
        phase: "tracking",
        done: Math.min(i + 3, toRead.length),
        total: toRead.length,
        startedAt,
      });
    await new Promise((r) => setTimeout(r, 400));
  }

  // 3. Histories the rules can't settle (failed attempts, damage, odd statuses): Claude reads them.
  const ai = unclear.length ? await getAi() : null;
  await saveState({
    running: true,
    phase: "ai",
    done: 0,
    total: unclear.length,
    startedAt,
  });
  for (let i = 0; i < unclear.length; i += AI_BATCH) {
    const batch = unclear.slice(i, i + AI_BATCH);
    const answers = new Map<
      number,
      { outcome: ShipmentOutcome; note: string }
    >();
    if (ai) {
      try {
        const res = await ai.fastClient.messages.parse({
          model: ai.fastModel,
          max_tokens: 4000,
          output_config: { effort: "low", format: zodOutputFormat(Verdict) },
          system: SYSTEM,
          messages: [
            {
              role: "user",
              content: `Today is ${new Date(now).toISOString().slice(0, 10)}.\n\n${batch
                .map(
                  ({ p, t }, k) =>
                    `<parcel index="${k}" ordered="${p.orderedAt.toISOString().slice(0, 10)}" country="${p.country ?? "?"}">\n${trackingText(t)}\n</parcel>`,
                )
                .join("\n\n")}`,
            },
          ],
        });
        logUsage("shipments", res);
        for (const r of res.parsed_output?.results ?? [])
          answers.set(r.index, {
            outcome: r.outcome,
            note: r.note.slice(0, 120),
          });
      } catch (e) {
        console.error("[shipments] ai:", e instanceof Error ? e.message : e);
      }
    }
    await upsert(
      batch.map(({ p, t }, k) => {
        const a = answers.get(k);
        // Without an answer: a delivery problem with no movement for a long time counts as lost, else still on its way.
        const outcome: ShipmentOutcome =
          a?.outcome ??
          ((t.facts.daysSinceMove ?? 0) >= LOST_DAYS ? "lost" : "travelling");
        return {
          ...base(p),
          trackingNumber: p.number,
          courier: courierName(t.courier ?? p.courier),
          outcome,
          state: t.facts.state,
          decidedBy: a ? "ai" : "rules",
          note: a?.note ?? null,
          lastEventAt: t.facts.lastAt,
          ...insight(t),
          // Taken or refused / sent back: the parcel won't change any more, so it isn't read again.
          final: outcome === "taken" || outcome === "not_taken",
          checkedAt: new Date(),
        };
      }),
    );
    await saveState({
      running: true,
      phase: "ai",
      done: Math.min(i + AI_BATCH, unclear.length),
      total: unclear.length,
      startedAt,
    });
  }

  await saveState({
    running: false,
    phase: "done",
    done: parcels.size,
    total: parcels.size,
    startedAt,
    finishedAt: new Date().toISOString(),
  });
}

export type ShipmentStats = Awaited<ReturnType<typeof shipmentStats>>;

/** What the statistics page narrows to besides the period: one store, courier or country. */
export type StatsFilter = { store?: string; courier?: string; country?: string };

/** The rows of the period, the chosen profile's stores and the filters. Null when nothing can match. */
function statsWhere(
  storeIds: Set<string> | null,
  range: { from: string; to: string },
  f: StatsFilter,
) {
  if (storeIds && !storeIds.size) return null;
  if (f.store && storeIds && f.store !== "-" && !storeIds.has(f.store)) return null;
  return and(
    sql`${shipments.orderedAt} >= (${range.from}::date::timestamp at time zone 'Europe/Sofia')`,
    sql`${shipments.orderedAt} < ((${range.to}::date + 1)::timestamp at time zone 'Europe/Sofia')`,
    storeIds ? inArray(shipments.storeId, [...storeIds]) : undefined,
    f.store
      ? f.store === "-"
        ? sql`${shipments.storeId} is null`
        : eq(shipments.storeId, f.store)
      : undefined,
    f.courier
      ? f.courier === "?"
        ? sql`coalesce(trim(${shipments.courier}), '') = ''`
        : sql`lower(trim(${shipments.courier})) = ${f.courier}`
      : undefined,
    f.country
      ? f.country === "?"
        ? sql`${shipments.country} is null`
        : eq(shipments.country, f.country)
      : undefined,
  );
}

/** Only the four totals and the rate: for comparing with the period before. */
export async function shipmentTotals(
  storeIds: Set<string> | null,
  range: { from: string; to: string },
  f: StatsFilter = {},
) {
  const counts = emptyCounts();
  const where = statsWhere(storeIds, range, f);
  if (where) {
    const rows = await db
      .select({ outcome: shipments.outcome, n: sql<number>`count(*)::int` })
      .from(shipments)
      .where(where)
      .groupBy(shipments.outcome);
    for (const r of rows) counts[r.outcome] += r.n;
  }
  return {
    total: counts.taken + counts.not_taken + counts.travelling + counts.lost,
    counts,
    ...rates(counts),
  };
}

/** The numbers for the statistics page: orders placed from `range.from` to `range.to` (Sofia days, both included), only the given stores (the chosen profile) and filters. */
export async function shipmentStats(
  storeIds: Set<string> | null,
  range: { from: string; to: string },
  f: StatsFilter = {},
) {
  const where = statsWhere(storeIds, range, f);
  if (!where)
    return {
      total: 0,
      counts: emptyCounts(),
      ended: 0,
      rate: null as number | null,
      stores: [],
      months: [],
      couriers: [],
      countries: [],
      days: [] as { day: string; counts: Counts }[],
      lost: [],
      notTaken: [],
      ...emptyExtras(),
    };
  const monthOf = sql<string>`to_char(${shipments.orderedAt} at time zone 'Europe/Sofia', 'YYYY-MM')`;
  const rows = await db
    .select({
      storeId: shipments.storeId,
      store: stores.name,
      color: stores.color,
      month: monthOf,
      courier: shipments.courier,
      country: shipments.country,
      outcome: shipments.outcome,
      n: sql<number>`count(*)::int`,
    })
    .from(shipments)
    .leftJoin(stores, eq(stores.id, shipments.storeId))
    .where(where)
    .groupBy(
      shipments.storeId,
      stores.name,
      stores.color,
      monthOf,
      shipments.courier,
      shipments.country,
      shipments.outcome,
    );

  const group = (
    key: (r: (typeof rows)[number]) => string,
    label: (r: (typeof rows)[number]) => {
      name: string;
      color?: string | null;
    },
  ) => {
    const m = new Map<
      string,
      { key: string; name: string; color?: string | null; counts: Counts }
    >();
    for (const r of rows) {
      const k = key(r);
      const g = m.get(k) ?? { key: k, ...label(r), counts: emptyCounts() };
      g.counts[r.outcome] += r.n;
      m.set(k, g);
    }
    return [...m.values()].map((g) => ({ ...g, ...rates(g.counts) }));
  };
  const counts = emptyCounts();
  for (const r of rows) counts[r.outcome] += r.n;

  const list = (outcome: ShipmentOutcome) =>
    db
      .select({
        number: shipments.trackingNumber,
        order: shipments.orderName,
        store: stores.name,
        orderedAt: shipments.orderedAt,
        courier: shipments.courier,
        state: shipments.state,
        note: shipments.note,
        lastEventAt: shipments.lastEventAt,
      })
      .from(shipments)
      .leftJoin(stores, eq(stores.id, shipments.storeId))
      .where(and(where, eq(shipments.outcome, outcome)))
      .orderBy(shipments.orderedAt)
      .limit(100);
  const dayOf = sql<string>`to_char(${shipments.orderedAt} at time zone 'Europe/Sofia', 'YYYY-MM-DD')`;
  const [lost, notTaken, dayRows, ended] = await Promise.all([
    list("lost"),
    list("not_taken"),
    db
      .select({ day: dayOf, outcome: shipments.outcome, n: sql<number>`count(*)::int` })
      .from(shipments)
      .where(where)
      .groupBy(dayOf, shipments.outcome),
    db
      .select({
        outcome: shipments.outcome,
        storeId: shipments.storeId,
        store: stores.name,
        color: stores.color,
        month: monthOf,
        courier: shipments.courier,
        country: shipments.country,
        amount: shipments.amount,
        currency: shipments.currency,
        cod: shipments.cod,
        reason: shipments.reason,
        orderedAt: shipments.orderedAt,
        deliveredAt: shipments.deliveredAt,
        pickupDays: shipments.pickupDays,
      })
      .from(shipments)
      .leftJoin(stores, eq(stores.id, shipments.storeId))
      .where(and(where, inArray(shipments.outcome, ["taken", "not_taken"]))),
  ]);

  return {
    total: counts.taken + counts.not_taken + counts.travelling + counts.lost,
    counts,
    ...rates(counts),
    stores: group(
      (r) => r.storeId ?? "-",
      (r) => ({ name: r.store ?? "Без магазин", color: r.color }),
    ).sort((a, b) => b.ended - a.ended),
    months: group(
      (r) => r.month,
      (r) => ({ name: r.month }),
    ).sort((a, b) => a.key.localeCompare(b.key)),
    couriers: group(
      (r) => (r.courier ?? "").trim().toLowerCase() || "?",
      (r) => ({ name: (r.courier ?? "").trim() || "Неизвестен" }),
    )
      .sort((a, b) => b.ended - a.ended)
      .slice(0, 12),
    countries: group(
      (r) => r.country ?? "?",
      (r) => ({ name: r.country ?? "?" }),
    ).sort((a, b) => b.ended - a.ended),
    days: (() => {
      const m = new Map<string, Counts>();
      for (const r of dayRows) {
        const c = m.get(r.day) ?? emptyCounts();
        c[r.outcome] += r.n;
        m.set(r.day, c);
      }
      return [...m.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([day, counts]) => ({ day, counts }));
    })(),
    lost,
    notTaken,
    ...extras(ended),
  };
}

/** Rough rates to show every store's money in one sum (€). Only for the overview: each currency is shown as is too. */
const TO_EUR: Record<string, number> = {
  EUR: 1,
  PLN: 0.235,
  CZK: 0.04,
  HUF: 0.0025,
  BGN: 0.511,
  RON: 0.2,
  USD: 0.92,
};
const eur = (amount: number, currency: string | null) =>
  amount * (TO_EUR[currency ?? "EUR"] ?? 1);

type EndedRow = {
  outcome: ShipmentOutcome;
  storeId: string | null;
  store: string | null;
  color: string | null;
  month: string;
  courier: string | null;
  country: string | null;
  amount: string | null;
  currency: string | null;
  cod: boolean | null;
  reason: string | null;
  orderedAt: Date;
  deliveredAt: Date | null;
  pickupDays: number | null;
};

const REASONS = [
  "refused",
  "not_collected",
  "absent",
  "address",
  "other",
] as const;
export type Reason = (typeof REASONS)[number];

function quantiles(xs: number[]) {
  if (!xs.length) return null;
  const v = [...xs].sort((a, b) => a - b);
  const q = (p: number) =>
    v[Math.min(v.length - 1, Math.floor(p * (v.length - 1) + 0.5))];
  return {
    n: v.length,
    avg: v.reduce((a, b) => a + b, 0) / v.length,
    med: q(0.5),
    p80: q(0.8),
  };
}

function emptyExtras() {
  return {
    money: {
      eur: 0,
      codEur: 0,
      cod: 0,
      prepaid: 0,
      byCurrency: [] as { currency: string; amount: number; n: number }[],
      byStore: [] as {
        key: string;
        name: string;
        color: string | null;
        eur: number;
        n: number;
      }[],
      byMonth: [] as { key: string; eur: number; n: number }[],
      takenEur: 0,
    },
    reasons: {
      total: 0,
      rows: [] as { reason: Reason; n: number }[],
      byCourier: [] as {
        name: string;
        total: number;
        counts: Record<Reason, number>;
      }[],
    },
    times: {
      delivery: null as ReturnType<typeof quantiles>,
      buckets: [] as { label: string; n: number }[],
      byCourier: [] as {
        name: string;
        q: NonNullable<ReturnType<typeof quantiles>>;
      }[],
      byCountry: [] as {
        name: string;
        q: NonNullable<ReturnType<typeof quantiles>>;
      }[],
      pickup: null as ReturnType<typeof quantiles>,
      pickupBuckets: [] as { label: string; taken: number; notTaken: number }[],
      notCollectedWait: null as ReturnType<typeof quantiles>,
    },
  };
}

/** Money left on the table, why parcels came back, and how long the taken ones took. */
function extras(rows: EndedRow[]) {
  const out = emptyExtras();
  const back = rows.filter((r) => r.outcome === "not_taken");
  const taken = rows.filter((r) => r.outcome === "taken");

  // Money: the orders that came back were never paid (cash on delivery) or have to be refunded.
  const cur = new Map<string, { amount: number; n: number }>();
  const st = new Map<
    string,
    { key: string; name: string; color: string | null; eur: number; n: number }
  >();
  const mo = new Map<string, { key: string; eur: number; n: number }>();
  for (const r of back) {
    const a = Number(r.amount ?? 0);
    const e = eur(a, r.currency);
    out.money.eur += e;
    if (r.cod) {
      out.money.cod++;
      out.money.codEur += e;
    } else if (r.cod === false) out.money.prepaid++;
    const c = cur.get(r.currency ?? "?") ?? { amount: 0, n: 0 };
    cur.set(r.currency ?? "?", { amount: c.amount + a, n: c.n + 1 });
    const k = r.storeId ?? "-";
    const s = st.get(k) ?? {
      key: k,
      name: r.store ?? "Без магазин",
      color: r.color,
      eur: 0,
      n: 0,
    };
    st.set(k, { ...s, eur: s.eur + e, n: s.n + 1 });
    const m = mo.get(r.month) ?? { key: r.month, eur: 0, n: 0 };
    mo.set(r.month, { ...m, eur: m.eur + e, n: m.n + 1 });
  }
  out.money.takenEur = taken.reduce(
    (n, r) => n + eur(Number(r.amount ?? 0), r.currency),
    0,
  );
  out.money.byCurrency = [...cur.entries()]
    .map(([currency, v]) => ({ currency, ...v }))
    .sort((a, b) => b.n - a.n);
  out.money.byStore = [...st.values()].sort((a, b) => b.eur - a.eur);
  out.money.byMonth = [...mo.values()].sort((a, b) =>
    a.key.localeCompare(b.key),
  );

  // Why they came back.
  const reasonOf = (r: EndedRow): Reason =>
    (REASONS as readonly string[]).includes(r.reason ?? "")
      ? (r.reason as Reason)
      : "other";
  out.reasons.total = back.length;
  out.reasons.rows = REASONS.map((reason) => ({
    reason,
    n: back.filter((r) => reasonOf(r) === reason).length,
  })).filter((r) => r.n);
  const rc = new Map<
    string,
    { name: string; total: number; counts: Record<Reason, number> }
  >();
  for (const r of back) {
    const name = r.courier ?? "Неизвестен";
    const g = rc.get(name) ?? {
      name,
      total: 0,
      counts: { refused: 0, not_collected: 0, absent: 0, address: 0, other: 0 },
    };
    g.total++;
    g.counts[reasonOf(r)]++;
    rc.set(name, g);
  }
  out.reasons.byCourier = [...rc.values()].sort((a, b) => b.total - a.total);

  // How long the taken ones took, from the order to the customer's hands.
  const days = (r: EndedRow) =>
    (r.deliveredAt!.getTime() - r.orderedAt.getTime()) / DAY;
  const timed = taken.filter(
    (r) => r.deliveredAt && days(r) >= 0 && days(r) < 60,
  );
  out.times.delivery = quantiles(timed.map(days));
  const B: [string, number, number][] = [
    ["до 2 дни", 0, 2.999],
    ["3 дни", 3, 3.999],
    ["4 дни", 4, 4.999],
    ["5 дни", 5, 5.999],
    ["6–7 дни", 6, 7.999],
    ["8–10 дни", 8, 10.999],
    ["11+ дни", 11, Infinity],
  ];
  out.times.buckets = B.map(([label, lo, hi]) => ({
    label,
    n: timed.filter(
      (r) => Math.floor(days(r)) >= lo && Math.floor(days(r)) <= hi,
    ).length,
  }));
  const by = (key: (r: EndedRow) => string | null) => {
    const m = new Map<string, number[]>();
    for (const r of timed) {
      const k = key(r) ?? "Неизвестен";
      m.set(k, [...(m.get(k) ?? []), days(r)]);
    }
    return [...m.entries()]
      .filter(([, xs]) => xs.length >= 5)
      .map(([name, xs]) => ({ name, q: quantiles(xs)! }))
      .sort((a, b) => a.q.med - b.q.med);
  };
  out.times.byCourier = by((r) => r.courier);
  out.times.byCountry = by((r) => r.country);

  // Office / locker: how long the taken ones waited, and how long the uncollected ones sat there.
  const waited = taken.filter((r) => r.pickupDays !== null);
  out.times.pickup = quantiles(waited.map((r) => r.pickupDays!));
  const notCollected = back.filter(
    (r) => r.reason === "not_collected" && r.pickupDays !== null,
  );
  out.times.notCollectedWait = quantiles(
    notCollected.map((r) => r.pickupDays!),
  );
  const PB: [string, number, number][] = [
    ["същия ден", 0, 0],
    ["1 ден", 1, 1],
    ["2 дни", 2, 2],
    ["3 дни", 3, 3],
    ["4–5 дни", 4, 5],
    ["6+ дни", 6, Infinity],
  ];
  out.times.pickupBuckets = PB.map(([label, lo, hi]) => ({
    label,
    taken: waited.filter((r) => r.pickupDays! >= lo && r.pickupDays! <= hi)
      .length,
    notTaken: notCollected.filter(
      (r) => r.pickupDays! >= lo && r.pickupDays! <= hi,
    ).length,
  }));
  return out;
}

type Counts = Record<ShipmentOutcome, number>;
const emptyCounts = (): Counts => ({
  taken: 0,
  not_taken: 0,
  travelling: 0,
  lost: 0,
});
/** Success rate counts only parcels that reached an end: taken / (taken + not taken + lost). */
function rates(c: Counts) {
  const ended = c.taken + c.not_taken + c.lost;
  return { ended, rate: ended ? c.taken / ended : null };
}
