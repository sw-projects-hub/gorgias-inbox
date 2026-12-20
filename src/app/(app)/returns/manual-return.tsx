"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Check, Loader2, MapPin, Plus, RefreshCw, Search, Truck, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { ManualOrder } from "@/lib/returns/service";
import { cn } from "@/lib/utils";
import { createReturnByHand, findOrdersForReturn } from "./actions";

const REASONS: [string, string][] = [
  ["size", "Не става размерът"],
  ["fit", "Не стои добре"],
  ["changed_mind", "Промяна на решението"],
  ["defect", "Дефект"],
  ["wrong_item", "Грешен артикул"],
  ["not_as_pictured", "Не е като на снимката"],
  ["other", "Друго"],
];
type Reason = "size" | "fit" | "changed_mind" | "defect" | "wrong_item" | "not_as_pictured" | "other";
type Pick = { on: boolean; quantity: number; reason: Reason; action: "refund" | "exchange"; variantId: string; note: string };

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("bg-BG", { day: "numeric", month: "short" }) : "—");
const input = "w-full rounded-lg border bg-background px-2.5 py-1.5 text-sm outline-none focus:border-indigo-400";

/** "Ръчно създаване": find the order, then fill in the return the way the customer would. */
export function ManualReturn() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)} className="bg-indigo-600 hover:bg-indigo-700">
        <Plus /> Ръчно създаване
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
          <DialogTitle className="border-b px-5 py-4 text-base">Нова заявка за връщане / замяна</DialogTitle>
          {open && <Flow onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function Flow({ onDone }: { onDone: () => void }) {
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState("");
  const [orders, setOrders] = useState<ManualOrder[] | null>(null);
  const [order, setOrder] = useState<ManualOrder | null>(null);
  const [loading, startSearch] = useTransition();
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    box.current?.focus();
  }, []);

  const search = () =>
    startSearch(async () => {
      const q = query.trim();
      if (q.length < 3) return void toast.error("Напиши поне 3 знака.");
      const r = await findOrdersForReturn(q);
      if (!r.ok) return void toast.error(r.error);
      setSearched(q);
      setOrders(r.orders);
      if (r.orders.length === 1) setOrder(r.orders[0]);
    });

  if (order) return <Fill order={order} query={searched} onBack={() => setOrder(null)} onDone={onDone} />;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          search();
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input ref={box} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Номер на поръчка, имейл или име на клиента" className={cn(input, "py-2 pl-8")} />
        </div>
        <Button type="submit" disabled={loading}>
          {loading ? <Loader2 className="animate-spin" /> : <Search />} Търси
        </Button>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">Търси във всички магазини. Нищо в Shopify не се променя.</p>

      {orders && (
        <div className="mt-4 space-y-2">
          {orders.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Няма поръчка за „{searched}“.</p>}
          {orders.map((o) => (
            <button key={o.id} type="button" onClick={() => setOrder(o)} className="flex w-full items-center gap-3 rounded-xl border p-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50/40">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-medium">
                  {o.customerName}
                  <span className="font-mono text-xs font-normal text-muted-foreground">{o.name}</span>
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {o.shopName} · поръчана {day(o.createdAt)} · {o.lines.length} арт.
                </span>
              </span>
              <Window o={o} />
              {o.existing && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800">вече има {o.existing.number}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Window({ o }: { o: ManualOrder }) {
  return o.window === "open" ? (
    <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700">в срок до {day(o.deadline)}</span>
  ) : o.window === "closed" ? (
    <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[11px] text-red-700">срокът изтече {day(o.deadline)}</span>
  ) : (
    <span className="shrink-0 rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] text-zinc-600">доставката не е потвърдена</span>
  );
}

function Fill({ order, query, onBack, onDone }: { order: ManualOrder; query: string; onBack: () => void; onDone: () => void }) {
  const router = useRouter();
  const [saving, start] = useTransition();
  const [picks, setPicks] = useState<Record<string, Pick>>(() =>
    Object.fromEntries(order.lines.map((l) => [l.id, { on: false, quantity: 1, reason: "size" as Reason, action: "refund" as const, variantId: "", note: "" }])),
  );
  const [method, setMethod] = useState<"locker" | "courier">("locker");
  const [address, setAddress] = useState(order.address ?? "");
  const [phone, setPhone] = useState(order.phone ?? "");
  const [date, setDate] = useState("");
  const [comment, setComment] = useState("");
  const [approve, setApprove] = useState(false);
  const set = (id: string, p: Partial<Pick>) => setPicks((s) => ({ ...s, [id]: { ...s[id], ...p } }));
  const money = (a: string) => new Intl.NumberFormat("bg-BG", { style: "currency", currency: order.currency }).format(Number(a));
  const chosen = order.lines.filter((l) => picks[l.id].on);

  const save = () =>
    start(async () => {
      if (!chosen.length) return void toast.error("Избери поне един артикул.");
      const r = await createReturnByHand({
        query,
        orderId: order.id,
        status: approve ? "approved" : "submitted",
        choice: {
          items: chosen.map((l) => {
            const p = picks[l.id];
            const v = order.options[l.productId ?? ""]?.find((x) => x.id === p.variantId);
            return { lineId: l.id, quantity: p.quantity, reason: p.reason, note: p.note || null, action: p.action, exchange: p.action === "exchange" && v ? { variantId: v.id, title: v.title } : null };
          }),
          shipping: { method, address: method === "courier" ? address : null, phone: method === "courier" ? phone : null, date: method === "courier" ? date || null : null },
          comment: comment || null,
        },
      });
      if (!r.ok) return void toast.error(r.error);
      toast.success(`Заявка ${r.number} е създадена`);
      router.refresh();
      onDone();
    });

  return (
    <>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-sm">
        <div className="flex items-center gap-3">
          <Button size="icon-sm" variant="ghost" onClick={onBack} aria-label="Друга поръчка">
            <ArrowLeft />
          </Button>
          <div className="min-w-0 flex-1">
            <div className="font-medium">
              {order.customerName} <span className="font-mono text-xs font-normal text-muted-foreground">{order.name}</span>
            </div>
            <div className="truncate text-xs text-muted-foreground">
              {order.shopName}
              {order.email && ` · ${order.email}`}
            </div>
          </div>
          <Window o={order} />
        </div>
        {order.existing && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            За тази поръчка вече има заявка {order.existing.number}. Можеш да направиш и нова.
          </p>
        )}

        <div>
          <div className="mb-1.5 text-xs font-medium text-muted-foreground">Кои артикули</div>
          <div className="space-y-2">
            {order.lines.map((l) => {
              const p = picks[l.id];
              const variants = order.options[l.productId ?? ""] ?? [];
              return (
                <div key={l.id} className={cn("rounded-xl border p-3 transition", p.on && "border-indigo-300 bg-indigo-50/30")}>
                  <label className="flex cursor-pointer items-center gap-3">
                    <input type="checkbox" checked={p.on} onChange={(e) => set(l.id, { on: e.target.checked })} className="size-4 accent-indigo-600" />
                    {l.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={l.image} alt="" className="size-10 shrink-0 rounded-lg bg-muted object-cover" />
                    ) : (
                      <span className="size-10 shrink-0 rounded-lg bg-muted" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{l.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {[l.variantTitle, `${l.quantity} × ${money(l.price)}`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {!l.returnable && <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800">{l.blocked ?? "не се връща"}</span>}
                  </label>
                  {p.on && (
                    <div className="mt-3 grid gap-2 pl-7 sm:grid-cols-2">
                      <div className="flex gap-1 sm:col-span-2">
                        {(["refund", "exchange"] as const).map((a) => (
                          <button
                            key={a}
                            type="button"
                            onClick={() => set(l.id, { action: a })}
                            className={cn("inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs", p.action === a ? "border-indigo-400 bg-white font-medium text-indigo-700" : "text-muted-foreground")}
                          >
                            {a === "refund" ? <Wallet className="size-3.5" /> : <RefreshCw className="size-3.5" />}
                            {a === "refund" ? "Връщане на парите" : "Замяна"}
                          </button>
                        ))}
                      </div>
                      <select value={p.reason} onChange={(e) => set(l.id, { reason: e.target.value as Reason })} className={input}>
                        {REASONS.map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                      <select value={p.quantity} onChange={(e) => set(l.id, { quantity: Number(e.target.value) })} className={input} disabled={l.quantity < 2}>
                        {Array.from({ length: l.quantity }, (_, k) => (
                          <option key={k} value={k + 1}>
                            {k + 1} бр.
                          </option>
                        ))}
                      </select>
                      {p.action === "exchange" &&
                        (variants.length ? (
                          <select value={p.variantId} onChange={(e) => set(l.id, { variantId: e.target.value })} className={cn(input, "sm:col-span-2")}>
                            <option value="">Замени с…</option>
                            {variants.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.title}
                                {v.available ? "" : " (няма наличност)"}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <p className="text-xs text-amber-700 sm:col-span-2">Не намерих други варианти на този продукт.</p>
                        ))}
                      <input value={p.note} onChange={(e) => set(l.id, { note: e.target.value })} placeholder="Бележка (по желание)" className={cn(input, "sm:col-span-2")} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-1.5 text-xs font-medium text-muted-foreground">Как се връща пратката</div>
          <div className="flex gap-2">
            {(["locker", "courier"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={cn("inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-[13px]", method === m ? "border-indigo-400 bg-indigo-50/50 font-medium text-indigo-700" : "text-muted-foreground")}
              >
                {m === "locker" ? <MapPin className="size-4" /> : <Truck className="size-4" />}
                {m === "locker" ? "Клиентът праща от локър" : "Куриер да я вземе"}
              </button>
            ))}
          </div>
          {method === "courier" && (
            <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_160px_150px]">
              <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Адрес за вземане" className={input} />
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Телефон" className={input} />
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} />
            </div>
          )}
        </div>

        <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} placeholder="Коментар (по желание), напр. „Клиентът се обади по телефона“" className={cn(input, "resize-none")} />
      </div>

      <div className="flex items-center gap-3 border-t px-5 py-3">
        <label className="flex cursor-pointer items-center gap-2 text-[13px] text-muted-foreground">
          <input type="checkbox" checked={approve} onChange={(e) => setApprove(e.target.checked)} className="size-4 accent-indigo-600" />
          Направо като одобрена
        </label>
        <Button className="ml-auto bg-indigo-600 hover:bg-indigo-700" disabled={saving || !chosen.length} onClick={save}>
          {saving ? <Loader2 className="animate-spin" /> : <Check />} Създай заявката{chosen.length ? ` (${chosen.length})` : ""}
        </Button>
      </div>
    </>
  );
}
