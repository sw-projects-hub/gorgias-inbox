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

/* "Повикай Кейси": Кейси's dark screen for one case only, outside a run. Lives in this tab until closed. */
const CALL_EVENT = "casey-call";
let called: string | null = null;

function subscribeCall(cb: () => void) {
  window.addEventListener(CALL_EVENT, cb);
  return () => window.removeEventListener(CALL_EVENT, cb);
}

/** The case Кейси was called to, if any. */
export function useCaseyCall() {
  return useSyncExternalStore(subscribeCall, () => called, () => null);
}

export function callCasey(conversationId: string | null) {
  called = conversationId;
  window.dispatchEvent(new Event(CALL_EVENT));
}
