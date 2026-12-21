"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { CaseyOrder, CaseyQueueItem } from "@/lib/ai/assistant";
import type { PlanStep } from "./casey-plan";
import { pushPref } from "@/lib/prefs-sync";

/* A Кейси mode "run": the queue the agent chose and how far they got. Kept per browser. */

export type CaseyPeriod = "today" | "2d" | "3d" | "7d" | "all" | "custom";
/** Days picked by hand, "YYYY-MM-DD", both included. */
export type CaseyRange = { from: string; to: string };
export type CaseySettings = { order: CaseyOrder; period: CaseyPeriod; storeOrder: string[]; storeSplash: boolean; only?: string | null; mode?: "plan" | "manual"; range?: CaseyRange | null };
export type CaseySession = {
  settings: CaseySettings;
  items: CaseyQueueItem[];
  /** Cases answered, put off or closed in this run. */
  done: string[];
  /** The case the run is on (the agent may open others in between). */
  currentId: string | null;
  /** Stores whose "next store" splash was already shown. */
  splashed: string[];
  startedAt: number;
  finishedAt: number | null;
  /** False while the mode is off (the run waits to be carried on). */
  active: boolean;
  /** A plan of action: the run's cases in steps, which Кейси leads through one by one. */
  plan?: { steps: PlanStep[] } | null;
};

export const DEFAULT_SETTINGS: CaseySettings = { order: "urgent", period: "2d", storeOrder: [], storeSplash: true };

const SETTINGS_KEY = "casey-settings";
const SESSION_KEY = "casey-session";
const EVENT = "casey-session";

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}
const read = (key: string) => () => localStorage.getItem(key);
const none = () => null;

function parse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function useCaseySettings(): CaseySettings {
  const raw = useSyncExternalStore(subscribe, read(SETTINGS_KEY), none);
  return useMemo(() => ({ ...DEFAULT_SETTINGS, ...parse<Partial<CaseySettings>>(raw) }), [raw]);
}

export function useCaseySession(): CaseySession | null {
  const raw = useSyncExternalStore(subscribe, read(SESSION_KEY), none);
  return useMemo(() => parse<CaseySession>(raw), [raw]);
}

export function getSettings(): CaseySettings {
  return { ...DEFAULT_SETTINGS, ...parse<Partial<CaseySettings>>(localStorage.getItem(SETTINGS_KEY)) };
}

export function saveSettings(s: CaseySettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  window.dispatchEvent(new Event(EVENT));
  pushPref("casey-settings");
}

export function getSession() {
  return parse<CaseySession>(localStorage.getItem(SESSION_KEY));
}

export function saveSession(s: CaseySession | null) {
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  else localStorage.removeItem(SESSION_KEY);
  window.dispatchEvent(new Event(EVENT));
}

export function updateSession(fn: (s: CaseySession) => CaseySession) {
  const s = getSession();
  if (s) saveSession(fn(s));
}

export function markDone(id: string) {
  updateSession((s) => (s.done.includes(id) ? s : { ...s, done: [...s.done, id] }));
}

/** Where the period starts, in the agent's own time zone. */
export function periodStart(p: CaseyPeriod): string | null {
  if (p === "all" || p === "custom") return null;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ({ today: 0, "2d": 1, "3d": 2, "7d": 6 } as const)[p]);
  return d.toISOString();
}

/** A day as "YYYY-MM-DD" in the agent's own time zone. */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The days picked by hand, as times: from the first day's start to the end of the last one. */
export function rangeBounds(r: CaseyRange): { since: string; until: string } {
  const [a, b] = r.from <= r.to ? [r.from, r.to] : [r.to, r.from];
  const since = new Date(`${a}T00:00:00`);
  const until = new Date(`${b}T00:00:00`);
  until.setDate(until.getDate() + 1);
  return { since: since.toISOString(), until: until.toISOString() };
}

/** Where the cases' last message must fall for the chosen period. */
export function periodBounds(s: CaseySettings): { since: string | null; until: string | null } {
  if (s.period === "custom" && s.range) return rangeBounds(s.range);
  return { since: periodStart(s.period), until: null };
}

/**
 * Where to go after a case is dealt with, while a run is on: the next case in the run.
 * undefined = no run (go where you'd go anyway); null = the run is over (stay, Кейси shows the result).
 */
export function caseyAfter(currentId: string): string | null | undefined {
  if (localStorage.getItem("casey-mode") !== "1") return undefined;
  const s = getSession();
  if (!s || s.finishedAt || !s.active) return undefined;
  markDone(currentId);
  const at = s.items.findIndex((i) => i.id === (s.items.some((i) => i.id === currentId) ? currentId : s.currentId));
  const next = s.items[at + 1];
  if (!next) {
    updateSession((x) => ({ ...x, finishedAt: Date.now() }));
    return null;
  }
  updateSession((x) => ({ ...x, currentId: next.id }));
  return next.id;
}

/* A clock for "3 h ago" that doesn't call Date.now() during render. */
let now = Date.now();
const clockSubs = new Set<() => void>();
let clock: ReturnType<typeof setInterval> | null = null;
function subscribeClock(cb: () => void) {
  clockSubs.add(cb);
  if (!clock) {
    now = Date.now();
    clock = setInterval(() => {
      now = Date.now();
      clockSubs.forEach((f) => f());
    }, 30_000);
  }
  return () => {
    clockSubs.delete(cb);
    if (!clockSubs.size && clock) {
      clearInterval(clock);
      clock = null;
    }
  };
}
export const useNow = () => useSyncExternalStore(subscribeClock, () => now, () => 0);

export function ago(iso: string, nowMs: number) {
  const m = Math.max(0, Math.round((nowMs - new Date(iso).getTime()) / 60_000));
  if (m < 1) return "току-що";
  if (m < 60) return `преди ${m} мин`;
  const h = Math.floor(m / 60);
  if (h < 24) return `преди ${h} ч${m % 60 && h < 6 ? ` ${m % 60} мин` : ""}`;
  const d = Math.floor(h / 24);
  return d === 1 ? "преди 1 ден" : `преди ${d} дни`;
}

export function waitFor(iso: string, nowMs: number) {
  const h = (nowMs - new Date(iso).getTime()) / 3_600_000;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} мин`;
  if (h < 48) return `${Math.round(h)} ч`;
  return `${Math.round(h / 24)} дни`;
}

export function clockTime(iso: string, nowMs: number) {
  const d = new Date(iso);
  const t = d.toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" });
  const today = new Date(nowMs);
  today.setHours(0, 0, 0, 0);
  const diff = Math.floor((today.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  if (diff === 0) return `днес ${t}`;
  if (diff === 1) return `вчера ${t}`;
  return `${d.toLocaleDateString("bg-BG", { day: "numeric", month: "short" })} ${t}`;
}
