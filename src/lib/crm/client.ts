import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { syncState } from "@/db/schema";
import { decrypt } from "@/lib/crypto";

/*
 * The fulfillment CRM's support API (docs/api/README.md in the CRM repo): the real warehouse and
 * courier state of an order, and stock per SKU. Read-only key (crm_ro_…, scopes orders:read + stock:read).
 * The key is kept encrypted with APP_SECRET in sync_state; it never reaches the browser.
 */

export const CRM_KEY = "crm_settings";
export type CrmSettings = { url: string; keyEnc: string; savedAt: string; lastError?: string | null; verifiedAt?: string | null };

export type CrmShipment = {
  source: string;
  warehouse: string | null;
  status: string | null;
  carrier: string | null;
  tracking_numbers: string[];
  shipped_at: string | null;
  delivered_at: string | null;
  warehouse_status_raw: string | null;
  warehouse_status_at: string | null;
  warehouse_cancellable?: boolean;
};
export type CrmOrder = {
  order_number: string;
  status: string;
  store: string | null;
  placed_at: string | null;
  verified?: boolean;
  items: { sku: string | null; name: string; qty: number; allocation: string; expected_ship_date: string | null }[];
  shipments: CrmShipment[];
  cancel: { possible: boolean; needs_warehouse_cancel: boolean; cancelled_in_shopify: boolean; reason: string | null; bot_cancelled?: boolean } | null;
  updated_at: string | null;
  other_orders_with_this_number?: number;
};
export type CrmStockItem = {
  sku: string;
  barcode: string | null;
  name: string;
  brand: string | null;
  is_tester: boolean;
  on_hand: number;
  reserved: number;
  available: number;
  incoming: { qty: number; eta: string | null }[];
  restock_status: "discontinued" | "in_stock" | "expected" | "not_expected";
  warehouses: { name: string; on_hand: number; reserved: number; available: number; updated_at: string | null }[];
  updated_at: string | null;
};

export class CrmError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function crmSettings(): Promise<CrmSettings | null> {
  const [row] = await db.select({ value: syncState.value }).from(syncState).where(eq(syncState.key, CRM_KEY));
  const v = row?.value as CrmSettings | undefined;
  return v?.url && v.keyEnc ? v : null;
}

/** Bulgarian text for a failed call, safe to show to the team. */
export function crmErrorText(e: unknown) {
  if (e instanceof CrmError) {
    if (e.status === 401) return "CRM-ът не прие ключа (грешен или отменен).";
    if (e.status === 403) return "Ключът няма нужните права (orders:read и stock:read).";
    if (e.status === 429) return "Твърде много заявки към CRM-а. Опитай след минута.";
    return e.message;
  }
  return e instanceof Error && e.name === "TimeoutError" ? "CRM-ът не отговори навреме." : "CRM-ът не е достъпен.";
}

export async function crmFetch<T>(path: string, init: RequestInit & { conf?: { url: string; key: string } } = {}): Promise<T> {
  let conf = init.conf;
  if (!conf) {
    const s = await crmSettings();
    if (!s) throw new CrmError("CRM-ът не е свързан.", 0);
    conf = { url: s.url, key: decrypt(s.keyEnc) };
  }
  const res = await fetch(`${conf.url.replace(/\/+$/, "")}/api/v1${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${conf.key}`, Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}), ...init.headers },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
    throw new CrmError(body?.message || body?.error || `CRM: HTTP ${res.status}`, res.status);
  }
  return (await res.json()) as T;
}

/* Short in-memory cache: the panel, the draft and Кейси ask about the same order within seconds. */
const cache = new Map<string, { at: number; value: unknown }>();
const TTL = 60_000;
async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 2000) cache.clear();
  return value;
}

/** The CRM's view of a Shopify order (null when the CRM doesn't have it). The e-mail unlocks tracking numbers. */
export async function crmOrder(number: string, email: string | null): Promise<CrmOrder | null> {
  const n = number.replace(/^#/, "").trim();
  if (!n) return null;
  const q = email ? `?email=${encodeURIComponent(email)}` : "";
  return cached(`o|${n}|${email ?? ""}`, async () => {
    try {
      return await crmFetch<CrmOrder>(`/orders/${encodeURIComponent(n)}${q}`);
    } catch (e) {
      if (e instanceof CrmError && e.status === 404) return null;
      throw e;
    }
  });
}

/** Stock for up to 50 SKUs: the SKU → its CRM products (usually one). */
export async function crmStock(skus: string[]): Promise<Map<string, CrmStockItem[]>> {
  const list = [...new Set(skus.map((s) => s.trim()).filter(Boolean))].slice(0, 50);
  const out = new Map<string, CrmStockItem[]>();
  if (!list.length) return out;
  const res = await cached(`s|${list.sort().join(",")}`, () =>
    crmFetch<{ items: { requested: string; found: boolean; items: CrmStockItem[] }[] }>("/stock/batch", { method: "POST", body: JSON.stringify({ skus: list }) }),
  );
  for (const r of res.items) out.set(r.requested, r.items ?? []);
  return out;
}

export const CRM_STATUS: Record<string, [string, string]> = {
  processing: ["При нас · проверка", "bg-amber-50 text-amber-800"],
  awaiting_stock: ["Чака наличност", "bg-red-50 text-red-700"],
  at_warehouse: ["В склада", "bg-sky-50 text-sky-700"],
  packing: ["Пакетира се", "bg-sky-50 text-sky-700"],
  shipped: ["Изпратена", "bg-sky-50 text-sky-700"],
  delivered: ["Доставена", "bg-emerald-50 text-emerald-700"],
  returning: ["Връща се", "bg-violet-50 text-violet-700"],
  returned: ["Върната", "bg-violet-50 text-violet-700"],
  cancelled: ["Анулирана", "bg-zinc-100 text-zinc-600"],
  on_hold: ["Задържана · човек я гледа", "bg-red-50 text-red-700"],
};
export const CRM_ALLOCATION: Record<string, string> = {
  cancelled: "анулиран",
  shipped: "изпратен",
  picked: "в обработка в склада",
  reserved: "запазен",
  awaiting_stock: "чака наличност",
  on_hold: "задържан",
  unknown: "неизвестно",
};
export const CRM_CANCEL: Record<string, string> = {
  not_sent_yet: "Още не е тръгнала: стига анулиране в Shopify.",
  at_warehouse_cancellable: "В склада, но още може да се спре: анулирай в Shopify И в CRM-а („Откажи в склада“).",
  being_sent: "Изпраща се към склада в момента: провери пак след минута.",
  unknown: "Не е ясно дали е стигнала до склада: човек в CRM-а проверява.",
  warehouse_processing: "Складът вече я обработва: не може да се спре.",
  shipped: "Изпратена е: не може да се спре, клиентът може да откаже пратката.",
  already_cancelled: "Вече е анулирана.",
};

const daysSince = (iso: string | null) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / 86_400_000) : null);

/** Plain text of the CRM's view of an order, for Claude. */
export function crmOrderText(o: CrmOrder) {
  const lines = [`CRM order ${o.order_number}: ${o.status}${o.store ? ` (${o.store})` : ""}${o.updated_at ? `, updated ${o.updated_at.slice(0, 16).replace("T", " ")}` : ""}`];
  for (const i of o.items) lines.push(`  item ${i.qty}× ${i.name}${i.sku ? ` [${i.sku}]` : ""}: ${i.allocation}`);
  for (const s of o.shipments) {
    const d = daysSince(s.warehouse_status_at);
    lines.push(
      `  parcel ${s.source}${s.warehouse ? ` at ${s.warehouse}` : ""}: ${s.status ?? "?"}` +
        (s.warehouse_status_raw ? `; warehouse says "${s.warehouse_status_raw}"${d != null ? ` for ${d} day(s)` : ""}` : "") +
        (s.carrier ? `; carrier ${s.carrier}` : "") +
        (s.tracking_numbers.length ? `; tracking ${s.tracking_numbers.join(", ")}` : "") +
        (s.shipped_at ? `; shipped ${s.shipped_at.slice(0, 10)}` : "") +
        (s.delivered_at ? `; delivered ${s.delivered_at.slice(0, 10)}` : ""),
    );
  }
  if (o.cancel) lines.push(`  can it still be cancelled: ${o.cancel.possible ? "yes" : "no"} (${o.cancel.reason ?? "?"})${o.cancel.bot_cancelled ? "; the support bot already cancelled it" : ""}`);
  return lines.join("\n");
}

/** Plain text of stock for Claude: say "back in stock" only when available > 0. */
export function crmStockText(sku: string, items: CrmStockItem[]) {
  if (!items.length) return `SKU ${sku}: not in the CRM`;
  return items
    .map((i) => {
      const inc = i.incoming.map((x) => `${x.qty} on the way${x.eta ? ` (ETA ${x.eta.slice(0, 10)})` : " (no ETA)"}`).join(", ");
      return `SKU ${sku} → ${i.name}${i.is_tester ? " (TESTER)" : ""}: available ${i.available}, ${i.restock_status}${inc ? `; ${inc}` : ""}`;
    })
    .join("\n");
}
