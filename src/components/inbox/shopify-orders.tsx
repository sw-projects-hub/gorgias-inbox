import { cache, Suspense } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { bg } from "date-fns/locale";
import { ChevronRight, CircleAlert, ExternalLink, MapPin, Package, ShoppingBag } from "lucide-react";
import { cn } from "@/lib/utils";
import { OrdersFound } from "@/lib/assistant/orders-found";
import type { ConversationDetail } from "@/lib/inbox/queries";
import { adminOrderUrl, findCustomerOrders, type Money, type ShopOrder } from "@/lib/shopify/orders";
import { TrackingBox } from "./tracking-box";
import { CrmOrderBox } from "./crm-order";
import { detectLinks, linksOf } from "@/lib/links/service";
import { OrderLinks, LinkChip, type Suggestion } from "./order-links";
import { LineEditButton, OrderActions, OrderTags, type EditableLine, type EditableOrder, type ThreadMessage } from "./order-actions";

/* One lookup per request, shared by the stat tiles and the orders card. */
const lookup = cache(async (convId: string, customerId: string, email: string | null, text: string, storeId: string | null) => {
  // First tie what the customer wrote (an order number, an email, a phone) to their orders.
  await detectLinks(convId).catch((e) => console.error("[links]", e instanceof Error ? e.message : e));
  return findCustomerOrders({ email, text, storeId, customerId });
});

function lookupFor(conv: ConversationDetail) {
  const text = [conv.subject ?? "", ...conv.messages.filter((m) => m.kind === "inbound").slice(0, 3).map((m) => m.body.slice(0, 2000))].join("\n");
  return lookup(conv.id, conv.customer.id, conv.customer.email, text, conv.channel.store?.id ?? null);
}

const fmtMoney = (m: Money) =>
  new Intl.NumberFormat("bg-BG", { style: "currency", currency: m.currencyCode, maximumFractionDigits: 2 }).format(Number(m.amount));

const FINANCIAL: Record<string, [string, string]> = {
  PAID: ["Платена", "bg-emerald-50 text-emerald-700"],
  PENDING: ["Чака плащане", "bg-amber-50 text-amber-800"],
  AUTHORIZED: ["Оторизирана", "bg-amber-50 text-amber-800"],
  PARTIALLY_PAID: ["Частично платена", "bg-amber-50 text-amber-800"],
  PARTIALLY_REFUNDED: ["Частично възстановена", "bg-violet-50 text-violet-700"],
  REFUNDED: ["Възстановена сума", "bg-violet-50 text-violet-700"],
  VOIDED: ["Анулирана", "bg-zinc-100 text-zinc-600"],
  EXPIRED: ["Изтекла", "bg-zinc-100 text-zinc-600"],
};
const FULFILLMENT: Record<string, [string, string]> = {
  FULFILLED: ["Изпратена", "bg-sky-50 text-sky-700"],
  UNFULFILLED: ["Неизпратена", "bg-amber-50 text-amber-800"],
  PARTIALLY_FULFILLED: ["Частично изпратена", "bg-amber-50 text-amber-800"],
  IN_PROGRESS: ["В обработка", "bg-amber-50 text-amber-800"],
  PENDING_FULFILLMENT: ["Чака изпращане", "bg-amber-50 text-amber-800"],
  OPEN: ["Отворена", "bg-amber-50 text-amber-800"],
  ON_HOLD: ["Задържана", "bg-red-50 text-red-700"],
  SCHEDULED: ["Насрочена", "bg-zinc-100 text-zinc-600"],
  RESTOCKED: ["Върната в склада", "bg-zinc-100 text-zinc-600"],
  REQUEST_DECLINED: ["Отказана", "bg-red-50 text-red-700"],
};
const DELIVERY: Record<string, string> = {
  DELIVERED: "Доставена",
  IN_TRANSIT: "В транзит",
  OUT_FOR_DELIVERY: "За доставка днес",
  ATTEMPTED_DELIVERY: "Опит за доставка",
  FAILURE: "Неуспешна доставка",
  READY_FOR_PICKUP: "Готова за вземане",
  PICKED_UP: "Взета",
  CONFIRMED: "Потвърдена",
  LABEL_PRINTED: "Етикетът е отпечатан",
  LABEL_PURCHASED: "Етикетът е купен",
  MARKED_AS_FULFILLED: "Изпратена",
  FULFILLED: "Изпратена",
  CANCELED: "Отказана",
  NOT_DELIVERED: "Недоставена",
};

function Badge({ map, value }: { map: Record<string, [string, string]>; value: string | null }) {
  if (!value) return null;
  const [label, tone] = map[value] ?? [value.toLowerCase().replace(/_/g, " "), "bg-zinc-100 text-zinc-600"];
  return <span className={cn("rounded px-1.5 py-px text-[10.5px] font-medium whitespace-nowrap", tone)}>{label}</span>;
}

/** Order count and money spent at the top of the panel, from Shopify once connected. */
export async function ShopifyStats({ conv, fallback }: { conv: ConversationDetail; fallback: React.ReactNode }) {
  const res = await lookupFor(conv);
  const customer = res.results.flatMap((r) => r.orders).find((o) => o.customer)?.customer;
  if (!res.connected || !customer) return fallback;
  return (
    <div className="mt-4 grid w-full grid-cols-2 gap-2">
      <div className="rounded-lg bg-muted/60 py-2">
        <div className="text-[15px] font-semibold tabular-nums">{customer.numberOfOrders}</div>
        <div className="text-[11px] text-muted-foreground">поръчки</div>
      </div>
      <div className="rounded-lg bg-muted/60 py-2">
        <div className="text-[15px] font-semibold tabular-nums">{fmtMoney(customer.amountSpent)}</div>
        <div className="text-[11px] text-muted-foreground">похарчени</div>
      </div>
    </div>
  );
}

export async function ShopifyOrders({ conv }: { conv: ConversationDetail }) {
  const res = await lookupFor(conv);
  if (!res.connected)
    return (
      <div className="rounded-lg border border-dashed p-3 text-center">
        <OrdersFound conversationId={conv.id} count={0} />
        <ShoppingBag className="mx-auto size-5 text-muted-foreground" />
        <p className="mt-1.5 text-xs text-muted-foreground">Свържи Shopify, за да виждаш поръчките и доставките на клиента тук.</p>
        <Link href="/settings/integrations" className="mt-2 inline-block text-xs font-medium text-indigo-600 hover:underline">
          Свържи магазин →
        </Link>
      </div>
    );

  const email = conv.customer.email?.toLowerCase() ?? null;
  const all = res.results.flatMap((r) => r.orders.map((o) => ({ order: o, shop: r.shop })));
  // What Кейси linked (and why), and what it only suggests.
  const links = await linksOf(conv.customer.id);
  const bare = (n: string) => n.replace(/^#/, "").toUpperCase();
  const linkOf = (o: ShopOrder) =>
    links.find((l) => l.status === "linked" && ((l.kind === "order" && l.value === bare(o.name)) || (l.kind === "email" && l.value === o.email?.toLowerCase()))) ?? null;
  const shownNames = new Set(all.map((a) => bare(a.order.name)));
  const suggestions: Suggestion[] = links
    .filter((l) => l.status === "suggested" && l.kind === "order" && !shownNames.has(l.value))
    .map((l) => ({ id: l.id, order: l.value, customer: l.orderCustomer, email: l.orderEmail, reason: l.reason }));
  const errors = res.results.filter((r) => r.error);
  const thread = threadOf(conv);

  return (
    <div className="space-y-2">
      <OrdersFound conversationId={conv.id} count={all.length} />
      {all.length === 0 && !suggestions.length && (
        <p className="text-xs text-muted-foreground">
          {email || res.names.length ? (
            <>
              Няма поръчки{email ? <> с <b className="font-medium text-foreground">{email}</b></> : null}
              {res.names.length ? <> или номер {res.names.join(", ")}</> : null}.
            </>
          ) : (
            "Клиентът няма имейл, а в разговора няма номер на поръчка, по който да търся."
          )}
        </p>
      )}
      {all.map(({ order, shop }, i) => (
        <OrderItem
          key={order.id}
          conversationId={conv.id}
          order={order}
          shopDomain={shop.shopDomain}
          shopId={shop.id}
          thread={thread}
          shopName={res.results.length > 1 ? shop.name : null}
          shopFull={shop.name}
          byNumber={!!email && order.email?.toLowerCase() !== email}
          link={(() => {
            const l = linkOf(order);
            return l ? { id: l.id, reason: l.reason } : null;
          })()}
          open={i === 0}
        />
      ))}
      {/* Numbers the customer gave (or the team linked) that no connected shop has: the CRM's view, by number. */}
      {res.names
        .filter((n) => !shownNames.has(bare(n)))
        .slice(0, 3)
        .map((n) => (
          <Suspense key={n} fallback={null}>
            <CrmOrderBox conversationId={conv.id} number={n} email={null} skus={[]} only />
          </Suspense>
        ))}
      <OrderLinks conversationId={conv.id} suggestions={suggestions} />
      {errors.map((r) => (
        <p key={r.shop.id} className="flex items-start gap-1.5 rounded-md bg-red-50 p-2 text-[11px] text-red-800">
          <CircleAlert className="mt-px size-3 shrink-0" />
          <span>
            <b>{r.shop.name}:</b> {r.error}
          </span>
        </p>
      ))}
    </div>
  );
}

function OrderItem({
  conversationId,
  order: o,
  shopDomain,
  shopId,
  thread,
  shopName,
  shopFull,
  byNumber,
  link,
  open,
}: {
  conversationId: string;
  order: ShopOrder;
  shopDomain: string;
  shopId: string;
  thread: { messages: ThreadMessage[]; subject: string | null; customerName: string };
  shopName: string | null;
  shopFull: string;
  byNumber: boolean;
  link: { id: string; reason: string | null } | null;
  open: boolean;
}) {
  const tracking = o.fulfillments.flatMap((f) => f.trackingInfo.map((t) => ({ ...t, status: f.displayStatus })));
  const delivery = o.fulfillments.map((f) => f.displayStatus).find(Boolean);
  const refunded = Number(o.totalRefundedSet.shopMoney.amount) > 0;
  const a = o.shippingAddress;
  // Edited-out items stay on the order with quantity 0.
  const lines = o.lineItems.nodes.filter((li) => li.currentQuantity > 0);
  const editable: EditableOrder = {
    shopId,
    id: o.id,
    name: o.name,
    email: o.email,
    phone: o.phone,
    note: o.note,
    tags: o.tags,
    address: a,
    cancelled: !!o.cancelledAt,
    shipped: lines.some((li) => li.unfulfilledQuantity < li.currentQuantity),
    paid: ["PAID", "PARTIALLY_PAID", "PARTIALLY_REFUNDED"].includes(o.displayFinancialStatus ?? ""),
    thread: thread.messages,
    subject: thread.subject,
    customerName: thread.customerName,
  };
  return (
    <details open={open} className="group/order rounded-lg border bg-background open:shadow-xs">
      <summary className="flex cursor-pointer list-none items-start gap-2 p-2.5 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform group-open/order:rotate-90" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="truncate text-[13px] font-semibold">{o.name}</span>
            <span className="shrink-0 text-[12.5px] font-semibold tabular-nums">{fmtMoney(o.totalPriceSet.shopMoney)}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">
            {format(new Date(o.createdAt), "d MMM yyyy, HH:mm", { locale: bg })}
            {shopName && <> · {shopName}</>}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {o.cancelledAt && <span className="rounded bg-red-50 px-1.5 py-px text-[10.5px] font-medium text-red-700">Отказана</span>}
            <Badge map={FINANCIAL} value={o.displayFinancialStatus} />
            {delivery && DELIVERY[delivery] && o.displayFulfillmentStatus === "FULFILLED" ? (
              <span className="rounded bg-sky-50 px-1.5 py-px text-[10.5px] font-medium text-sky-700">{DELIVERY[delivery]}</span>
            ) : (
              <Badge map={FULFILLMENT} value={o.displayFulfillmentStatus} />
            )}
            {link ? (
              <LinkChip id={link.id} reason={link.reason} />
            ) : byNumber && (
              <span className="rounded bg-indigo-50 px-1.5 py-px text-[10.5px] font-medium text-indigo-700" title={o.email ?? undefined}>
                по номер · друг имейл
              </span>
            )}
          </div>
        </div>
      </summary>

      <div className="space-y-3 border-t px-2.5 pt-2.5 pb-3">
        <ul className="space-y-2">
          {lines.map((li) => (
            <li key={li.id} className="group/line flex gap-2">
              {li.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- Shopify CDN, already resized
                <img src={li.image.url} alt="" className="size-10 shrink-0 rounded-md border object-cover" />
              ) : (
                <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-muted">
                  <Package className="size-4 text-muted-foreground" />
                </div>
              )}
              <div className="min-w-0 flex-1 text-[12px] leading-tight">
                <div className="line-clamp-2 font-medium">{li.title}</div>
                {li.variantTitle && <div className="text-muted-foreground">{li.variantTitle}</div>}
                <div className="flex items-center justify-between gap-1 text-muted-foreground tabular-nums">
                  <span>
                    {li.currentQuantity} × {fmtMoney(li.originalUnitPriceSet.shopMoney)}
                  </span>
                  <LineEditButton order={editable} line={editLine(li)} />
                </div>
              </div>
            </li>
          ))}
        </ul>

        {refunded && (
          <div className="text-[11.5px] text-violet-700">Възстановени: {fmtMoney(o.totalRefundedSet.shopMoney)}</div>
        )}

        <Suspense fallback={<div className="h-8 animate-pulse rounded-md bg-muted/60" />}>
          <CrmOrderBox conversationId={conversationId} number={o.name} email={o.email} skus={lines.map((li) => li.sku ?? "").filter(Boolean)} />
        </Suspense>

        {tracking.length > 0 && <TrackingBox items={tracking} shop={shopFull} ordered={o.createdAt} country={o.shippingAddress?.countryCodeV2 ?? null} />}

        {a && (a.city || a.country) && (
          <div className="flex items-start gap-1.5 text-[11.5px] text-muted-foreground">
            <MapPin className="mt-px size-3.5 shrink-0" />
            <span>{[a.name, a.address1, [a.zip, a.city].filter(Boolean).join(" "), a.country].filter(Boolean).join(", ")}</span>
          </div>
        )}

        {o.note && <p className="rounded-md bg-amber-50 p-2 text-[11.5px] whitespace-pre-line text-amber-900">{o.note}</p>}
        <OrderTags tags={o.tags} />

        <OrderActions order={editable} />

        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11.5px]">
          <a href={adminOrderUrl(shopDomain, o.legacyResourceId)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline">
            Отвори в Shopify <ExternalLink className="size-3" />
          </a>
          {o.statusPageUrl && (
            <a href={o.statusPageUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground hover:underline">
              Страницата на клиента <ExternalLink className="size-3" />
            </a>
          )}
        </div>
      </div>
    </details>
  );
}

/** The last messages of the conversation (no internal notes), for the order editors' side pane. */
function threadOf(conv: ConversationDetail) {
  const messages = conv.messages
    .filter((m) => m.kind !== "note" && m.body.trim())
    .slice(-8)
    .map(
      (m): ThreadMessage => ({
        id: m.id,
        inbound: m.kind === "inbound",
        author: m.kind === "inbound" ? conv.customer.name : (m.agent?.name ?? "Екипът"),
        at: format(new Date(m.createdAt), "d MMM, HH:mm", { locale: bg }),
        body: m.body.length > 6000 ? m.body.slice(0, 6000) + "…" : m.body,
      }),
    );
  return { messages, subject: conv.subject, customerName: conv.customer.name };
}

function editLine(li: ShopOrder["lineItems"]["nodes"][number]): EditableLine {
  return {
    id: li.id,
    title: li.title,
    variantTitle: li.variantTitle,
    quantity: li.currentQuantity,
    unfulfilled: li.unfulfilledQuantity,
    productId: li.variant?.product.id ?? null,
    variantId: li.variant?.id ?? null,
    image: li.image?.url ?? null,
    price: li.originalUnitPriceSet.shopMoney,
  };
}

export function OrdersSkeleton() {
  return (
    <div className="space-y-2">
      {[0, 1].map((i) => (
        <div key={i} className="h-16 animate-pulse rounded-lg bg-muted/60" />
      ))}
    </div>
  );
}
