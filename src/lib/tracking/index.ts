import "server-only";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  trackingCache,
  type TrackingData,
  type TrackingEvent,
} from "@/db/schema";

/**
 * Shipment tracking, read from orders-tracker.com: the tracking page the stores already send customers.
 * It shows the whole way (our warehouse, the hubs, then the local courier: SPS, DPD, Express One, PPL,
 * InPost, Venipak, ACS, Speedy) on one page, so one reader covers every carrier.
 * Pages are read only when someone needs them and kept for a while, to be gentle with the site.
 */

const FRESH_MS = 45 * 60_000; // a parcel on the way: read again after 45 minutes
const DONE_MS = 7 * 86_400_000; // delivered: the history won't change
const ERROR_MS = 10 * 60_000; // the site failed: try again in 10 minutes

const pageUrl = (n: string) =>
  `https://orders-tracker.com/?wb=${encodeURIComponent(n)}`;

/** Test-mode and made-up numbers never go to the site. */
const plausible = (n: string) =>
  /^[A-Z0-9]{8,30}$/i.test(n) && !/^TEST/i.test(n);

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));

/** The page's "Date: … Status: … Details: …" blocks as events, oldest first. */
export function parseTrackingPage(html: string): TrackingData | null {
  const start = html.indexOf("SHIPMENT INFORMATION");
  if (start < 0) return null;
  const body = html
    .slice(start)
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ");
  const carrierUrl =
    body.match(/<a href="(https?:\/\/[^"]+)"[^>]*>\s*Track on /i)?.[1] ?? null;
  const lines = decode(body.replace(/<[^>]+>/g, "\n"))
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const at = (label: string) => {
    const i = lines.indexOf(label);
    return i >= 0 ? lines[i + 1] : null;
  };
  const events: TrackingEvent[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] !== "Date:" || lines[i + 2] !== "Status:") continue;
    const hasDetails =
      lines[i + 4] === "Details:" &&
      lines[i + 5] &&
      lines[i + 5] !== "Date:" &&
      !lines[i + 5].startsWith("©");
    const details = hasDetails
      ? lines[i + 5]
          .split(" - ")
          .filter((p, k, all) => all.indexOf(p) === k)
          .join(" - ")
      : null;
    events.push({
      at: lines[i + 1],
      status: lines[i + 3],
      details:
        details && details.toLowerCase() !== lines[i + 3].toLowerCase()
          ? details
          : null,
    });
  }
  events.sort((a, b) => a.at.localeCompare(b.at));
  return {
    courier: at("Courier:"),
    carrierUrl: carrierUrl ? decode(carrierUrl) : null,
    events,
  };
}

async function fetchPage(n: string): Promise<TrackingData> {
  const res = await fetch(pageUrl(n), {
    headers: {
      "user-agent": "Mozilla/5.0 (compatible; HelpdeskTracking/1.0)",
      accept: "text/html",
    },
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = parseTrackingPage(await res.text());
  if (!data) throw new Error("Няма данни за тази пратка.");
  return data;
}

export type Tracking = TrackingData & {
  number: string;
  pageUrl: string;
  fetchedAt: string;
  facts: TrackingFacts;
};

/** The tracking history of each number (cached), or nothing for numbers that can't be read. */
export async function readTracking(
  numbers: string[],
  opts: { fresh?: boolean } = {},
): Promise<Map<string, Tracking>> {
  const wanted = [
    ...new Set(numbers.map((n) => n.trim()).filter(plausible)),
  ].slice(0, 8);
  const out = new Map<string, Tracking>();
  if (!wanted.length) return out;
  const cached = new Map(
    (
      await db
        .select()
        .from(trackingCache)
        .where(inArray(trackingCache.number, wanted))
    ).map((r) => [r.number, r]),
  );
  const now = Date.now();
  await Promise.all(
    wanted.map(async (n) => {
      const c = cached.get(n);
      const age = c ? now - c.fetchedAt.getTime() : Infinity;
      const done = c?.data ? factsOf(c.data, now).state === "delivered" : false;
      const ttl = c?.error ? ERROR_MS : done ? DONE_MS : FRESH_MS;
      let data = c?.data ?? null;
      let fetchedAt = c?.fetchedAt ?? new Date(now);
      if (age > ttl || (opts.fresh && age > 60_000 && !done)) {
        try {
          data = await fetchPage(n);
          fetchedAt = new Date();
          await db
            .insert(trackingCache)
            .values({ number: n, data, error: null, fetchedAt })
            .onConflictDoUpdate({
              target: trackingCache.number,
              set: { data, error: null, fetchedAt },
            });
        } catch (e) {
          // Keep the last good history; remember the failure so the site isn't asked again right away.
          const error = e instanceof Error ? e.message : String(e);
          if (c)
            await db
              .update(trackingCache)
              .set({ error, fetchedAt: new Date() })
              .where(eq(trackingCache.number, n));
          else
            await db
              .insert(trackingCache)
              .values({ number: n, data: null, error })
              .onConflictDoNothing();
        }
      }
      if (data)
        out.set(n, {
          ...data,
          number: n,
          pageUrl: pageUrl(n),
          fetchedAt: fetchedAt.toISOString(),
          facts: factsOf(data, now),
        });
    }),
  );
  return out;
}

export type TrackingState =
  | "delivered"
  | "out_for_delivery"
  | "at_pickup_point"
  | "problem"
  | "returning"
  | "in_transit"
  | "not_shipped";
export type TrackingFacts = {
  state: TrackingState;
  lastAt: string | null;
  last: TrackingEvent | null;
  daysSinceMove: number | null;
  deliveredAt: string | null;
  stuck: boolean;
};

const has = (e: TrackingEvent, re: RegExp) =>
  re.test(`${e.status} ${e.details ?? ""}`);
const DELIVERED =
  /\bdelivered\b|delivery to consignee|collected by the consignee|confirmation of delivery|doručen|kézbesít|pristatyta|παραδόθηκε|доставен/i;
const RETURN =
  /\breturn(ed|ing)?\b(?! to courier)|back to sender|refused by (the )?recipient|odmietnut|odmítnut|vrátenie|vráceno|vrácení|zwrot|odmowa|visszaküld|megtagad|vraćen|odbij|grąžin|retour|reso al mittente|rifiutat|επιστροφή|επιστράφηκε|върнат|отказан/i;
const PROBLEM =
  /fail|unsuccessful|not delivered|refused|damaged|address (problem|incorrect|unknown)|recipient (absent|not available)|nedoručen|sikertelen|άρνηση|ανεπιτυχ|неуспешн/i;
const PICKUP =
  /in the office|parcel (terminal|shop|locker|machine)|pick-?up point|pudo|paczkomat|ready (for|to be) (collect|pick)|stored at|uložený|csomagautomat|awaiting collection/i;
const OUT =
  /on delivery|out for delivery|with (the )?courier for delivery|kiadva futárnak|na doručení|v doručovaní/i;

/** Where the parcel stands, from the latest events. "Stuck": no movement for 4+ days and not delivered. */
export function factsOf(d: TrackingData, now = Date.now()): TrackingFacts {
  const events = d.events;
  const last = events.at(-1) ?? null;
  const delivered = [...events]
    .reverse()
    .find((e) => has(e, DELIVERED) && !has(e, /not delivered|nedoručen/i));
  const lastAt = last?.at ?? null;
  const lastMs = lastAt ? Date.parse(lastAt.replace(" ", "T") + "Z") : NaN;
  const daysSinceMove = Number.isFinite(lastMs)
    ? Math.max(0, Math.floor((now - lastMs) / 86_400_000))
    : null;
  let state: TrackingState = "in_transit";
  if (!last) state = "not_shipped";
  else if (delivered && delivered === last) state = "delivered";
  // Once a parcel is refused or sent back, it stays "returning" even while it passes hubs again on
  // the way back (e.g. "Returned · Refused by recipient", then "Loaded hub Sofia", then "Returned to Warehouse").
  else if (
    events.some(
      (e, i) =>
        has(e, RETURN) && !events.slice(i + 1).some((x) => x === delivered),
    )
  )
    state = "returning";
  // A missed delivery that ends in a parcel terminal or shop is a parcel waiting to be picked up.
  else if (has(last, PROBLEM))
    state = events
      .slice(-3)
      .some(
        (e) =>
          has(e, PICKUP) &&
          Math.abs(
            Date.parse(e.at.replace(" ", "T")) -
              Date.parse(last.at.replace(" ", "T")),
          ) < 3_600_000,
      )
      ? "at_pickup_point"
      : "problem";
  else if (has(last, PICKUP)) state = "at_pickup_point";
  else if (has(last, OUT)) state = "out_for_delivery";
  else if (delivered) state = "delivered";
  return {
    state,
    lastAt,
    last,
    daysSinceMove,
    deliveredAt: state === "delivered" && delivered ? delivered.at : null,
    stuck:
      state !== "delivered" &&
      state !== "at_pickup_point" &&
      (daysSinceMove ?? 0) >= 4,
  };
}

export const STATE_LABEL: Record<TrackingState, string> = {
  delivered: "Доставена",
  out_for_delivery: "При куриера за доставка",
  at_pickup_point: "Чака в офис / автомат",
  problem: "Проблем с доставката",
  returning: "Връща се към нас",
  in_transit: "В път",
  not_shipped: "Още не е тръгнала",
};

/** The history as text for Claude: the facts first, then every event. */
export function trackingText(t: Tracking) {
  const f = t.facts;
  const head = [
    `Tracking ${t.number}${t.courier ? ` (${t.courier})` : ""}: ${f.state.replace(/_/g, " ").toUpperCase()}`,
    f.lastAt
      ? `last update ${f.lastAt}${f.daysSinceMove !== null ? ` (${f.daysSinceMove} day(s) ago)` : ""}`
      : "",
    f.stuck ? "NO MOVEMENT FOR 4+ DAYS (possibly stuck)" : "",
  ]
    .filter(Boolean)
    .join("; ");
  const events = t.events
    .slice(-25)
    .map((e) => `  ${e.at}  ${e.status}${e.details ? ` — ${e.details}` : ""}`);
  return [
    head,
    `Tracking page for the customer: ${t.pageUrl}`,
    t.carrierUrl ? `Courier's own page: ${t.carrierUrl}` : "",
    "History (oldest first):",
    ...events,
  ]
    .filter(Boolean)
    .join("\n");
}

/** When the parcel started waiting at the office / locker (the start of the latest run of pickup or missed-delivery events). */
export function pickupSince(t: Tracking): number | null {
  if (t.facts.state !== "at_pickup_point") return null;
  let since: string | null = null;
  for (let i = t.events.length - 1; i >= 0; i--) {
    const e = t.events[i];
    if (has(e, PICKUP) || has(e, PROBLEM)) since = e.at;
    else break;
  }
  return since ? Date.parse(since.replace(" ", "T") + "Z") : null;
}

const REFUSED =
  /refus|odmietnut|odmítnut|odmowa|odmówi|megtagad|nem kéri|nem vette át|отказ|άρνηση|αρνήθηκε|rifiut|not accepted|odbij/i;
const ADDRESS =
  /address (problem|incorrect|unknown|insufficient)|wrong address|incomplete address|hibás cím|nesprávn[áa] adres|błędny adres|неточен адрес|грешен адрес|indirizzo (errato|insufficiente)|λάθος διεύθυνση/i;
const ABSENT =
  /absent|not avail|nem elérhető|nem volt otthon|nezastižen|nieobecn|unsuccessful|ανεπιτυχ|неуспешн|not at home|could not be delivered/i;
const toMs = (at: string) => Date.parse(at.replace(" ", "T") + "Z");

export type ParcelInsight = {
  deliveredAt: Date | null;
  /** Days it waited at an office / locker before it was taken or sent back. */
  pickupDays: number | null;
  /** For a parcel sent back: why, as far as the tracking tells. */
  reason: "refused" | "not_collected" | "absent" | "address" | "other" | null;
};

/** What the history tells about the end of the trip: when it was taken, how long it waited, why it came back. */
export function insight(d: TrackingData): ParcelInsight {
  const f = factsOf(d);
  const events = d.events;
  const deliveredAt = f.deliveredAt ? new Date(toMs(f.deliveredAt)) : null;
  const returnIdx = events.findIndex((e) => has(e, RETURN));
  const endIdx = deliveredAt
    ? events.findIndex((e) => e.at === f.deliveredAt)
    : returnIdx;
  const before = endIdx >= 0 ? events.slice(0, endIdx + 1) : events;
  const firstPickup = before.find((e) => has(e, PICKUP));
  const end = endIdx >= 0 ? events[endIdx] : null;
  const pickupDays =
    firstPickup && end
      ? Math.max(
          0,
          Math.round((toMs(end.at) - toMs(firstPickup.at)) / 86_400_000),
        )
      : null;

  let reason: ParcelInsight["reason"] = null;
  if (f.state === "returning" || returnIdx >= 0) {
    const upTo = events.slice(
      0,
      (returnIdx >= 0 ? returnIdx : events.length - 1) + 1,
    );
    if (upTo.some((e) => has(e, REFUSED))) reason = "refused";
    else if (upTo.some((e) => has(e, ADDRESS))) reason = "address";
    else if (upTo.some((e) => has(e, PICKUP))) reason = "not_collected";
    else if (upTo.some((e) => has(e, ABSENT) || has(e, PROBLEM)))
      reason = "absent";
    else reason = "other";
  }
  return { deliveredAt, pickupDays, reason };
}
