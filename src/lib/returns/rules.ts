import type { ReturnChoice, ReturnLine } from "@/db/schema";

/** Days the customer has to ask for a return, counted from delivery. */
export const RETURN_DAYS = 14;
/** How long a form link works. */
export const LINK_DAYS = 30;

/** Swimwear can't be returned (hygiene). Matched on the product type, tags and title, in the stores' languages. */
const SWIMWEAR =
  /swim|bikini|bathing|beachwear|бански|плувни|plavk|kupaći|kupaci|fürdő|furdo|strój kąpiel|stroj kapiel|kostium kąpiel|maudym|μαγιό|μαγιο|costume da bagno|bikiny/i;

export function blockedReason(l: { title: string; productType?: string | null; tags?: string[] }) {
  const text = [l.title, l.productType ?? "", ...(l.tags ?? [])].join(" ");
  return SWIMWEAR.test(text) ? "Бански не се връщат (хигиена)" : null;
}

export const REASONS = ["size", "fit", "changed_mind", "defect", "wrong_item", "not_as_pictured", "other"] as const;
export type Reason = (typeof REASONS)[number];

/** The store pays the shipping back when an item is defective or not what was ordered; otherwise the customer. */
export const storePays = (r: Reason) => r === "defect" || r === "wrong_item";
/** These reasons need a photo. */
export const needsPhoto = (r: Reason) => r === "defect" || r === "wrong_item";

export function shippingPayer(choice: ReturnChoice) {
  return choice.items.some((i) => storePays(i.reason)) ? ("store" as const) : ("customer" as const);
}

export const deadlineFrom = (deliveredAt: Date | null) => (deliveredAt ? new Date(deliveredAt.getTime() + RETURN_DAYS * 86_400_000) : null);

/** Whether a return can still be asked for: before the deadline, or (no delivery date yet) always, flagged for the agent. */
export function windowState(deliveredAt: Date | null, now = new Date()) {
  if (!deliveredAt) return "not_delivered" as const;
  return now.getTime() <= deadlineFrom(deliveredAt)!.getTime() ? ("open" as const) : ("closed" as const);
}

export const returnableLines = (lines: ReturnLine[]) => lines.filter((l) => l.returnable);
