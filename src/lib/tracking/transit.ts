import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { shopifyShops, syncState, type TrackingEvent } from "@/db/schema";
import { shopifyQuery } from "@/lib/shopify/client";
import { readTracking, type Tracking } from "./index";

/**
 * How long delivery really takes for each store, measured from its own recent shipments' tracking:
 * order → leaves our warehouse (Zagreb) → arrives in the customer's country → first delivery chance
 * (courier at the door, or the parcel waiting at an office / locker). Days are calendar days.
 * Recomputed in the background every two weeks; the numbers feed the drafts' delivery estimates.
 */

const KEY = "transit_stats";
const MAX_AGE_MS = 14 * 86_400_000;
const DAY = 86_400_000;

/** Hub city → country, as the tracking page names the line-haul hubs. */
const HUB_COUNTRY: Record<string, string> = { Zagreb: "HR", Senec: "SK", Ljubljana: "SI", Sofia: "BG", Ruse: "BG", Oradea: "RO", Budapest: "HU" };
const PREP = /^(Information received|Awaiting pickup|Packed|PreAlert|Warehouse)/;
const CHANCE = /On delivery|In the office|Unsuccessful|Delivered/;

type Span = { med: number; p80: number; n: number };
export type StoreTransit = {
  shop: string;
  courier: string | null;
  country: string | null;
  /** order → leaves the warehouse */
  dispatch: Span | null;
  /** leaves the warehouse → in the customer's country */
  toCountry: Span | null;
  /** in the country → first delivery chance */
  lastMile: Span | null;
  /** order → first delivery chance */
  total: Span | null;
  returnedPct: number;
  failedAttemptPct: number;
  sample: number;
};
type Stats = { computedAt: string; stores: StoreTransit[] };

const ms = (at: string) => Date.parse(at.replace(" ", "T") + "Z");

/** The moments that matter in one shipment's history. */
export function milestones(events: TrackingEvent[], country: string | null) {
  let left: number | null = null;
  let arrived: number | null = null;
  let chance: number | null = null;
  for (const e of events) {
    const at = ms(e.at);
    if (!Number.isFinite(at) || PREP.test(e.status)) continue;
    const hub = e.status.match(/^(Loaded|Unloaded) hub (\w+)/);
    if (hub) {
      left ??= hub[1] === "Loaded" ? at : null;
      if (hub[1] === "Unloaded" && country && HUB_COUNTRY[hub[2]] === country) arrived ??= at;
      continue;
    }
    // The first event from the local courier: the parcel is in the country.
    left ??= at;
    arrived ??= at;
    if (CHANCE.test(e.status)) chance ??= at;
  }
  return { left, arrived, chance };
}

function span(xs: (number | null)[]): Span | null {
  const v = xs.filter((x): x is number => x !== null && x >= 0).sort((a, b) => a - b);
  if (v.length < 5) return null;
  const at = (q: number) => v[Math.min(v.length - 1, Math.round(q * (v.length - 1)))];
  const r = (x: number) => Math.round(x * 10) / 10;
  return { med: r(at(0.5)), p80: r(at(0.8)), n: v.length };
}

/** Reads ~40 shipments per store, 10–90 days old, and measures each stage. */
export async function computeTransitStats(): Promise<Stats> {
  const day = (d: number) => new Date(Date.now() - d * DAY).toISOString().slice(0, 10);
  const stores: StoreTransit[] = [];
  for (const shop of await db.select().from(shopifyShops)) {
    try {
      const d = await shopifyQuery<{
        orders: { nodes: { createdAt: string; shippingAddress: { countryCodeV2: string | null } | null; fulfillments: { trackingInfo: { number: string | null; company: string | null }[] }[] }[] };
      }>(
        shop,
        `query($q: String!) { orders(first: 40, sortKey: CREATED_AT, reverse: true, query: $q) { nodes { createdAt shippingAddress { countryCodeV2 } fulfillments(first: 2) { trackingInfo(first: 1) { number company } } } } }`,
        { q: `fulfillment_status:shipped created_at:>=${day(90)} created_at:<=${day(10)}` },
      );
      const rows = d.orders.nodes.flatMap((o) =>
        o.fulfillments.flatMap((f) => f.trackingInfo.filter((t) => t.number).map((t) => ({ ordered: Date.parse(o.createdAt), country: o.shippingAddress?.countryCodeV2 ?? null, company: t.company, number: t.number! }))),
      );
      const tracks = new Map<string, Tracking>();
      for (let i = 0; i < rows.length; i += 4) {
        for (const [k, v] of await readTracking(rows.slice(i, i + 4).map((r) => r.number))) tracks.set(k, v);
        await new Promise((r) => setTimeout(r, 300)); // gentle with the tracking site
      }
      const ms_ = rows.flatMap((r) => {
        const t = tracks.get(r.number);
        return t ? [{ ...r, t, m: milestones(t.events, r.country) }] : [];
      });
      const days = (a: number | null, b: number | null) => (a !== null && b !== null ? (b - a) / DAY : null);
      const countries = ms_.map((x) => x.country).filter(Boolean);
      stores.push({
        shop: shop.name,
        courier: ms_.find((x) => x.t.courier)?.t.courier ?? rows[0]?.company ?? null,
        country: countries.sort((a, b) => countries.filter((c) => c === b).length - countries.filter((c) => c === a).length)[0] ?? null,
        dispatch: span(ms_.map((x) => days(x.ordered, x.m.left))),
        toCountry: span(ms_.map((x) => days(x.m.left, x.m.arrived))),
        lastMile: span(ms_.map((x) => days(x.m.arrived, x.m.chance))),
        total: span(ms_.map((x) => days(x.ordered, x.m.chance))),
        returnedPct: ms_.length ? Math.round((100 * ms_.filter((x) => x.t.events.some((e) => /^Returned|returned to stock/i.test(e.status))).length) / ms_.length) : 0,
        failedAttemptPct: ms_.length ? Math.round((100 * ms_.filter((x) => x.t.events.some((e) => e.status === "Unsuccessful delivery attempt")).length) / ms_.length) : 0,
        sample: ms_.length,
      });
    } catch (e) {
      console.error(`[transit] ${shop.name}:`, e instanceof Error ? e.message : e);
    }
  }
  const stats: Stats = { computedAt: new Date().toISOString(), stores };
  await db
    .insert(syncState)
    .values({ key: KEY, value: stats as unknown as Record<string, unknown> })
    .onConflictDoUpdate({ target: syncState.key, set: { value: stats as unknown as Record<string, unknown>, updatedAt: new Date() } });
  return stats;
}

let refreshing = false;

/** The stored stats; starts a background refresh when they are old (never blocks a reply on it). */
export async function transitStats(): Promise<Stats | null> {
  const [row] = await db.select({ value: syncState.value }).from(syncState).where(eq(syncState.key, KEY));
  const stats = (row?.value as unknown as Stats | undefined) ?? null;
  if ((!stats || Date.now() - Date.parse(stats.computedAt) > MAX_AGE_MS) && !refreshing) {
    refreshing = true;
    void computeTransitStats()
      .catch((e) => console.error("[transit] refresh failed:", e))
      .finally(() => (refreshing = false));
  }
  return stats;
}

export const transitFor = (stats: Stats | null, shopName: string | null | undefined) => stats?.stores.find((s) => s.shop === shopName) ?? null;

const fmtDay = (t: number) => new Date(t).toLocaleDateString("bg-BG", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/**
 * When the customer can expect the parcel, from where it is now and how long the remaining stages
 * usually take for this store. Null when there's nothing to estimate (delivered, waiting for pickup, …).
 */
export function estimate(t: Tracking, ordered: number, s: StoreTransit, country: string | null, now = Date.now()) {
  if (["delivered", "at_pickup_point", "returning", "problem", "out_for_delivery"].includes(t.facts.state)) return null;
  const m = milestones(t.events, country);
  let from: number;
  let med = 0;
  let p80 = 0;
  let stage: string;
  if (m.arrived !== null && s.lastMile) {
    [from, med, p80, stage] = [m.arrived, s.lastMile.med, s.lastMile.p80, "in the customer's country"];
  } else if (m.left !== null && s.toCountry && s.lastMile) {
    [from, med, p80, stage] = [m.left, s.toCountry.med + s.lastMile.med, s.toCountry.p80 + s.lastMile.p80, "left our warehouse, on the way to the customer's country"];
  } else if (s.total) {
    [from, med, p80, stage] = [ordered, s.total.med, s.total.p80, "still at our warehouse"];
  } else return null;
  // Never earlier than tomorrow; never in the past.
  // Couriers don't deliver on Sundays: a Sunday becomes Monday.
  const noSunday = (t: number) => (new Date(t).getUTCDay() === 0 ? t + DAY : t);
  const lo = noSunday(Math.max(from + med * DAY, now + DAY / 2));
  const hi = noSunday(Math.max(from + p80 * DAY, lo));
  return { stage, from: fmtDay(lo), to: fmtDay(hi), loMs: lo, hiMs: hi, late: now > from + p80 * DAY };
}

/** One line per store for Claude: how long its deliveries usually take. */
export function transitText(s: StoreTransit) {
  const f = (x: Span | null) => (x ? `${x.med} days usually, 80% within ${x.p80}` : "no data");
  return [
    `Typical delivery for ${s.shop} (${s.courier ?? "courier"}, measured on its last ${s.sample} shipments; calendar days):`,
    `  order → leaves our warehouse: ${f(s.dispatch)}`,
    `  warehouse → in ${s.country ?? "the customer's country"}: ${f(s.toCountry)}`,
    `  in the country → first delivery attempt / ready for pickup: ${f(s.lastMile)}`,
    `  order → first delivery attempt overall: ${f(s.total)}`,
    `  ${s.failedAttemptPct}% of parcels have a missed delivery attempt; ${s.returnedPct}% end up returned to us.`,
  ].join("\n");
}
