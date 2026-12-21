import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { streetLookups } from "@/db/schema";

/*
 * Does a street exist in a town? Asked of OpenStreetMap's free geocoder (Nominatim), whose rules
 * allow at most one request a second and ask for an identifying client name. Each answer is kept,
 * so a street is looked up once.
 */

const URL_BASE = "https://nominatim.openstreetmap.org/search";
const UA = "HelpdeskApp-Mapcho/1.0 (address checks for a small shop)";
const RECHECK_DAYS = 90;

export type StreetResult = { found: boolean; street: string; road: string | null; place: string | null; lat: string | null; lon: string | null; cached: boolean } | null;

const OFFICE = /(офис|office|econt|еконт|speedy|спиди|box ?now|автомат|paczkomat|packeta|zásielkovňa|zasilkovna|foxpost|inpost|locker|parcel ?shop|pick ?up)/i;

/** Lower case, no accents, no street-type words: for comparing names. */
export function norm(s: string) {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[.,'"’`]/g, " ")
    .replace(/\b(via|viale|corso|piazza|piazzale|largo|vicolo|strada|ul|ulica|aleja|al|os|osiedle|ulice|nam|namesti|namestie|trieda|ut|utca|ter|krt|korut|ulitsa|ul|bul|blvd|str|strasse|gasse|odos|leoforos|g|gatve|pr|prospektas|ulica|cesta|trg)\b/g, " ")
    .replace(/\b(ул|улица|бул|булевард|ж\s*к|кв|οδος|οδ|λεωφ|λεωφορος|πλ)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The street's name out of an address line: "Via Carlo Marx 07/07, int. 3" → "Via Carlo Marx",
 * "ul. Długa 5/12" → "ul. Długa", "Dlouhá 12" → "Dlouhá". Null for courier offices and lockers.
 */
export function streetOf(address1: string): string | null {
  // "Unnamed road, village" (Greek villages): there is no street to look up.
  if (!address1.trim() || OFFICE.test(address1) || /^unnamed road\b/i.test(address1.trim())) return null;
  const head = address1.split(/[,;]| - /)[0];
  // Drop the house number and anything after it ("12", "12A", "5/12", "No 60В", "č. 7").
  const name = head
    .replace(/\s+(n[oº°]\.?|nr\.?|č\.?|№)\s*\d.*$/i, "")
    .replace(/\s+\d+[\p{L}]?([/-]\d+[\p{L}]?)?\b.*$/u, "")
    .replace(/^\d+[\p{L}]?\s+/u, "") // "12 Main Street" style
    .trim();
  return name.length >= 3 && /\p{L}{2}/u.test(name) ? name : null;
}

/** Photon, komoot's free search over the same OpenStreetMap data, shaped like a Nominatim hit. Same one-a-second pace. */
async function photon(q: string, cc: string): Promise<Hit[]> {
  const url = `https://photon.komoot.io/api/?${new URLSearchParams({ q, limit: "10", lang: "en" })}`;
  return throttled(async () => {
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`Photon ${res.status}`);
    const d = (await res.json()) as { features: { properties: Record<string, string | undefined> }[] };
    return d.features
      .map((f) => f.properties)
      .filter((p) => (p.countrycode ?? "").toLowerCase() === cc)
      .map((p): Hit => {
        const address: Record<string, string> = {};
        const road = p.street ?? (p.type === "street" ? p.name : undefined);
        if (road) address.road = road;
        if (p.housenumber) address.house_number = p.housenumber;
        if (p.postcode) address.postcode = p.postcode;
        // Where it is: a street of the same name may be in many towns.
        for (const k of ["city", "district", "locality"] as const) if (p[k]) address[k] = p[k]!;
        return { lat: "", lon: "", address };
      });
  });
}

/** Street name without its type word: OpenStreetMap names "Marszałkowska", not "ul. Marszałkowska". */
export const bareStreet = (street: string) =>
  street.replace(/^(ul\.?|ulica|al\.?|aleja|os\.?|osiedle|ул\.?|улица|бул\.?|булевард|ж\.?\s?к\.?|str\.?|οδός|οδ\.?)\s+/iu, "").trim();

// One request a second, across the whole app.
let chain: Promise<unknown> = Promise.resolve();
let lastAt = 0;
function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = lastAt + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastAt = Date.now();
    return fn();
  });
  chain = run.catch(() => null);
  return run;
}

type Hit = { lat: string; lon: string; category?: string; addresstype?: string; name?: string; address?: Record<string, string> };

async function search(params: Record<string, string>): Promise<Hit[]> {
  const q = new URLSearchParams({ format: "jsonv2", addressdetails: "1", limit: "5", "accept-language": "en", ...params });
  return throttled(async () => {
    const res = await fetch(`${URL_BASE}?${q}`, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`OpenStreetMap ${res.status}`);
    return (await res.json()) as Hit[];
  });
}

const placeOf = (a: Record<string, string> | undefined) => a?.city ?? a?.town ?? a?.village ?? a?.municipality ?? a?.hamlet ?? a?.suburb ?? null;

/** Whether `street` is a street in `city` (country by ISO code). Null when there's nothing to look up or the service failed. */
export async function lookupStreet(street: string, city: string, countryCode: string, zip?: string): Promise<StreetResult> {
  if (!street.trim() || !city.trim() || !countryCode) return null;
  const key = `${countryCode.toUpperCase()}|${norm(city)}|${norm(street)}`;
  const [hit] = await db.select().from(streetLookups).where(eq(streetLookups.key, key));
  if (hit && Date.now() - hit.checkedAt.getTime() < RECHECK_DAYS * 86_400_000)
    return { found: hit.found, street, road: hit.road, place: hit.place, lat: hit.lat, lon: hit.lon, cached: true };

  const want = norm(street);
  const isRoad = (h: Hit) => !!h.address?.road || h.category === "highway" || h.addresstype === "road" || h.addresstype === "square";
  const sameName = (h: Hit) => {
    const got = norm(h.address?.road ?? h.name ?? "");
    if (!got || !want) return false;
    if (got === want || got.includes(want) || want.includes(got)) return true;
    // Most words in common ("carlo marx" vs "karl marx" is not, "dluga" vs "dluga" is).
    const a = new Set(want.split(" ")),
      b = new Set(got.split(" "));
    const common = [...a].filter((w) => b.has(w)).length;
    return common / Math.max(a.size, b.size) >= 0.6;
  };
  try {
    const cc = countryCode.toLowerCase();
    let hits = await search({ street, city, countrycodes: cc });
    // OpenStreetMap names streets without their type word ("Marszałkowska", not "ul. Marszałkowska").
    const bare = bareStreet(street);
    if (!hits.some((h) => isRoad(h) && sameName(h)) && bare && bare !== street) hits = [...hits, ...(await search({ street: bare, city, countrycodes: cc }))];
    // A village can sit under its municipality's name; the postcode narrows it down instead.
    if (!hits.some((h) => isRoad(h) && sameName(h)) && zip) hits = [...hits, ...(await search({ street, postalcode: zip, countrycodes: cc }))];
    const best = hits.find((h) => isRoad(h) && sameName(h)) ?? null;
    const row = {
      key,
      countryCode: countryCode.toUpperCase(),
      city,
      street,
      found: !!best,
      road: best ? (best.address?.road ?? best.name ?? null) : null,
      place: best ? placeOf(best.address) : null,
      lat: best?.lat ?? null,
      lon: best?.lon ?? null,
      checkedAt: new Date(),
    };
    await db.insert(streetLookups).values(row).onConflictDoUpdate({ target: streetLookups.key, set: row });
    return { found: row.found, street, road: row.road, place: row.place, lat: row.lat, lon: row.lon, cached: false };
  } catch (e) {
    console.warn("[mapcho] OpenStreetMap:", e instanceof Error ? e.message : e);
    return null;
  }
}

export type Spot = { lat: number; lon: number; label: string; precise: boolean } | null;

/**
 * Where a whole address is, for Мапи's map: the building when OpenStreetMap knows the number,
 * otherwise the street, otherwise the town. Kept like street lookups (key "addr|…").
 */
export async function geocodeAddress(a: { address1: string; address2: string; city: string; zip: string; countryCode: string }): Promise<Spot> {
  const cc = a.countryCode.toLowerCase();
  if (!cc || (!a.address1.trim() && !a.city.trim())) return null;
  const key = `addr|${a.countryCode.toUpperCase()}|${norm(a.city)}|${a.zip.replace(/\s/g, "")}|${norm(a.address1)}`;
  const [hit] = await db.select().from(streetLookups).where(eq(streetLookups.key, key));
  const back = (r: { found: boolean; road: string | null; place: string | null; lat: string | null; lon: string | null }): Spot =>
    r.lat && r.lon ? { lat: Number(r.lat), lon: Number(r.lon), label: r.road ?? "", precise: r.found } : null;
  if (hit && Date.now() - hit.checkedAt.getTime() < RECHECK_DAYS * 86_400_000) return back(hit);

  // "Via Carlo Marx 07/07, int. 3" → "Via Carlo Marx 07"; the number OpenStreetMap understands.
  const line = a.address1.split(/[,;]/)[0].replace(/(\d+)[\p{L}]?\s*[/-]\s*\d+.*$/u, "$1").trim();
  const name = streetOf(a.address1);
  const label = (h: Hit) => {
    const ad = h.address ?? {};
    const street = [ad.road, ad.house_number].filter(Boolean).join(" ");
    return [street, [ad.postcode, placeOf(ad)].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  };
  try {
    const tries: Record<string, string>[] = [
      { street: line, city: a.city, countrycodes: cc },
      ...(bareStreet(line) !== line ? [{ street: bareStreet(line), city: a.city, countrycodes: cc }] : []),
      { street: line, city: a.city, postalcode: a.zip, countrycodes: cc },
      ...(name ? [{ street: name, city: a.city, countrycodes: cc }] : []),
      { city: a.city, postalcode: a.zip, countrycodes: cc },
    ];
    let best: Hit | null = null;
    let precise = false;
    for (const t of tries) {
      if (Object.values(t).some((v) => !v)) continue;
      const hits = await search(t);
      if (hits.length) {
        best = hits.find((h) => h.address?.house_number) ?? hits[0];
        precise = !!best.address?.house_number && !!t.street && t.street !== name;
        break;
      }
    }
    const row = {
      key,
      countryCode: a.countryCode.toUpperCase(),
      city: a.city,
      street: a.address1,
      found: precise,
      road: best ? label(best) || a.city : null,
      place: best ? placeOf(best.address) : null,
      lat: best?.lat ?? null,
      lon: best?.lon ?? null,
      checkedAt: new Date(),
    };
    await db.insert(streetLookups).values(row).onConflictDoUpdate({ target: streetLookups.key, set: row });
    return back(row);
  } catch (e) {
    console.warn("[mapcho] OpenStreetMap:", e instanceof Error ? e.message : e);
    return null;
  }
}

export type PostcodeResult = {
  /** The building's own postcode, when OpenStreetMap knows the house number. */
  exact: string | null;
  /** Postcodes along this street in this town (some countries, like Poland, give each stretch its own). */
  street: string[];
} | null;

const zipKey = (z: string) => z.replace(/[\s-]/g, "").toUpperCase();
export const sameZip = (a: string, b: string) => zipKey(a) === zipKey(b);

/** What OpenStreetMap knows about the postcode of this street and number in this town. */
export async function postcodeFor(address1: string, city: string, countryCode: string): Promise<PostcodeResult> {
  const cc = countryCode.toLowerCase();
  const line = address1.split(/[,;]/)[0].replace(/(\d+)[\p{L}]?\s*[/-]\s*\d+.*$/u, "$1").trim();
  const name = streetOf(address1);
  if (!cc || !city.trim() || !name) return null;
  const key = `zip|${countryCode.toUpperCase()}|${norm(city)}|${norm(line)}`;
  const [hit] = await db.select().from(streetLookups).where(eq(streetLookups.key, key));
  // Kept in the street table: place = the building's postcode, road = the street's postcodes (comma-separated).
  if (hit && Date.now() - hit.checkedAt.getTime() < RECHECK_DAYS * 86_400_000) return { exact: hit.place || null, street: hit.road ? hit.road.split(",") : [] };
  try {
    const want = norm(name);
    const onStreet = (h: Hit) => !!h.address?.road && norm(h.address.road) === want;
    let exact: string | null = null;
    const codes = new Set<string>();
    // The house number asked for; a building mapped as "10/16" or "10-16" (one building, several numbers) counts.
    const num = Number(line.match(/(\d+)\s*[\p{L}]?\s*$/u)?.[1] ?? NaN);
    const isBuilding = (h: Hit) => {
      const hn = h.address?.house_number;
      if (!hn || !onStreet(h) || !h.address?.postcode) return false;
      const [from, to] = hn.split(/[/-]/).map((x) => parseInt(x, 10));
      return from === num || (!!to && to > from && num >= from && num <= to && (num - from) % 2 === 0);
    };
    // Photon searches the whole country: "Via Bengasi 12 Grosseto" also brings Via Bengasi 12 in Livorno. Only the order's town counts.
    const town = norm(city);
    const inTown = (h: Hit) =>
      ["city", "district", "locality"].some((k) => {
        const v = h.address?.[k] ? norm(h.address[k]) : "";
        return !!v && (v === town || v.includes(town) || town.includes(v));
      });
    // Photon (same OpenStreetMap data) finds compound numbers ("10/16") that Nominatim misses.
    const building = Number.isFinite(num) ? (await photon(`${bareStreet(line)} ${city}`, cc)).find((h) => isBuilding(h) && inTown(h)) : undefined;
    exact = building?.address?.postcode ?? null;
    for (const street of [...new Set([line, bareStreet(line)])]) {
      if (exact) break;
      const hits = await search({ street, city, countrycodes: cc, limit: "40" });
      for (const h of hits) if (onStreet(h) && h.address?.postcode) codes.add(h.address.postcode);
      exact = hits.find(isBuilding)?.address?.postcode ?? null;
      if (exact || codes.size) break;
    }
    const value = { exact, street: [...codes].slice(0, 30) };
    const row = { key, countryCode: countryCode.toUpperCase(), city, street: line, found: !!(exact || codes.size), road: value.street.join(","), place: exact, lat: null, lon: null, checkedAt: new Date() };
    await db.insert(streetLookups).values(row).onConflictDoUpdate({ target: streetLookups.key, set: row });
    return value;
  } catch (e) {
    console.warn("[mapcho] OpenStreetMap:", e instanceof Error ? e.message : e);
    return null;
  }
}
