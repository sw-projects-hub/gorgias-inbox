/** How long a reply waits for "Undo" before it goes out. Kept per browser in localStorage. */
export const UNDO_OPTIONS = [0, 5, 10, 20, 30, 60] as const;
export const DEFAULT_UNDO_SECONDS = 30;

const KEY = "send-undo-seconds";
const EVENT = "send-prefs";

export function getUndoSeconds(): number {
  if (typeof window === "undefined") return DEFAULT_UNDO_SECONDS;
  const v = Number(localStorage.getItem(KEY));
  return localStorage.getItem(KEY) != null && (UNDO_OPTIONS as readonly number[]).includes(v) ? v : DEFAULT_UNDO_SECONDS;
}

export function setUndoSeconds(v: number) {
  localStorage.setItem(KEY, String(v));
  window.dispatchEvent(new Event(EVENT));
}

export function subscribeSendPrefs(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}
