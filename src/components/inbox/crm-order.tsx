import { Truck, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { CRM_ALLOCATION, CRM_CANCEL, CRM_STATUS, crmErrorText, crmOrder, crmSettings, crmStock, type CrmStockItem } from "@/lib/crm/client";
import { CrmRequestButton } from "./crm-request";

const days = (iso: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000)) : null);
const RESTOCK: Record<CrmStockItem["restock_status"], string> = {
  in_stock: "налично",
  expected: "очаква се доставка",
  not_expected: "няма и не се очаква",
  discontinued: "спрян продукт",
};

/** The CRM's view of the order: the warehouse's own status, how long it has been so, stock of the items. */
export async function CrmOrderBox({
  conversationId,
  number,
  email,
  skus: given,
  only = false,
}: {
  conversationId: string;
  number: string;
  email: string | null;
  skus: string[];
  /** A number Shopify didn't find: shown with its number, and not at all when the CRM doesn't know it either. */
  only?: boolean;
}) {
  if (!(await crmSettings())) return null;
  let skus = given;
  let order;
  let stock: Map<string, CrmStockItem[]> = new Map();
  try {
    [order, stock] = await Promise.all([crmOrder(number, email), crmStock(skus).catch(() => new Map<string, CrmStockItem[]>())]);
  } catch (e) {
    if (only) return null;
    return (
      <p className="flex items-start gap-1.5 rounded-md bg-red-50 p-2 text-[11px] text-red-800">
        <TriangleAlert className="mt-px size-3 shrink-0" /> CRM: {crmErrorText(e)}
      </p>
    );
  }
  if (only && !order) return null;
  // Its own items' stock when Shopify had nothing to give.
  if (only && order) {
    skus = order.items.map((i) => i.sku ?? "").filter(Boolean);
    stock = await crmStock(skus).catch(() => new Map<string, CrmStockItem[]>());
  }
  const [label, tone] = order ? (CRM_STATUS[order.status] ?? [order.status, "bg-zinc-100 text-zinc-600"]) : ["Няма я в CRM-а", "bg-zinc-100 text-zinc-600"];
  const low = skus.flatMap((s) => (stock.get(s) ?? []).map((i) => ({ sku: s, i }))).filter(({ i }) => i.available <= 0);

  return (
    <div className="space-y-1.5 rounded-md border border-sky-100 bg-sky-50/40 p-2 text-[11.5px]">
      <div className="flex items-center gap-1.5">
        <Truck className="size-3.5 text-sky-700" />
        <span className="font-medium text-sky-900">{only ? `CRM · ${number.replace(/^#/, "")}` : "CRM"}</span>
        <span className={cn("rounded px-1.5 py-px text-[10.5px] font-medium", tone)}>{label}</span>
        <span className="ml-auto">
          {/* The CRM accepts a request only with the order's own email. */}
          {email && <CrmRequestButton conversationId={conversationId} orderNumber={number} email={email} />}
        </span>
      </div>
      {order?.shipments.map((s, k) => {
        const d = days(s.warehouse_status_at);
        return (
          <div key={k} className="text-sky-950">
            {s.warehouse ?? s.source}: {s.warehouse_status_raw ?? s.status ?? "без статус"}
            {d != null && <span className={cn(d >= 3 && "font-semibold text-red-700")}> · от {d} дн.</span>}
            {s.carrier && <> · {s.carrier}</>}
            {s.tracking_numbers.length > 0 && <> · {s.tracking_numbers.join(", ")}</>}
          </div>
        );
      })}
      {order?.items.some((i) => i.allocation !== "shipped" && i.allocation !== "reserved") && (
        <ul className="text-sky-950">
          {order.items
            .filter((i) => i.allocation !== "shipped" && i.allocation !== "reserved")
            .map((i, k) => (
              <li key={k}>
                {i.qty}× {i.name}: {CRM_ALLOCATION[i.allocation] ?? i.allocation}
              </li>
            ))}
        </ul>
      )}
      {low.map(({ sku, i }) => (
        <div key={sku} className="text-amber-900">
          {i.name}: {RESTOCK[i.restock_status]}
          {i.restock_status === "expected" && i.incoming[0] && <> · {i.incoming[0].eta ? `около ${i.incoming[0].eta.slice(0, 10)}` : "без дата"}</>}
        </div>
      ))}
      {order?.cancel && !order.cancel.possible && order.status !== "cancelled" && order.status !== "delivered" && (
        <div className="text-muted-foreground">Анулиране: {CRM_CANCEL[order.cancel.reason ?? ""] ?? "не е възможно"}</div>
      )}
      {order?.cancel?.possible && <div className="text-muted-foreground">Анулиране: {CRM_CANCEL[order.cancel.reason ?? ""] ?? "възможно"}</div>}
      {order?.cancel?.bot_cancelled && <div className="text-violet-800">Анулирана от Gorgias бота.</div>}
    </div>
  );
}
