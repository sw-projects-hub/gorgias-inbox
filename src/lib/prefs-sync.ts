"use client";

import { SYNCED_PREFS, type SyncedPref } from "./prefs-keys";

/*
 * The browser keeps settings in localStorage (fast, works offline); the database keeps the same values,
 * so they come back in another browser or after site data is cleared. The database wins on load.
 */

const timers = new Map<SyncedPref, ReturnType<typeof setTimeout>>();

const parse = (raw: string | null): unknown => {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
};

/** Saves the browser's current value of a setting to the database (a burst of changes sends once). */
export function pushPref(key: SyncedPref) {
  clearTimeout(timers.get(key));
  timers.set(
    key,
    setTimeout(() => {
      const value = parse(localStorage.getItem(key));
      if (value === null) return;
      void fetch("/api/prefs", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, value }) }).catch(() => {});
    }, 400),
  );
}

/** On app load: takes the saved settings into this browser, and saves the ones only this browser has. */
export async function pullPrefs() {
  const res = await fetch("/api/prefs", { cache: "no-store" }).catch(() => null);
  if (!res?.ok) return;
  const saved = (await res.json()) as Partial<Record<SyncedPref, unknown>>;
  for (const key of Object.keys(SYNCED_PREFS) as SyncedPref[]) {
    const local = localStorage.getItem(key);
    if (key in saved) {
      const raw = JSON.stringify(saved[key]);
      if (raw !== local) {
        localStorage.setItem(key, raw);
        window.dispatchEvent(new Event(SYNCED_PREFS[key]));
      }
    } else if (local !== null) pushPref(key);
  }
}
