"use client";

import { useState, useSyncExternalStore } from "react";

/* Side panels of Кейси mode (the conversation, Shopify): each stays as you left it, case after case. */
const EVENT = "casey-panels";

const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
};

const usePanelPref = (key: string) => useSyncExternalStore(subscribe, () => localStorage.getItem(key) === "1", () => false);

function setPanelPref(key: string, on: boolean) {
  if (on) localStorage.setItem(key, "1");
  else localStorage.removeItem(key);
  window.dispatchEvent(new Event(EVENT));
}

export const useThreadOpen = () => usePanelPref("casey-thread");
export const setThreadOpen = (on: boolean) => setPanelPref("casey-thread", on);

/** Open / closing / toggle for one side panel; closing lets it play its way out first. */
export function useSidePanel(key: "casey-thread" | "casey-shopify") {
  const open = usePanelPref(key);
  const [closing, setClosing] = useState(false);
  const toggle = () => {
    if (!open) return setPanelPref(key, true);
    if (closing) return;
    setClosing(true);
    setTimeout(() => {
      setPanelPref(key, false);
      setClosing(false);
    }, 300);
  };
  return { open, closing, shown: open && !closing, toggle };
}
