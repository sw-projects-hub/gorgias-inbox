/** The period the delivery statistics show: days in Sofia time, "YYYY-MM-DD", both included. */
export type StatsRange = { from: string; to: string; preset: StatsPreset | null };

export const STATS_PRESETS = [
  { key: "7d", label: "7 дни" },
  { key: "30d", label: "30 дни" },
  { key: "tm", label: "Този месец" },
  { key: "lm", label: "Миналия месец" },
  { key: "3m", label: "3 месеца" },
  { key: "6m", label: "6 месеца" },
] as const;
export type StatsPreset = (typeof STATS_PRESETS)[number]["key"];
export const DEFAULT_PRESET: StatsPreset = "6m";
/** How far back parcels are read from Shopify: the oldest day that can be picked. */
export const STATS_MONTHS = 6;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Today in Sofia, as "YYYY-MM-DD". */
export function sofiaToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia" }).format(now);
}

const asDate = (k: string) => new Date(`${k}T00:00:00Z`);
const key = (d: Date) => d.toISOString().slice(0, 10);
export function addDays(k: string, n: number) {
  const d = asDate(k);
  d.setUTCDate(d.getUTCDate() + n);
  return key(d);
}
export function addMonths(k: string, n: number) {
  const d = asDate(k);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return key(d);
}

/** The oldest day there is data for. */
export const oldestDay = (today: string) => addMonths(today, -STATS_MONTHS);

export function presetRange(p: StatsPreset, today: string): { from: string; to: string } {
  switch (p) {
    case "7d":
      return { from: addDays(today, -6), to: today };
    case "30d":
      return { from: addDays(today, -29), to: today };
    case "tm":
      return { from: `${today.slice(0, 8)}01`, to: today };
    case "lm": {
      const first = `${today.slice(0, 8)}01`;
      return { from: addMonths(first, -1), to: addDays(first, -1) };
    }
    case "3m":
      return { from: addMonths(today, -3), to: today };
    case "6m":
      return { from: oldestDay(today), to: today };
  }
}

/** Reads ?p= or ?from=&to= from the page's address; anything odd falls back to the last 6 months. */
export function parseStatsRange(
  sp: Record<string, string | string[] | undefined>,
  today = sofiaToday(),
): StatsRange {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const p = one(sp.p);
  const from = one(sp.from);
  const to = one(sp.to);
  if (from && to && DAY_RE.test(from) && DAY_RE.test(to)) {
    const lo = oldestDay(today);
    let [a, b] = from <= to ? [from, to] : [to, from];
    if (a < lo) a = lo;
    if (b > today) b = today;
    if (a > b) a = b;
    return { from: a, to: b, preset: null };
  }
  const preset = STATS_PRESETS.some((x) => x.key === p) ? (p as StatsPreset) : DEFAULT_PRESET;
  return { ...presetRange(preset, today), preset };
}

/** "21.06.2026 – 21.12.2026" */
export function rangeText(r: { from: string; to: string }) {
  const f = (k: string) => {
    const [y, m, d] = k.split("-");
    return `${d}.${m}.${y}`;
  };
  return r.from === r.to ? f(r.from) : `${f(r.from)} – ${f(r.to)}`;
}
