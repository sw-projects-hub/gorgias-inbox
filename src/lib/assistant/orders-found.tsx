"use client";

import { useEffect, useSyncExternalStore } from "react";

/* How many Shopify orders the open case's customer has: the orders card reports it, Кейси mode reads it. */
const found = new Map<string, number>();
const EVENT = "casey-orders-found";

const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
};

/** Orders found for the case, or undefined while they're still being looked up. */
export const useOrdersFound = (conversationId: string) => useSyncExternalStore(subscribe, () => found.get(conversationId), () => undefined);

/** Rendered by the orders card: tells the rest of the page what it found. */
export function OrdersFound({ conversationId, count }: { conversationId: string; count: number }) {
  useEffect(() => {
    if (found.get(conversationId) === count) return;
    found.set(conversationId, count);
    window.dispatchEvent(new Event(EVENT));
  }, [conversationId, count]);
  return null;
}
