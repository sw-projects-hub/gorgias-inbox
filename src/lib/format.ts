import { differenceInMinutes, format, isThisYear, isToday, isYesterday } from "date-fns";
import { bg } from "date-fns/locale";

/** Compact timestamp for lists: 14:32 / вчера / 12 дек / 12.12.2025 */
export function shortTime(d: Date | string) {
  const date = new Date(d);
  if (isToday(date)) return format(date, "HH:mm");
  if (isYesterday(date)) return "вчера";
  if (isThisYear(date)) return format(date, "d MMM", { locale: bg });
  return format(date, "dd.MM.yyyy");
}

export function fullTime(d: Date | string) {
  return format(new Date(d), "d MMMM yyyy, HH:mm", { locale: bg });
}

/** "5 мин", "3 ч", "2 д" – how long someone has been waiting. */
export function waitDuration(d: Date | string) {
  const m = Math.max(0, differenceInMinutes(new Date(), new Date(d)));
  if (m < 60) return `${m} мин`;
  if (m < 60 * 24) return `${Math.floor(m / 60)} ч`;
  return `${Math.floor(m / 1440)} д`;
}

export function initials(name: string) {
  return name
    .replace(/^@/, "")
    .split(/[\s._]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

const AVATAR_COLORS = [
  "bg-rose-500/15 text-rose-700",
  "bg-amber-500/15 text-amber-700",
  "bg-emerald-500/15 text-emerald-700",
  "bg-sky-500/15 text-sky-700",
  "bg-violet-500/15 text-violet-700",
  "bg-fuchsia-500/15 text-fuchsia-700",
  "bg-teal-500/15 text-teal-700",
  "bg-indigo-500/15 text-indigo-700",
];
export function avatarColor(seed: string) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
}

export const money = (v: string | number) =>
  new Intl.NumberFormat("bg-BG", { style: "currency", currency: "EUR" }).format(Number(v));

export function dayLabel(d: Date | string) {
  const date = new Date(d);
  if (isToday(date)) return "Днес";
  if (isYesterday(date)) return "Вчера";
  return format(date, isThisYear(date) ? "EEEE, d MMMM" : "d MMMM yyyy", { locale: bg });
}

/** Waiting longer than our response-time target (4h). */
export const waitingTooLong = (d: Date | string, hours = 4) => Date.now() - new Date(d).getTime() > hours * 3600_000;

/**
 * Compact age for list rows, one format everywhere: "5мин", "23ч", "3д"; past a month the date ("15 окт").
 * Rows are sorted by the same timestamp, so the numbers only grow down the list.
 */
export function ago(d: Date | string) {
  const date = new Date(d);
  const m = Math.max(0, differenceInMinutes(new Date(), date));
  if (m < 1) return "сега";
  if (m < 60) return `${m}мин`;
  if (m < 60 * 24) return `${Math.floor(m / 60)}ч`;
  if (m < 60 * 24 * 30) return `${Math.floor(m / 1440)}д`;
  return format(date, isThisYear(date) ? "d MMM" : "dd.MM.yyyy", { locale: bg });
}
