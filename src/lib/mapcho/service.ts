import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, gte, inArray, isNotNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { db } from "@/db";
import { addressChecks, shopifyShops, stores, syncState, type ShopifyShop, type AddressCheckItem, type AddressCheckStatus, type AddressFields, type AddressIssue } from "@/db/schema";
import { getAi, logUsage } from "@/lib/ai/client";
import { shopifyQuery } from "@/lib/shopify/client";
import { adminOrderUrl } from "@/lib/shopify/orders";
import { updateOrder } from "@/lib/shopify/order-edit";
import { isTestMode, TEST_STORE_ID } from "@/lib/test-mode";
import { lookupStreet, norm, postcodeFor, sameZip, streetOf, type PostcodeResult, type StreetResult } from "./osm";
import { cleanText, DIAL, nameTrouble, phoneTrouble } from "./rules";

/*
 * Мапи checks the shipping address of every open, unfulfilled Shopify order tagged "Confirmed",
 * before it goes to the warehouse. Fine ones are noted; doubtful ones get a suggested fix that the
 * team applies (or not). Every decision is a lesson for the next suggestions.
 */

export const FIELDS: (keyof AddressFields)[] = ["firstName", "lastName", "company", "address1", "address2", "city", "zip", "province", "provinceCode", "countryCode", "phone"];
const SCAN_KEY = "mapcho_scan";
const SETTINGS_KEY = "mapcho_settings";
const PAGES = 10; // up to 500 confirmed orders per shop
const BATCH = 8; // addresses per Claude call
/** Greek orders: a smarter model that looks things up on the web (streets, ELTA postcodes, village sizes). */
const DEEP_MODEL = "claude-sonnet-5-5";
const DEEP_BATCH = 3;
const deepCountry = (cc: string) => cc.toUpperCase() === "GR";
const DEEP_TEXT = `<web_research>
For the orders marked research="on" you have web search. Use it like a careful person at the warehouse would, before deciding:
- Does the street exist in that town or village, and how is it spelled? (Google Maps results, OpenStreetMap, the municipality's site.) OpenStreetMap often misses or misnames Greek streets, so its "NOT FOUND" is only a hint: trust what you find on the web.
- The postcode: check it against ELTA (Ελληνικά Ταχυδρομεία, elta.gr postcode search) or another reliable postcode list for that street or place. For these orders you DO judge the postcode yourself: if it is wrong, report it (level "problem") and put the right one in suggested; say where you checked in the check note.
- Small or big place (the <greece> rules): look up the population (Wikipedia, ΕΛΣΤΑΤ 2021 census) when you are not sure.
- Which village/area the customer means when they wrote it with a typo, in Latin letters ("Aigio" = Αίγιο) or in capitals.
You MUST search for every order: at least one search with the street (or place), the town and the postcode, e.g. "Σκαλτσούνη Ιωάννη 23 Χανιά ταχυδρομικός κώδας" or "ΤΚ 46200 Παγκράτι Θεσπρωτίας". Add more (up to 3) only for what is still unclear. Never write "I didn't check it on the web": check it. Write the address the way a local would: proper Greek spelling with accents and Title Case (not ALL CAPS), street before number, remarks in brackets at the end.
In checks, say concretely what you verified and where (e.g. "ELTA: 132 31 е кодът на Χρυσοστόμου Σμύρνης в Петруполи").
Your final answer is only the JSON.
</web_research>`;
const chunk = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, k) => xs.slice(k * n, k * n + n));

/** Settings → Мапи. Stores left out are neither read nor shown (their old checks stay in the database). */
/** address1Only: the courier integration reads only address1, so everything must be there. */
/** mapStyle: "mapcho" is our own clean map (OpenStreetMap), "google" the standard Google Maps embed. */
export type MapchoSettings = { enabled: boolean; everyMin: number; tag: string; excludedShops: string[]; address1Only: boolean; mapStyle: "mapcho" | "google" };
export const DEFAULT_SETTINGS: MapchoSettings = { enabled: true, everyMin: 60, tag: "Confirmed", excludedShops: [], address1Only: true, mapStyle: "mapcho" };
export async function mapchoSettings(): Promise<MapchoSettings> {
  const [row] = await db.select({ value: syncState.value }).from(syncState).where(eq(syncState.key, SETTINGS_KEY));
  const s = { ...DEFAULT_SETTINGS, ...(row?.value as Partial<MapchoSettings> | undefined) };
  return { ...s, tag: s.tag.trim() || DEFAULT_SETTINGS.tag };
}
export async function saveMapchoSettings(s: MapchoSettings) {
  await db
    .insert(syncState)
    .values({ key: SETTINGS_KEY, value: s })
    .onConflictDoUpdate({ target: syncState.key, set: { value: s } });
}

/* ───────────── Addresses ───────────── */

type ShopAddress = {
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  zip: string | null;
  province: string | null;
  provinceCode: string | null;
  countryCodeV2: string | null;
  phone: string | null;
};

export const toFields = (a: ShopAddress): AddressFields => ({
  firstName: a.firstName ?? "",
  lastName: a.lastName ?? "",
  company: a.company ?? "",
  address1: a.address1 ?? "",
  address2: a.address2 ?? "",
  city: a.city ?? "",
  zip: a.zip ?? "",
  province: a.province ?? "",
  provinceCode: a.provinceCode ?? "",
  countryCode: a.countryCodeV2 ?? "",
  phone: a.phone ?? "",
});

export const hashOf = (a: AddressFields) =>
  createHash("sha1")
    .update(FIELDS.map((f) => (a[f] ?? "").trim()).join("\u0001"))
    .digest("hex");

/** Postcodes couriers expect, per country. */
const ZIP: Record<string, [RegExp, string]> = {
  BG: [/^\d{4}$/, "4 цифри"],
  GR: [/^\d{3} ?\d{2}$/, "5 цифри (напр. 546 22)"],
  CZ: [/^\d{3} ?\d{2}$/, "5 цифри (напр. 110 00)"],
  SK: [/^\d{3} ?\d{2}$/, "5 цифри (напр. 811 01)"],
  PL: [/^\d{2}-\d{3}$/, "NN-NNN (напр. 00-950)"],
  HU: [/^\d{4}$/, "4 цифри"],
  HR: [/^\d{5}$/, "5 цифри"],
  LT: [/^(LT-?)?\d{5}$/i, "5 цифри (напр. LT-01100)"],
  IT: [/^\d{5}$/, "5 цифри"],
  RO: [/^\d{6}$/, "6 цифри"],
  SI: [/^\d{4}$/, "4 цифри"],
  AT: [/^\d{4}$/, "4 цифри"],
  DE: [/^\d{5}$/, "5 цифри"],
};

/** The number when a line holds only a phone number (customers often put a second phone in Адрес 2), else null. */
export function phoneOnly(line: string): string | null {
  const t = line.trim();
  if (!/^\+?[\d\s\-/().]+$/.test(t)) return null;
  const digits = t.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? t : null;
}

/** Cheap, certain checks: given to Claude as hints, and enough alone for an empty address. */
export function ruleHints(a: AddressFields, address1Only = true): string[] {
  const out: string[] = [];
  const phone2 = phoneOnly(a.address2);
  if (phone2)
    out.push(
      `address2 "${phone2}" is ONLY A PHONE NUMBER, not part of the address: NEVER move it into address1; empty address2${a.phone.trim() ? ` (the phone field already has ${a.phone}, so this is just a second number)` : " and put it in phone"}`,
    );
  else if (address1Only && a.address2.trim()) out.push(`address2 "${a.address2}" is NOT read by the courier integration: its content must move into address1 (without repeating what address1 already has)`);
  const nums1 = a.address1.match(/\d+/g) ?? [];
  const nums2 = a.address2.match(/\d+/g) ?? [];
  if (nums2.length && nums2.every((n) => nums1.some((m) => Number(m) === Number(n)))) out.push(`address2 only repeats number(s) already in address1 (${nums2.join(", ")})`);
  const cc = a.countryCode.toUpperCase();
  if (!a.address1.trim()) out.push("address1 is empty");
  if (!a.city.trim()) out.push("city is empty");
  if (!a.zip.trim()) out.push("zip is empty");
  else if (ZIP[cc] && !ZIP[cc][0].test(a.zip.trim())) out.push(`zip "${a.zip}" doesn't look like a ${cc} postcode (${ZIP[cc][1]})`);
  if (cc === "GR" && !/^unnamed road\b/i.test(a.address1.trim()) && !/\d/.test(a.address1 + " " + a.address2))
    out.push("Greek address with no street number: apply the <greece> rules (small place → \"Unnamed road, …\"; big town → problem, ask the customer)");
  else if (cc !== "GR" && a.address1.trim() && !/\d/.test(a.address1 + " " + a.address2) && !/(офис|office|econt|еконт|speedy|спиди|box|автомат|paczkomat|packeta|zásielkovňa|foxpost|box now)/i.test(a.address1 + a.address2 + a.company))
    out.push("no house/building number anywhere in the street lines");
  if (/\d{4,}/.test(a.city)) out.push("city contains a number (postcode in the city field?)");
  // A house number like 435342 is suspicious; a postcode or phone may have landed in the street line.
  const street = a.address1.replace(new RegExp(`\\b${a.zip.replace(/\s/g, "\\s?")}\\b`), "");
  for (const n of street.match(/\d+/g) ?? [])
    if (n.length >= 5 || Number(n) > 2000) out.push(`house number "${n}" in address1 looks suspicious (too big: a postcode, phone or typo?)`);
  const digits = a.phone.replace(/\D/g, "");
  const phoneBad = phoneTrouble(a.phone, cc);
  if (phoneBad) out.push(`PHONE PROBLEM (report it, level "problem"): ${phoneBad}`);
  else if (digits && DIAL[cc] && !a.phone.trim().startsWith("+") && !digits.startsWith("00"))
    out.push(`phone "${a.phone}" has no country code (+${DIAL[cc]}): just add it in suggested, NO issue for it`);
  const name = `${a.firstName} ${a.lastName}`.trim();
  const nameBad = nameTrouble(a.firstName, a.lastName);
  if (nameBad) out.push(`NAME PROBLEM (report it, level "problem"): ${nameBad}`);
  else if (name && (name === name.toLowerCase() || (name === name.toUpperCase() && name.length > 3))) out.push("name is all lower or upper case: just fix it in suggested, NO issue for it");
  if (a.address2.trim() && a.address2.trim().toLowerCase() === a.address1.trim().toLowerCase()) out.push("address2 repeats address1");
  if (/\b(\d+)\s*[/,-]\s*\1\b/.test(a.address1)) out.push(`address1 "${a.address1}" has the same number twice: check whether it's house/apartment or a typo`);
  return out;
}

/* ───────────── Claude ───────────── */

const FieldEnum = z.enum(["firstName", "lastName", "company", "address1", "address2", "city", "zip", "province", "provinceCode", "countryCode", "phone", "other"]);
const Suggested = z.object({
  firstName: z.string(),
  lastName: z.string(),
  company: z.string(),
  address1: z.string(),
  address2: z.string(),
  city: z.string(),
  zip: z.string(),
  province: z.string(),
  provinceCode: z.string(),
  countryCode: z.string(),
  phone: z.string(),
});
const Verdict = z.object({
  results: z.array(
    z.object({
      index: z.number().int(),
      ok: z.boolean(),
      issues: z.array(z.object({ field: FieldEnum, level: z.enum(["problem", "format"]), problem: z.string() })),
      checks: z.array(z.object({ field: FieldEnum, ok: z.boolean(), note: z.string() })),
      suggested: Suggested.nullable(),
      confidence: z.enum(["high", "medium", "low"]),
    }),
  ),
});

const LINES_SPLIT = "- address1: street + number (or a courier office / locker with its name or number). address2: building, entrance, floor, apartment, other details. Move parts to where they belong.";
const LINES_ONE =
  "- The courier integration IGNORES address2: everything the courier needs must be in address1 — street, number, and building / entrance / floor / apartment (e.g. \"Via Roma 12, int. 5\", \"ж.к. Люлин бл. 412, вх. А, ет. 3, ап. 7\", \"ul. Długa 5/12\"). In every suggestion address2 must be EMPTY: merge what it said into address1 (once). A non-empty address2 is always an issue (level \"problem\": the courier won't see it), unless it only repeats address1 — then just empty it (level \"format\").";

const SYSTEM_TEXT = `You are Мапи, the address checker of an online clothing business that ships cash-on-delivery parcels by courier in Bulgaria, Greece, Czechia, Slovakia, Poland, Hungary, Croatia, Lithuania, Italy and nearby countries. Each order below is confirmed and about to go to the warehouse. Your job: find addresses a courier would struggle with, and propose a clean, courier-ready version.

For each <order>, decide:
- ok: true when a courier can deliver it as it is (small cosmetic things alone do not make it not ok).
- Everything you write for the team (problems, check notes) is plain Bulgarian in Cyrillic only: no Latin letters inside Bulgarian words, and say "Адрес 1", "Адрес 2", "пощенски код", not address1/address2/zip.
- issues: each real problem, with the field and a short explanation IN BULGARIAN for the team (e.g. "Липсва номер на улицата", "Пощенският код 1000 е за София, а градът е Пловдив"). level "problem" = a courier may fail or call; "format" = only formatting/cleanliness. Empty when there's nothing.
- suggested: the whole address, fixed, whenever there is any issue (null when there is none). Keep every field you didn't need to change exactly as it was.
- confidence: how sure you are that the suggestion is right.
- checks: ALWAYS, also when everything is fine: what you actually verified, 3–6 short items IN BULGARIAN, one per thing (name, street + number, postcode ↔ city/province, phone, address lines, office/locker…), each with ok true/false. Be concrete and honest: "95042 е пощенският код на Grammichele (CT)" only when you know it; otherwise "Пощенският код е 5 цифри, както трябва за Италия; съвпадението с града не мога да потвърдя със сигурност". The team relies on this as proof the address was really checked.

How to fix:
- Never invent facts. Only fix what the address itself shows (a postcode written in the city field, a street number in address2, a typo in a well-known city, a missing country code on the phone). If a needed piece is missing (no street number at all), report it and leave the field as is: the team will ask the customer.
- Keep the customer's language and script (Cyrillic stays Cyrillic, Greek stays Greek). Fix capitalization (Title Case for names, cities and streets; keep abbreviations like "ж.к.", "бл.", "ул.", "ul.", "οδ.").
{ADDRESS_LINES}
- Never repeat a piece: if a number or word already appears in address1, don't add it again (e.g. address1 "Via Carlo Marx 07/07" + address2 "07" → the "07" in address2 is only a repeat). Remove stray punctuation.
- zip in the country's own format; it must fit the city when you know the city's postcodes for sure (if not sure, don't flag it).
- city: just the town name, no postcode or district number.
- phone: international format with the country's code, e.g. +359 88 123 4567 → "+359881234567" (no spaces). A local number starting with 0 drops the 0 after the code.
- Bulgaria: courier offices ("офис Еконт …", "Спиди офис …", "автомат") are valid without a street number. Residential complexes "ж.к." need "бл." (block) and ideally "вх.", "ет.", "ап.".
- Greece (country GR): follow <greece> below; it overrides the general rules for Greek orders.
- Greece, Czechia, Slovakia: 5-digit postcodes, written "NNN NN" in Czechia/Slovakia and "NNN NN" or "NNNNN" in Greece.
- Poland "NN-NNN". Lithuania "LT-NNNNN" or 5 digits.

The <rule_hints> come from simple automatic checks: usually right, but use judgment.
Names and phones: the team does NOT want to see them unless something is really wrong. Fix casing and add a missing country code silently in suggested, with NO issue. Add an issue (level "problem") for a name ONLY when it can't be a real person's name: an object or phrase instead of a name (e.g. "Сив телевизор"), keyboard mash (e.g. "Adekndakjw Sdnakwjdka"), only initials ("A A"), digits, an obvious fake. Add an issue (level "problem") for a phone ONLY for a wrong country code (another country's) or the wrong number of digits for the country, or when it's missing. Foreign-looking but real names (Arabic, Armenian, Polish…) are fine.
<openstreetmap> says whether the street was found in that town in OpenStreetMap. The team cares that the STREET exists in the town; the house number only has to look plausible (not "435342"). If the street was NOT found, think whether it is misspelled or uses another name form (e.g. "Via Karl Marx" for "Via Carlo Marx", a missing or extra type word, a wrong letter, an accent) and, only if you are confident, suggest the right name in address1; otherwise add an issue (level "format") that the street wasn't found and should be checked. Don't add a check item about OpenStreetMap yourself: the app adds it. It also gives the postcode OpenStreetMap has for the building (or, if the building isn't mapped, the postcodes along the street). Don't judge whether the postcode belongs to the address yourself, and never say it "matches" the street: the app compares it with OpenStreetMap and fixes it. Only fix the postcode's FORMAT (e.g. "00950" → "00-950").
<greece>
Greek addresses (country GR) often have no street or house number. The team's rules:
1. Street + number + town + postcode present → fine as usual (only clean up).
2. No street and no number, and the place the customer lives in is a SMALL village or small town (under about 8,000 people) → courier-ready as "Unnamed road" + the place. Write in address1: "Unnamed road, <small place>, <big city>" when the customer named a small place (often in address1/address2) and a big city in the city field (the big city only says the village is near it; they don't live in the big city). When the city field itself is the small place, write "Unnamed road, <small place>". Keep the city field as the customer wrote it. Keep the place names in the customer's script (Greek stays Greek, Latin stays Latin); "Unnamed road" is always in English. This is NOT a problem: add an issue with level "format" only (e.g. "Няма улица и номер: селото Μαλεσίνα е малко, затова е „Unnamed road, Μαλεσίνα, Λαμία“"), confidence by how sure you are the place is small.
3. No street or no number, and the customer lives in a BIG town or city (about 8,000 people or more, e.g. Αθήνα, Θεσσαλονίκη, Πάτρα, Ηράκλειο, Λάρισα, Βόλος, Ιωάννινα, Χανιά, Ρόδος, Καλαμάτα, Κατερίνη, and also suburbs and towns like Κερατέα or Μαρκόπουλο that have 8,000+ people) → the address is incomplete: "Unnamed road" is NOT allowed there. Issue level "problem": "Голям град без улица/номер: адресът е непълен, трябва да се пише на клиента". Don't invent a street; leave address1 as it is (only clean up).
Judge small vs big with your knowledge of Greek places; when you really can't tell, treat it as big (problem) and say you're not sure.
4. Floor, apartment and any remark that is not part of the street address — e.g. "2ος όροφος"/"2 ΟΡΟΦΟΣ" (2nd floor), "διαμέρισμα 5", "κατάστημα"/"магазин" (shop), "ισόγειο"/"партер" (ground floor), "καλέστε μετά τις 12"/"звъннете след 12", a landmark, opening hours — goes in round brackets at the END of address1, in the customer's words: "Unnamed road, Μαλεσίνα, Λαμία (κατάστημα, καλέστε μετά τις 12)" or "Οδός Αθηνάς 12 (ισόγειο)", "Χρυσοστόμου Σμύρνης 81 (2ος όροφος)". Never put them after a comma in the street part.
5. When <openstreetmap> says the street was NOT FOUND for a Greek order, address1 may simply be a village or area name, not a street: apply rules 2–3 instead of reporting a missing street.
</greece>
Follow the team's past decisions in <lessons>: they show how the team wants addresses formatted and what they consider fine. When a lesson conflicts with these instructions, the lesson wins.`;
const systemFor = (address1Only: boolean) => SYSTEM_TEXT.replace("{ADDRESS_LINES}", address1Only ? LINES_ONE : LINES_SPLIT);

type Lesson = { countryCode: string | null; original: AddressFields; suggested: AddressFields | null; final: AddressFields | null; status: AddressCheckStatus; note: string | null; manual: boolean };

const fmt = (a: AddressFields) =>
  FIELDS.filter((f) => a[f])
    .map((f) => `${f}: ${a[f]}`)
    .join(" | ");

function lessonText(l: Lesson) {
  const changes = (a: AddressFields, b: AddressFields | null) =>
    b
      ? FIELDS.filter((f) => (a[f] ?? "") !== (b[f] ?? ""))
          .map((f) => `${f} "${a[f]}" → "${b[f]}"`)
          .join("; ") || "no change"
      : "none";
  const what =
    l.manual && l.status === "applied" && !l.suggested
      ? `The team fixed this address by hand (Мапи hadn't suggested anything): ${changes(l.original, l.final)}.`
      : l.status === "dismissed"
      ? "The team said the address was FINE as it was (Мапи's suggestion was not wanted)."
      : l.suggested && l.final && hashOf(l.suggested) === hashOf(l.final)
        ? "The team applied Мапи's suggestion as it was."
        : `The team changed Мапи's suggestion before applying. Мапи had: ${changes(l.original, l.suggested)}. The team wrote: ${changes(l.original, l.final)}.`;
  return `<lesson country="${l.countryCode ?? ""}">\nOriginal: ${fmt(l.original)}\n${what}${l.note ? `\nTeam's note: ${l.note}` : ""}\n</lesson>`;
}

/** The team's latest decisions, the same country's first. */
async function lessons(test: boolean, countries: string[]) {
  const rows = await db
    .select({ countryCode: addressChecks.countryCode, original: addressChecks.original, suggested: addressChecks.suggested, final: addressChecks.final, status: addressChecks.status, note: addressChecks.note, manual: addressChecks.manual })
    .from(addressChecks)
    .where(and(eq(addressChecks.test, test), inArray(addressChecks.status, ["applied", "dismissed"]), isNotNull(addressChecks.decidedAt)))
    .orderBy(desc(addressChecks.decidedAt))
    .limit(200);
  // Decisions that teach something: a changed suggestion, a "fine as is", or a note.
  // "Fine" by hand on an order Мапи never questioned teaches nothing.
  const useful = rows.filter((r) => !(r.manual && r.status === "dismissed" && !r.suggested));
  const telling = useful.filter((r) => r.status === "dismissed" || r.note || !r.suggested || !r.final || hashOf(r.suggested) !== hashOf(r.final));
  const plain = useful.filter((r) => !telling.includes(r));
  const pick = [...telling.filter((r) => countries.includes(r.countryCode ?? "")), ...telling, ...plain.slice(0, 5)];
  return [...new Set(pick)].slice(0, 30);
}

export type ToCheck = {
  shopId: string | null;
  storeId: string | null;
  shopName: string;
  orderId: string;
  orderName: string;
  orderUrl: string | null;
  orderedAt: Date | null;
  customerName: string;
  address: AddressFields | null;
};

type Checked = { status: AddressCheckStatus; issues: AddressIssue[]; checks: AddressCheckItem[]; suggested: AddressFields | null; confidence: "high" | "medium" | "low" | null; error?: string };

export async function judge(items: ToCheck[], test: boolean, settings: MapchoSettings): Promise<Checked[]> {
  const out: Checked[] = items.map(() => ({ status: "failed", issues: [], checks: [], suggested: null, confidence: null }));
  const withAddress = items.map((it, i) => [it, i] as const).filter(([it]) => it.address);
  for (const [it, i] of items.map((it, i) => [it, i] as const)) {
    if (!it.address) out[i] = { status: "issue", issues: [{ field: "other", level: "problem", problem: "Поръчката няма адрес за доставка." }], checks: [], suggested: null, confidence: "high" };
  }
  if (!withAddress.length) return out;
  const ai = await getAi();
  if (!ai) {
    for (const [, i] of withAddress) out[i].error = "Claude не е свързан (Настройки → Интеграции).";
    return out;
  }
  const learned = await lessons(test, [...new Set(withAddress.map(([it]) => it.address!.countryCode))]);
  const system: { type: "text"; text: string; cache_control?: { type: "ephemeral" } }[] = [{ type: "text", text: systemFor(settings.address1Only), cache_control: { type: "ephemeral" } }];
  if (learned.length) system.push({ type: "text", text: `<lessons>\n${learned.map(lessonText).join("\n")}\n</lessons>` });

  // Streets in OpenStreetMap, one request a second (cached per street and town).
  const streets = new Map<number, StreetResult>();
  for (const [it, i] of withAddress) {
    const a = it.address!;
    const name = streetOf(a.address1);
    if (name) streets.set(i, await lookupStreet(name, a.city, a.countryCode, a.zip));
  }
  // The postcode for this street (and building, when known), also from OpenStreetMap.
  const zips = new Map<number, PostcodeResult>();
  for (const [it, i] of withAddress) {
    const a = it.address!;
    // Greek postcodes are checked by Claude on the web (ELTA), not compared with OpenStreetMap.
    if (streets.get(i)?.found && !deepCountry(a.countryCode)) zips.set(i, await postcodeFor(a.address1, a.city, a.countryCode));
  }
  const zipLine = (z: PostcodeResult | undefined) =>
    !z ? "unknown" : z.exact ? `this building's postcode is ${z.exact}` : z.street.length ? `the building isn't mapped; postcodes along this street: ${z.street.slice(0, 12).join(", ")}` : "unknown";
  const osmLine = (r: StreetResult | undefined, a: AddressFields) =>
    r === undefined
      ? "not looked up (courier office / locker, or no street name)"
      : r === null
        ? "the lookup failed this time"
        : r.found
          ? `street "${r.street}" FOUND in ${a.city} as "${r.road}"${r.place && norm(r.place) !== norm(a.city) ? ` (OpenStreetMap places it in ${r.place})` : ""}`
          : `street "${r.street}" NOT FOUND in ${a.city}`;

  const deep = (x: (typeof withAddress)[number]) => deepCountry(x[0].address!.countryCode);
  const batches = [
    ...chunk(withAddress.filter((x) => !deep(x)), BATCH).map((b) => ({ batch: b, research: false })),
    ...chunk(withAddress.filter(deep), DEEP_BATCH).map((b) => ({ batch: b, research: true })),
  ];
  for (const { batch, research } of batches) {
    try {
      const messages: Anthropic.MessageParam[] = [
        {
          role: "user",
          content: batch
            .map(([it], k) => {
              const hints = ruleHints(it.address!, settings.address1Only);
              return `<order index="${k}" store="${it.shopName}" country="${it.address!.countryCode}"${research ? ' research="on"' : ""}>\n${FIELDS.map((f) => `${f}: ${it.address![f]}`).join("\n")}\n<rule_hints>${hints.join("; ") || "none"}</rule_hints>\n<openstreetmap>${osmLine(streets.get(batch[k][1]), it.address!)}; postcode: ${research ? "check it yourself on the web" : zipLine(zips.get(batch[k][1]))}</openstreetmap>\n</order>`;
            })
            .join("\n\n"),
        },
      ];
      const ask = () =>
        ai.client.messages.parse({
          model: research ? DEEP_MODEL : ai.fastModel,
          // Adaptive thinking (and, with research, search results) count here too: a cut-off answer fails the whole batch.
          max_tokens: research ? 20000 : 16000, // above ~21k the SDK wants streaming
          output_config: { effort: research ? "medium" : "low", format: zodOutputFormat(Verdict) },
          system: research ? [...system, { type: "text" as const, text: DEEP_TEXT }] : system,
          ...(research
            ? { tools: [{ type: "web_search_20260318" as const, name: "web_search" as const, max_uses: 4 * batch.length }] }
            : {}),
          messages,
        });
      let res = await ask();
      logUsage("address", res);
      // A long search turn can pause: send it back as it is and let it go on.
      for (let n = 0; res.stop_reason === "pause_turn" && n < 4; n++) {
        messages.push({ role: "assistant", content: res.content as Anthropic.ContentBlockParam[] });
        res = await ask();
        logUsage("address", res);
      }
      if (res.stop_reason === "refusal") throw new Error("Claude отказа да провери тези адреси.");
      if (res.stop_reason === "max_tokens") throw new Error("Отговорът на Claude беше отрязан (твърде дълъг).");
      for (const r of res.parsed_output?.results ?? []) {
        const entry = batch[r.index];
        if (!entry) continue;
        const [it, i] = entry;
        // Names and phones only when really wrong: small fixes (casing, +39) stay in the suggestion, silently.
        const quiet = (f: string) => f === "firstName" || f === "lastName" || f === "phone";
        const issues: AddressIssue[] = r.issues
          .filter((x) => !(quiet(x.field) && x.level === "format"))
          .map((x) => ({ field: x.field, level: x.level, problem: cleanText(x.problem).slice(0, 240) }));
        // A suggestion equal to the address isn't one.
        let fix = r.suggested ? { ...it.address!, ...r.suggested, countryCode: it.address!.countryCode } : null;
        // A phone number in address2 is no part of the address: it never goes into address1 (only into an empty phone field).
        const phone2 = phoneOnly(it.address!.address2);
        if (phone2) {
          const digits = phone2.replace(/\D/g, "");
          const base = fix ?? it.address!;
          const address1 = base.address1
            .replace(new RegExp(`[,;\\s]*\\+?${digits.split("").join("[\\s\\-/().]*")}`), "")
            .replace(/[,;\s]+$/, "")
            .trim();
          fix = { ...base, address1, address2: "", phone: base.phone.trim() || phone2 };
          for (let k = issues.length - 1; k >= 0; k--) if (issues[k].problem.replace(/\D/g, "").includes(digits)) issues.splice(k, 1);
          issues.unshift({
            field: "address2",
            level: "format",
            problem: it.address!.phone.trim()
              ? `Адрес 2 е само телефон (${phone2}), а не част от адреса: махнат е. Телефонът на поръчката си остава ${it.address!.phone}.`
              : `Адрес 2 е само телефон (${phone2}): преместен е в полето Телефон.`,
          });
        }
        // The integration reads only address1: never suggest keeping anything in address2.
        if (fix && settings.address1Only && fix.address2.trim()) fix = { ...fix, address1: `${fix.address1}, ${fix.address2}`.replace(/^, /, ""), address2: "" };
        const suggested = fix && hashOf(fix) !== hashOf(it.address!) ? fix : null;
        const checks: AddressCheckItem[] = r.checks.map((c) => ({ field: c.field, ok: c.ok, note: cleanText(c.note).slice(0, 200) }));
        // The street check, from OpenStreetMap itself (not Claude's words).
        const st = streets.get(i);
        // With research, a street OpenStreetMap doesn't know isn't shown as a failure: Claude's web check says more.
        if (st && !(research && !st.found)) {
          checks.unshift(
            st.found
              ? { field: "address1", ok: true, note: `Улицата „${st.road}“ съществува в ${it.address!.city} (OpenStreetMap)` }
              : { field: "address1", ok: false, note: `Не намерих улица „${st.street}“ в ${it.address!.city} в OpenStreetMap` },
          );
          // A suggested other street name: is that one there?
          const newName = suggested ? streetOf(suggested.address1) : null;
          if (!st.found && newName && norm(newName) !== norm(st.street)) {
            const again = await lookupStreet(newName, suggested!.city, suggested!.countryCode, suggested!.zip);
            if (again) checks.splice(1, 0, again.found ? { field: "address1", ok: true, note: `Предложената улица „${again.road}“ съществува в ${suggested!.city} (OpenStreetMap)` } : { field: "address1", ok: false, note: `И предложената улица „${newName}“ не е в OpenStreetMap` });
          }
          // With research Claude checked the street on the web itself: its own issue (or none) stands.
          if (!st.found && !research && !issues.some((x) => x.field === "address1"))
            issues.push({ field: "address1", level: "format", problem: `Не намерих улица „${st.street}“ в ${it.address!.city} (OpenStreetMap): провери как е изписана.` });
        }
        // The postcode against OpenStreetMap: the building's own when known, else the street's.
        let fixed = suggested;
        const z = zips.get(i);
        const zipNow = (fixed ?? it.address!).zip.trim();
        if (z && zipNow) {
          const where = `${(fixed ?? it.address!).address1}`;
          if (z.exact && sameZip(z.exact, zipNow)) checks.splice(1, 0, { field: "zip", ok: true, note: `${z.exact} е точният пощенски код за ${where} (OpenStreetMap)` });
          else if (z.exact) {
            checks.splice(1, 0, { field: "zip", ok: false, note: `За ${where} OpenStreetMap дава код ${z.exact}, а не ${zipNow}` });
            // OpenStreetMap's answer replaces Claude's own words on the postcode (e.g. "just add a dash").
            for (let n = issues.length - 1; n >= 0; n--) if (issues[n].field === "zip") issues.splice(n, 1);
            for (let n = checks.length - 1; n >= 2; n--) if (checks[n].field === "zip") checks.splice(n, 1);
            issues.unshift({ field: "zip", level: "problem", problem: `Пощенският код ${it.address!.zip.trim() || zipNow} не е на този адрес: за ${where} OpenStreetMap дава ${z.exact}.` });
            fixed = { ...(fixed ?? it.address!), zip: z.exact };
          } else if (z.street.some((c) => sameZip(c, zipNow)))
            checks.splice(1, 0, { field: "zip", ok: true, note: `${zipNow} е от пощенските кодове на тази улица; точната сграда я няма в OpenStreetMap` });
          else if (z.street.length) {
            checks.splice(1, 0, { field: "zip", ok: false, note: `${zipNow} не е сред кодовете на тази улица в OpenStreetMap (${z.street.slice(0, 4).join(", ")}…)` });
            issues.push({ field: "zip", level: "format", problem: `Пощенският код ${zipNow} не е сред кодовете на тази улица в OpenStreetMap: провери го в Google.` });
          }
        }
        out[i] = { status: r.ok && !issues.length && !fixed ? "ok" : issues.length || fixed ? "issue" : "ok", issues, checks, suggested: fixed, confidence: r.confidence };
      }
    } catch (e) {
      for (const [, i] of batch) out[i].error = e instanceof Error ? e.message.slice(0, 300) : "Claude не отговори.";
    }
  }
  return out;
}

/* ───────────── Scan ───────────── */

const ORDERS = `query($q: String!, $cursor: String) {
  orders(first: 50, after: $cursor, query: $q, sortKey: CREATED_AT, reverse: true) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id name legacyResourceId createdAt tags cancelledAt displayFulfillmentStatus
      customer { firstName lastName }
      shippingAddress { firstName lastName company address1 address2 city zip province provinceCode countryCodeV2 phone }
    }
  }
}`;
type OrderNode = {
  id: string;
  name: string;
  legacyResourceId: string;
  createdAt: string;
  tags: string[];
  cancelledAt: string | null;
  displayFulfillmentStatus: string;
  customer: { firstName: string | null; lastName: string | null } | null;
  shippingAddress: ShopAddress | null;
};

const hasTag = (tags: string[], tag: string) => tags.some((t) => t.trim().toLowerCase() === tag.trim().toLowerCase());

async function confirmedOrders(s: MapchoSettings): Promise<{ found: ToCheck[]; scanned: string[] }> {
  const scanned: string[] = [];
  const shops = await db.select({ shop: shopifyShops, storeName: stores.name }).from(shopifyShops).leftJoin(stores, eq(stores.id, shopifyShops.storeId));
  const out: ToCheck[] = [];
  for (const { shop, storeName } of shops) {
    if (s.excludedShops.includes(shop.id)) continue;
    try {
      let cursor: string | null = null;
      for (let p = 0; p < PAGES; p++) {
        const d: { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: OrderNode[] } } = await shopifyQuery(shop, ORDERS, {
          q: `tag:${JSON.stringify(s.tag)} fulfillment_status:unfulfilled status:open`,
          cursor,
        });
        for (const o of d.orders.nodes) {
          if (o.cancelledAt || !hasTag(o.tags, s.tag) || o.displayFulfillmentStatus !== "UNFULFILLED") continue;
          const a = o.shippingAddress ? toFields(o.shippingAddress) : null;
          out.push({
            shopId: shop.id,
            storeId: shop.storeId,
            shopName: storeName ?? shop.name,
            orderId: o.id,
            orderName: o.name,
            orderUrl: adminOrderUrl(shop.shopDomain, o.legacyResourceId),
            orderedAt: new Date(o.createdAt),
            customerName: (a ? `${a.firstName} ${a.lastName}` : `${o.customer?.firstName ?? ""} ${o.customer?.lastName ?? ""}`).trim() || o.name,
            address: a,
          });
        }
        if (!d.orders.pageInfo.hasNextPage) break;
        cursor = d.orders.pageInfo.endCursor;
      }
      scanned.push(shop.id);
    } catch (e) {
      console.error(`[mapcho] ${shop.name}:`, e instanceof Error ? e.message : e);
    }
  }
  return { found: out, scanned };
}

/** Checks the orders whose address is new or changed since the last check. */
async function checkAll(found: ToCheck[], test: boolean, settings: MapchoSettings) {
  const known = found.length
    ? await db
        .select({ orderId: addressChecks.orderId, addressHash: addressChecks.addressHash, status: addressChecks.status })
        .from(addressChecks)
        .where(inArray(
          addressChecks.orderId,
          found.map((f) => f.orderId),
        ))
    : [];
  const byOrder = new Map(known.map((k) => [k.orderId, k]));
  const todo = found.filter((f) => {
    const k = byOrder.get(f.orderId);
    if (!k) return true;
    if (k.status === "failed") return true;
    return f.address ? hashOf(f.address) !== k.addressHash : false;
  });
  const verdicts = await judge(todo, test, settings);
  let issues = 0;
  for (const [i, it] of todo.entries()) {
    const v = verdicts[i];
    if (v.status === "issue") issues++;
    const row = {
      test,
      shopId: it.shopId,
      storeId: it.storeId,
      shopName: it.shopName,
      orderId: it.orderId,
      orderName: it.orderName,
      orderUrl: it.orderUrl,
      orderedAt: it.orderedAt,
      customerName: it.customerName,
      countryCode: it.address?.countryCode || null,
      original: it.address ?? toFields({} as ShopAddress),
      addressHash: it.address ? hashOf(it.address) : "none",
      status: v.error ? ("failed" as const) : v.status,
      issues: v.issues,
      checks: v.checks,
      suggested: v.suggested,
      confidence: v.confidence,
      final: null,
      note: null,
      manual: false,
      error: v.error ?? null,
      checkedAt: new Date(),
      decidedAt: null,
    };
    await db.insert(addressChecks).values(row).onConflictDoUpdate({ target: addressChecks.orderId, set: row });
  }
  return { checked: todo.length, issues };
}

let scanning: Promise<unknown> | null = null;
export const isMapchoScanning = () => !!scanning;

export async function scanAddresses(): Promise<{ orders: number; checked: number; issues: number }> {
  const test = await isTestMode();
  const settings = await mapchoSettings();
  const { found, scanned } = test ? { found: testOrders(), scanned: [] as string[] } : await confirmedOrders(settings);
  const r = await checkAll(found, test, settings);
  // Orders that left the list (shipped, cancelled, tag removed) in a shop read just now: nothing to decide anymore.
  if (scanned.length) {
    const still = found.map((f) => f.orderId);
    await db
      .update(addressChecks)
      .set({ status: "gone" })
      .where(
        and(
          eq(addressChecks.test, false),
          inArray(addressChecks.shopId, scanned),
          inArray(addressChecks.status, ["ok", "issue", "failed"]),
          still.length ? sql`${addressChecks.orderId} not in (${sql.join(still.map((x) => sql`${x}`), sql`, `)})` : sql`true`,
        ),
      );
  }
  const value = { at: new Date().toISOString(), orders: found.length, ...r };
  const key = test ? `${SCAN_KEY}_test` : SCAN_KEY;
  await db.insert(syncState).values({ key, value }).onConflictDoUpdate({ target: syncState.key, set: { value } });
  return value;
}

/** Runs a scan now unless one is running; waits for it. `fresh`: checks again every address nobody decided on yet (after a rule change). */
export async function scanAddressesNow(fresh = false) {
  if (scanning) await scanning;
  if (fresh)
    await db
      .update(addressChecks)
      .set({ addressHash: "stale" })
      .where(and(eq(addressChecks.test, await isTestMode()), inArray(addressChecks.status, ["ok", "issue", "failed"])));
  const run = scanAddresses();
  scanning = run.finally(() => (scanning = null));
  return run;
}

/** Called from the app's health ping: scans when the last scan is older than the set interval. */
export async function maybeScanAddresses() {
  if (scanning) return;
  if (await isTestMode()) return;
  const s = await mapchoSettings();
  if (!s.enabled) return;
  // Claim the run in the database: the app's parts (pages, API routes) don't share memory, so
  // only the ping that moves the time forward scans.
  await db.insert(syncState).values({ key: SCAN_KEY, value: { at: "1970-01-01T00:00:00Z" } }).onConflictDoNothing();
  const claimed = await db.execute(sql`
    update sync_state set value = value || jsonb_build_object('at', now())
    where key = ${SCAN_KEY} and coalesce((value->>'at')::timestamptz, 'epoch') < now() - make_interval(mins => ${s.everyMin})
    returning key`);
  if (!(claimed as unknown as { rows?: unknown[] }).rows?.length && !(Array.isArray(claimed) && claimed.length)) return;
  scanning = scanAddresses()
    .catch((e) => console.error("[mapcho] scan failed:", e))
    .finally(() => (scanning = null));
}

export async function lastAddressScan(test: boolean) {
  const [row] = await db.select({ value: syncState.value }).from(syncState).where(eq(syncState.key, test ? `${SCAN_KEY}_test` : SCAN_KEY));
  return (row?.value as { at: string; orders: number; checked: number; issues: number } | undefined) ?? null;
}

export async function listAddressChecks(test: boolean, excludedShops: string[] = []) {
  const rows = await db
    .select({ check: addressChecks, storeColor: stores.color })
    .from(addressChecks)
    .leftJoin(stores, eq(stores.id, addressChecks.storeId))
    .where(eq(addressChecks.test, test))
    .orderBy(desc(addressChecks.checkedAt))
    .limit(600);
  return rows.filter((r) => !r.check.shopId || !excludedShops.includes(r.check.shopId));
}

/** Shops for the settings page, with how many of their orders wait for a look. */
export async function mapchoShops() {
  const rows = await db
    .select({ id: shopifyShops.id, name: shopifyShops.name, storeName: stores.name, color: stores.color })
    .from(shopifyShops)
    .leftJoin(stores, eq(stores.id, shopifyShops.storeId));
  return rows.map((r) => ({ id: r.id, name: r.storeName ?? r.name, color: r.color })).sort((a, b) => a.name.localeCompare(b.name));
}

/** How many decisions Мапи learns from, and the team's notes. */
export async function mapchoLessons() {
  const rows = await db
    .select({ id: addressChecks.id, orderName: addressChecks.orderName, shopName: addressChecks.shopName, status: addressChecks.status, note: addressChecks.note, decidedAt: addressChecks.decidedAt })
    .from(addressChecks)
    .where(and(eq(addressChecks.test, false), inArray(addressChecks.status, ["applied", "dismissed"])))
    .orderBy(desc(addressChecks.decidedAt))
    .limit(200);
  return { count: rows.length, notes: rows.filter((r) => r.note).slice(0, 30).map((r) => ({ ...r, decidedAt: r.decidedAt?.toISOString() ?? null })) };
}

/** Forgets one lesson's note (the decision itself stays). */
export async function forgetNote(id: string) {
  await db.update(addressChecks).set({ note: null }).where(eq(addressChecks.id, id));
}

/* ───────────── Decisions ───────────── */

type WriteNode = { note: string | null; cancelledAt: string | null; displayFulfillmentStatus: string; shippingAddress: ShopAddress | null };

/** The order as it is now; throws when its address may no longer be changed. */
async function orderForWrite(shop: ShopifyShop, orderId: string): Promise<WriteNode> {
  const d = await shopifyQuery<{ order: WriteNode | null }>(
    shop,
    `query($id: ID!) { order(id: $id) { note cancelledAt displayFulfillmentStatus shippingAddress { firstName lastName company address1 address2 city zip province provinceCode countryCodeV2 phone } } }`,
    { id: orderId },
  );
  const o = d.order;
  if (!o) throw new Error("Поръчката не е намерена в Shopify.");
  if (o.cancelledAt) throw new Error("Поръчката е отказана.");
  if (o.displayFulfillmentStatus !== "UNFULFILLED") throw new Error("Поръчката вече е изпратена към склада: адресът не е сменен.");
  return o;
}

/** Writes the address and the order's note (with a line about the change) in one go. */
async function writeAddress(shop: ShopifyShop, orderId: string, a: AddressFields, note: string) {
  await updateOrder(shop, orderId, {
    note,
    shippingAddress: {
      firstName: a.firstName,
      lastName: a.lastName,
      company: a.company,
      address1: a.address1,
      address2: a.address2,
      city: a.city,
      zip: a.zip,
      provinceCode: a.provinceCode,
      countryCode: a.countryCode,
      phone: a.phone,
    },
  });
}

const stamp = () =>
  new Date().toLocaleString("en-GB", { timeZone: "Europe/Sofia", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const oneLine = (a: AddressFields) =>
  [[a.firstName, a.lastName].filter((x) => x?.trim()).join(" "), a.company, a.address1, a.address2, [a.zip, a.city].filter((x) => x?.trim()).join(" "), a.province, a.countryCode, a.phone]
    .map((x) => x?.trim())
    .filter(Boolean)
    .join(", ") || "empty";
const changeLine = (by: string, from: AddressFields, to: AddressFields) =>
  `[Shipping address changed · ${stamp()} · via Helpdesk (${by})]\nOld: ${oneLine(from)}\nNew: ${oneLine(to)}`;
/** The order's note with one more line at the end (the team's own text stays as it is). */
const withLine = (note: string | null, line: string) => [note?.trim(), line].filter(Boolean).join("\n\n");

export async function applyAddress(id: string, fields: AddressFields, note: string | null) {
  const [row] = await db.select().from(addressChecks).where(eq(addressChecks.id, id));
  if (!row) throw new Error("Проверката не е намерена.");
  if (row.status === "applied") throw new Error("Адресът вече е поправен.");
  const final = { ...fields, countryCode: row.original.countryCode };
  if (!row.test) {
    const [shop] = row.shopId ? await db.select().from(shopifyShops).where(eq(shopifyShops.id, row.shopId)) : [];
    if (!shop) throw new Error("Магазинът вече не е свързан със Shopify.");
    // Write only over the address that was checked, and only before it ships.
    const o = await orderForWrite(shop, row.orderId);
    if (!o.shippingAddress || hashOf(toFields(o.shippingAddress)) !== row.addressHash)
      throw new Error("Адресът в Shopify се е сменил след проверката. Натисни „Провери сега“ и виж пак.");
    await writeAddress(shop, row.orderId, final, withLine(o.note, changeLine("Mapi address check", toFields(o.shippingAddress), final)));
  }
  await db
    .update(addressChecks)
    .set({ status: "applied", final, note: note?.trim().slice(0, 500) || null, decidedAt: new Date(), addressHash: hashOf(final), error: null })
    .where(eq(addressChecks.id, id));
}

export async function dismissAddress(id: string, note: string | null) {
  await db
    .update(addressChecks)
    .set({ status: "dismissed", note: note?.trim().slice(0, 500) || null, decidedAt: new Date() })
    .where(and(eq(addressChecks.id, id), inArray(addressChecks.status, ["issue", "failed", "ok"])));
}

/** Back to "to review" (an undo of "fine as is"). */
export async function reopenAddress(id: string) {
  await db.update(addressChecks).set({ status: "issue", note: null, decidedAt: null }).where(and(eq(addressChecks.id, id), eq(addressChecks.status, "dismissed")));
}

/** Puts the order's first address back in Shopify (an undo of a change made from the app). */
export async function revertAddress(id: string) {
  const [row] = await db.select().from(addressChecks).where(eq(addressChecks.id, id));
  if (!row) throw new Error("Проверката не е намерена.");
  if (row.status !== "applied" || !row.final) throw new Error("Адресът не е сменян от приложението.");
  if (!row.test) {
    const [shop] = row.shopId ? await db.select().from(shopifyShops).where(eq(shopifyShops.id, row.shopId)) : [];
    if (!shop) throw new Error("Магазинът вече не е свързан със Shopify.");
    const o = await orderForWrite(shop, row.orderId);
    if (!o.shippingAddress || hashOf(toFields(o.shippingAddress)) !== hashOf(row.final))
      throw new Error("Адресът в Shopify е сменен и след това: оригиналът не е върнат, за да не изтрием по-новата промяна.");
    const line = `[Shipping address restored to the original · ${stamp()} · via Helpdesk]\nRestored: ${oneLine(row.original)}\nRemoved: ${oneLine(row.final)}`;
    await writeAddress(shop, row.orderId, row.original, withLine(o.note, line));
  }
  await db
    .update(addressChecks)
    .set({ status: "dismissed", manual: true, final: null, note: "Върнат е оригиналният адрес.", decidedAt: new Date(), addressHash: hashOf(row.original), error: null })
    .where(eq(addressChecks.id, id));
  const hit = listCache.get("all");
  if (hit) hit.value = hit.value.map((o) => (o.orderId === row.orderId ? { ...o, address: row.original } : o));
}

/* ───────────── Test mode ───────────── */

const T = (o: Partial<AddressFields>): AddressFields => ({ firstName: "", lastName: "", company: "", address1: "", address2: "", city: "", zip: "", province: "", provinceCode: "", countryCode: "BG", phone: "", ...o });

/** Fake confirmed orders with typical address mistakes: checked for real by Claude, never written anywhere. */
function testOrders(): ToCheck[] {
  const list: [string, AddressFields][] = [
    ["#T1001", T({ firstName: "мария", lastName: "петрова", address1: "жк Люлин бл 412", address2: "", city: "София 1324", zip: "", phone: "0888123456" })],
    ["#T1002", T({ firstName: "Георги", lastName: "Иванов", address1: "ул. Шипка", address2: "15 ет 3 ап 7", city: "Пловдив", zip: "4000", phone: "+359877654321" })],
    ["#T1003", T({ firstName: "Ivana", lastName: "Nováková", address1: "Dlouhá 12", city: "Praha", zip: "11000", countryCode: "CZ", phone: "777123456" })],
    ["#T1004", T({ firstName: "Anna", lastName: "Kowalska", address1: "ul. Marszałkowska 10/5", city: "Warszawa", zip: "00950", countryCode: "PL", phone: "+48601234567" })],
    ["#T1005", T({ firstName: "Νίκος", lastName: "Παπαδόπουλος", address1: "Τσιμισκή 45", city: "Θεσσαλονίκη", zip: "54623", countryCode: "GR", phone: "+306912345678" })],
    ["#T1006", T({ firstName: "Петър", lastName: "Димитров", address1: "Офис Еконт Варна Център", city: "Варна", zip: "9000", phone: "+359899111222" })],
  ];
  return list.map(([name, a]) => ({
    shopId: null,
    storeId: TEST_STORE_ID,
    shopName: "Тест магазин",
    orderId: `test-mapcho-${name}`,
    orderName: name,
    orderUrl: null,
    orderedAt: new Date(),
    customerName: `${a.firstName} ${a.lastName}`,
    address: a,
  }));
}

/* ───────────── The order itself, for the card ───────────── */

export type OrderSummary = {
  total: { amount: string; currencyCode: string };
  financial: string | null;
  gateways: string[];
  shipping: string | null;
  note: string | null;
  customerOrders: number | null;
  items: { title: string; variant: string | null; sku: string | null; quantity: number; price: string; currency: string; image: string | null }[];
};

const SUMMARY = `query($id: ID!) {
  order(id: $id) {
    totalPriceSet { shopMoney { amount currencyCode } }
    displayFinancialStatus paymentGatewayNames note
    shippingLines(first: 1) { nodes { title } }
    customer { numberOfOrders }
    lineItems(first: 30) {
      nodes {
        title variantTitle sku currentQuantity
        image { url(transform: { maxWidth: 96, maxHeight: 96 }) }
        originalUnitPriceSet { shopMoney { amount currencyCode } }
      }
    }
  }
}`;
const summaries = new Map<string, { at: number; value: OrderSummary | null }>();

/** Items, total and payment of a checked order, read from Shopify (kept 5 minutes). Null for test orders. */
export async function orderSummary(checkId: string): Promise<OrderSummary | null> {
  const hit = summaries.get(checkId);
  if (hit && Date.now() - hit.at < 300_000) return hit.value;
  const [row] = await db.select({ shopId: addressChecks.shopId, orderId: addressChecks.orderId, test: addressChecks.test }).from(addressChecks).where(eq(addressChecks.id, checkId));
  if (!row || row.test || !row.shopId) return null;
  const [shop] = await db.select().from(shopifyShops).where(eq(shopifyShops.id, row.shopId));
  if (!shop) return null;
  type Node = {
    totalPriceSet: { shopMoney: { amount: string; currencyCode: string } };
    displayFinancialStatus: string | null;
    paymentGatewayNames: string[];
    note: string | null;
    shippingLines: { nodes: { title: string }[] };
    customer: { numberOfOrders: string } | null;
    lineItems: { nodes: { title: string; variantTitle: string | null; sku: string | null; currentQuantity: number; image: { url: string } | null; originalUnitPriceSet: { shopMoney: { amount: string; currencyCode: string } } }[] };
  };
  const d = await shopifyQuery<{ order: Node | null }>(shop, SUMMARY, { id: row.orderId });
  const o = d.order;
  const value: OrderSummary | null = o && {
    total: o.totalPriceSet.shopMoney,
    financial: o.displayFinancialStatus,
    gateways: o.paymentGatewayNames,
    shipping: o.shippingLines.nodes[0]?.title ?? null,
    note: o.note,
    customerOrders: o.customer ? Number(o.customer.numberOfOrders) : null,
    items: o.lineItems.nodes
      .filter((l) => l.currentQuantity > 0)
      .map((l) => ({
        title: l.title,
        variant: l.variantTitle,
        sku: l.sku,
        quantity: l.currentQuantity,
        price: l.originalUnitPriceSet.shopMoney.amount,
        currency: l.originalUnitPriceSet.shopMoney.currencyCode,
        image: l.image?.url ?? null,
      })),
  };
  summaries.set(checkId, { at: Date.now(), value });
  return value;
}

/* ───────────── The Поръчки page: the team's own work, with or without Мапи ───────────── */

export type ManualOrderItem = {
  shopId: string | null;
  storeId: string | null;
  shopName: string;
  storeColor: string | null;
  orderId: string;
  orderName: string;
  orderUrl: string | null;
  orderedAt: string | null;
  customerName: string;
  address: AddressFields | null;
  /** What Мапи (or the team) last said about this order, if anything. */
  check: { id: string; status: AddressCheckStatus; manual: boolean; issues: AddressIssue[]; suggested: AddressFields | null; final: AddressFields | null; original: AddressFields; note: string | null; decidedAt: string | null } | null;
};

const listCache = new Map<string, { at: number; value: ToCheck[] }>();
/** Confirmed, unfulfilled orders of every shop (even ones Мапи leaves out), read from Shopify; kept a minute. */
async function ordersForTeam(test: boolean, fresh: boolean): Promise<ToCheck[]> {
  if (test) return testOrders();
  const hit = listCache.get("all");
  if (!fresh && hit && Date.now() - hit.at < 60_000) return hit.value;
  const s = await mapchoSettings();
  const { found } = await confirmedOrders({ ...s, excludedShops: [] });
  listCache.set("all", { at: Date.now(), value: found });
  return found;
}

export async function listOrdersForTeam(fresh = false): Promise<{ orders: ManualOrderItem[]; shops: { id: string; name: string; color: string | null }[] }> {
  const test = await isTestMode();
  const found = await ordersForTeam(test, fresh);
  const checks = found.length ? await db.select().from(addressChecks).where(inArray(addressChecks.orderId, found.map((f) => f.orderId))) : [];
  const byOrder = new Map(checks.map((c) => [c.orderId, c]));
  const colors = new Map((await db.select({ id: stores.id, color: stores.color }).from(stores)).map((r) => [r.id, r.color]));
  const orders = found
    .map((f): ManualOrderItem => {
      const c = byOrder.get(f.orderId);
      return {
        shopId: f.shopId,
        storeId: f.storeId,
        shopName: f.shopName,
        storeColor: f.storeId ? (colors.get(f.storeId) ?? null) : null,
        orderId: f.orderId,
        orderName: f.orderName,
        orderUrl: f.orderUrl,
        orderedAt: f.orderedAt?.toISOString() ?? null,
        customerName: f.customerName,
        address: f.address,
        check: c
          ? { id: c.id, status: c.status, manual: c.manual, issues: c.issues, suggested: c.suggested, final: c.final, original: c.original, note: c.note, decidedAt: c.decidedAt?.toISOString() ?? null }
          : null,
      };
    })
    .sort((a, b) => (b.orderedAt ?? "").localeCompare(a.orderedAt ?? ""));
  const shops = test
    ? [{ id: TEST_STORE_ID, name: "Тест магазин", color: colors.get(TEST_STORE_ID) ?? null }]
    : (await mapchoShops()).map((x) => ({ id: x.id, name: x.name, color: x.color }));
  return { orders, shops };
}

/** The team writes an address by hand (or says it's fine): checked against Shopify as it is now, then saved like a decision. */
export async function decideByHand(orderId: string, fields: AddressFields | null, note: string | null) {
  const test = await isTestMode();
  const it = (await ordersForTeam(test, false)).find((o) => o.orderId === orderId) ?? (await ordersForTeam(test, true)).find((o) => o.orderId === orderId);
  if (!it) throw new Error("Поръчката вече не е в списъка (изпратена, отказана или без таг).");
  const original = it.address ?? toFields({} as ShopAddress);
  const final = fields ? { ...fields, countryCode: original.countryCode } : null;
  if (final && !test) {
    const [shop] = it.shopId ? await db.select().from(shopifyShops).where(eq(shopifyShops.id, it.shopId)) : [];
    if (!shop) throw new Error("Магазинът вече не е свързан със Shopify.");
    const o = await orderForWrite(shop, orderId);
    if (!o.shippingAddress || hashOf(toFields(o.shippingAddress)) !== hashOf(original))
      throw new Error("Адресът в Shopify се е сменил, докато го гледаше. Обнови списъка и виж пак.");
    await writeAddress(shop, orderId, final, withLine(o.note, changeLine("Orders page", original, final)));
  }
  const [prev] = await db.select().from(addressChecks).where(eq(addressChecks.orderId, orderId));
  const now = new Date();
  const decision = {
    status: (final ? "applied" : "dismissed") as AddressCheckStatus,
    final,
    note: note?.trim().slice(0, 500) || null,
    manual: true,
    decidedAt: now,
    error: null,
    // After a write, the stored address is the new one, so the next scan doesn't check it again.
    ...(final ? { addressHash: hashOf(final) } : {}),
  };
  let id = prev?.id;
  if (prev) await db.update(addressChecks).set(decision).where(eq(addressChecks.id, prev.id));
  else
    [{ id }] = await db.insert(addressChecks).values({
      test,
      shopId: it.shopId,
      storeId: it.storeId,
      shopName: it.shopName,
      orderId: it.orderId,
      orderName: it.orderName,
      orderUrl: it.orderUrl,
      orderedAt: it.orderedAt,
      customerName: it.customerName,
      countryCode: original.countryCode || null,
      original,
      addressHash: hashOf(original),
      issues: [],
      checks: [],
      suggested: null,
      confidence: null,
      checkedAt: now,
      ...decision,
    }).returning({ id: addressChecks.id });
  if (final) {
    const hit = listCache.get("all");
    if (hit) hit.value = hit.value.map((o) => (o.orderId === orderId ? { ...o, address: final } : o));
  }
  return { id: id!, original: prev?.original ?? original };
}

/* ───────────── The day: plan, to-dos and log ───────────── */

export type MapiLogEntry = { at: string; kind: "checked_ok" | "checked_issue" | "applied" | "applied_manual" | "dismissed" | "dismissed_manual" | "gone"; orderName: string; shopName: string; customerName: string; text: string };

/** What happened today: Мапи's checks and the team's decisions, newest first. */
export async function mapiLog(test: boolean): Promise<MapiLogEntry[]> {
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  const rows = await db
    .select()
    .from(addressChecks)
    .where(and(eq(addressChecks.test, test), or(gte(addressChecks.checkedAt, since), gte(addressChecks.decidedAt, since))))
    .limit(500);
  const out: MapiLogEntry[] = [];
  for (const r of rows) {
    const base = { orderName: r.orderName, shopName: r.shopName, customerName: r.customerName };
    if (r.decidedAt && r.decidedAt >= since) {
      const kind = r.status === "applied" ? (r.manual ? "applied_manual" : "applied") : r.manual ? "dismissed_manual" : "dismissed";
      const text =
        kind === "applied_manual"
          ? "Ти поправи адреса ръчно"
          : kind === "applied"
            ? r.suggested && r.final && hashOf(r.suggested) === hashOf(r.final)
              ? "Приложи предложението на Мапи"
              : "Приложи предложението на Мапи с твои промени"
            : kind === "dismissed_manual"
              ? "Ти потвърди адреса ръчно"
              : "Каза, че адресът е наред";
      if (r.status === "applied" || r.status === "dismissed") out.push({ at: r.decidedAt.toISOString(), kind, text, ...base });
    }
    if (r.checkedAt >= since && !r.manual) {
      out.push({
        at: r.checkedAt.toISOString(),
        kind: r.status === "gone" ? "gone" : r.issues.length || r.suggested ? "checked_issue" : "checked_ok",
        text: r.status === "gone" ? "Поръчката излезе от списъка" : r.issues.length || r.suggested ? `Мапи намери: ${r.issues[0]?.problem ?? "дребна поправка"}` : "Мапи провери: адресът е наред",
        ...base,
      });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200);
}
