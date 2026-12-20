"use client";

import { useSyncExternalStore } from "react";

/** Кейси mode is a per-browser switch, like the other inbox preferences. */
const KEY = "casey-mode";
const EVENT = "casey-mode";

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function useCaseyMode() {
  return useSyncExternalStore(subscribe, () => localStorage.getItem(KEY) === "1", () => false);
}

export function setCaseyMode(on: boolean) {
  if (on) localStorage.setItem(KEY, "1");
  else {
    localStorage.removeItem(KEY);
    // The run is paused, not lost: next time Кейси offers to carry on.
    const raw = localStorage.getItem("casey-session");
    if (raw) {
      try {
        localStorage.setItem("casey-session", JSON.stringify({ ...JSON.parse(raw), active: false }));
      } catch {
        localStorage.removeItem("casey-session");
      }
    }
    window.dispatchEvent(new Event("casey-session"));
  }
  window.dispatchEvent(new Event(EVENT));
}
