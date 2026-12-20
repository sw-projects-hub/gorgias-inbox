"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban, Check, CheckCheck, Clock, ExternalLink, Loader2, MapPin, MessageSquare, PackageCheck, PackageOpen, RefreshCw, Send, Truck, Wallet, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { ReturnStatus } from "@/db/schema";
import type { ReturnListItem } from "@/lib/returns/service";
import { cn } from "@/lib/utils";
import { moveReturn } from "./actions";
import { CustomerDemo } from "./customer-demo";
import { ManualReturn } from "./manual-return";
import type { DemoCase } from "@/lib/test-mode";

const STATUS: Record<ReturnStatus, { label: string; tone: string; icon: typeof Clock }> = {
  sent: { label: "Чака клиента", tone: "bg-zinc-100 text-zinc-600", icon: Send },
  submitted: { label: "Нова заявка", tone: "bg-indigo-100 text-indigo-700", icon: PackageOpen },
  approved: { label: "Одобрена", tone: "bg-sky-100 text-sky-700", icon: Check },
  received: { label: "Получена", tone: "bg-violet-100 text-violet-700", icon: PackageCheck },
  done: { label: "Приключена", tone: "bg-emerald-100 text-emerald-700", icon: CheckCheck },
  rejected: { label: "Отказана", tone: "bg-red-100 text-red-700", icon: Ban },
};

const TABS: { id: "todo" | ReturnStatus | "all"; label: string; match: (s: ReturnStatus) => boolean }[] = [
  { id: "todo", label: "За действие", match: (s) => s === "submitted" || s === "approved" || s === "received" },
  { id: "submitted", label: "Нови", match: (s) => s === "submitted" },
  { id: "approved", label: "Одобрени", match: (s) => s === "approved" },
  { id: "received", label: "Получени", match: (s) => s === "received" },
  { id: "sent", label: "Чакат клиента", match: (s) => s === "sent" },
  { id: "all", label: "Всички", match: () => true },
];

const REASON: Record<string, string> = {
  size: "Не става размерът",
  fit: "Не стои добре",
  changed_mind: "Промяна на решението",
  defect: "Дефект",
  wrong_item: "Грешен артикул",
  not_as_pictured: "Не е като на снимката",
  other: "Друго",
};

const day = (iso: string | Date | null) => (iso ? new Date(iso).toLocaleDateString("bg-BG", { day: "numeric", month: "short" }) : "—");

export function ReturnsBoard({ items, test, demo }: { items: ReturnListItem[]; test: boolean; demo: DemoCase[] }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("todo");
  const [open, setOpen] = useState<string | null>(null);
  const shown = items.filter((r) => TABS.find((t) => t.id === tab)!.match(r.status));
  const current = items.find((r) => r.id === open) ?? null;

  return (
    <div className="flex min-w-0 flex-1 overflow-hidden">
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-6 py-8">
          <div className="mb-6 flex items-end gap-4">
            <div className="min-w-0 flex-1">
              <h1 className="text-xl font-semibold tracking-tight">Връщане / Замяна</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Пращаш на клиента линк от разговора (бутонът <PackageOpen className="inline size-3.5" /> до „Изпрати“), той избира какво връща или заменя, а заявката идва тук.
                {test && " Тест мод: виждаш само тест заявките."}
              </p>
            </div>
            <ManualReturn />
          </div>

          {test && demo.length > 0 && <CustomerDemo cases={demo} />}

          <div className="mb-4 flex flex-wrap gap-1.5">
            {TABS.map((t) => {
              const n = items.filter((r) => t.match(r.status)).length;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-[13px] transition",
                    tab === t.id ? "border-zinc-900 bg-zinc-900 text-white" : "bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t.label}
                  <span className={cn("ml-1.5 tabular-nums", tab === t.id ? "text-white/60" : "text-muted-foreground/70")}>{n}</span>
                </button>
              );
            })}
          </div>

          {shown.length ? (
            <div className="overflow-hidden rounded-xl border bg-background shadow-xs">
              {shown.map((r) => {
                const st = STATUS[r.status];
                const items = r.choice?.items ?? [];
                const exch = items.filter((i) => i.action === "exchange").length;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setOpen(r.id)}
                    className="flex w-full items-center gap-4 border-b px-4 py-3 text-left transition last:border-0 hover:bg-muted/40"
                  >
                    <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", st.tone)}>
                      <st.icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-sm font-medium">
                        {r.customerName}
                        <span className="font-mono text-xs font-normal text-muted-foreground">
                          {r.number} · {r.orderName}
                        </span>
                      </span>
                      <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                        {r.storeName && <span className="size-1.5 shrink-0 rounded-full" style={{ background: r.storeColor ?? "#999" }} />}
                        {r.storeName}
                        {items.length > 0 && (
                          <>
                            {" · "}
                            {items.length - exch > 0 && `${items.length - exch} за връщане`}
                            {items.length - exch > 0 && exch > 0 && ", "}
                            {exch > 0 && `${exch} за замяна`}
                          </>
                        )}
                        {r.choice?.items.some((i) => i.reason === "defect" || i.reason === "wrong_item") && <span className="text-amber-700">· дефект/грешен</span>}
                      </span>
                    </span>
                    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-medium", st.tone)}>{st.label}</span>
                    <span className="w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{day(r.submittedAt ?? r.createdAt)}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">Няма заявки тук.</div>
          )}
        </div>
      </div>
      {current && <Detail key={current.id} r={current} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Detail({ r, onClose }: { r: ReturnListItem; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState(r.agentNote ?? "");
  const [photo, setPhoto] = useState<string | null>(null);
  const st = STATUS[r.status];
  const lines = new Map(r.lines.map((l) => [l.id, l]));
  const money = (a: string, q = 1) => new Intl.NumberFormat("bg-BG", { style: "currency", currency: r.currency ?? "EUR" }).format(Number(a) * q);
  const refund = (r.choice?.items ?? []).filter((i) => i.action === "refund").reduce((s, i) => s + Number(lines.get(i.lineId)?.price ?? 0) * i.quantity, 0);

  const move = (status: "approved" | "rejected" | "received" | "done") =>
    start(async () => {
      const res = await moveReturn(r.id, status, note);
      if (!res.ok) return void toast.error(res.error);
      toast.success(STATUS[status].label);
      router.refresh();
    });

  const late = r.deadline && r.submittedAt && new Date(r.submittedAt) > new Date(r.deadline);

  return (
    <aside className="animate-in slide-in-from-right-8 fade-in flex w-[420px] shrink-0 flex-col border-l bg-background duration-300">
      <div className="flex items-start gap-3 border-b p-4">
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold">{r.customerName}</div>
          <div className="font-mono text-xs text-muted-foreground">
            {r.number} · {r.orderName}
          </div>
        </div>
        <span className={cn("rounded-full px-2 py-0.5 text-[11.5px] font-medium", st.tone)}>{st.label}</span>
        <Button size="icon-sm" variant="ghost" onClick={onClose} aria-label="Затвори">
          <X />
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-sm">
        <div className="grid grid-cols-3 gap-2 text-xs">
          <Fact label="Доставена" value={r.deliveredAt ? day(r.deliveredAt) : "не е потвърдено"} warn={!r.deliveredAt} />
          <Fact label="Срок до" value={day(r.deadline)} warn={!!late} />
          <Fact label="Доставката плаща" value={r.shippingPaidBy === "store" ? "магазинът" : r.shippingPaidBy === "customer" ? "клиентът" : "—"} />
        </div>

        {r.status === "sent" ? (
          <p className="rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">Клиентът още не е попълнил формата. Линкът важи до {day(r.expiresAt)}.</p>
        ) : (
          <>
            <div className="space-y-2">
              {(r.choice?.items ?? []).map((i) => {
                const l = lines.get(i.lineId);
                const pics = r.photos.filter((p) => p.lineId === i.lineId);
                return (
                  <div key={i.lineId} className="rounded-xl border p-3">
                    <div className="flex items-center gap-3">
                      {l?.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={l.image} alt="" className="size-12 shrink-0 rounded-lg bg-muted object-cover" />
                      ) : (
                        <span className="size-12 shrink-0 rounded-lg bg-muted" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">
                          {i.quantity}× {l?.title}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {l?.variantTitle} · {l ? money(l.price, i.quantity) : ""}
                        </div>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                      <span className={cn("rounded-full px-2 py-0.5", i.reason === "defect" || i.reason === "wrong_item" ? "bg-amber-100 text-amber-800" : "bg-muted")}>{REASON[i.reason]}</span>
                      {i.action === "exchange" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-sky-800">
                          <RefreshCw className="size-3" /> Замяна → {i.exchange?.title}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">
                          <Wallet className="size-3" /> Връщане на парите
                        </span>
                      )}
                    </div>
                    {i.note && <p className="mt-2 rounded-lg bg-muted/50 p-2 text-xs">„{i.note}“</p>}
                    {pics.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {pics.map((p) => (
                          <button key={p.id} type="button" onClick={() => setPhoto(p.id)} className="overflow-hidden rounded-lg ring-1 ring-black/10 transition hover:ring-2 hover:ring-indigo-400">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`/api/returns/photo/${p.id}`} alt="" className="size-16 object-cover" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="rounded-xl border p-3">
              <div className="flex items-center gap-2 font-medium">
                {r.choice?.shipping.method === "courier" ? <Truck className="size-4 text-muted-foreground" /> : <MapPin className="size-4 text-muted-foreground" />}
                {r.choice?.shipping.method === "courier" ? "Куриер да вземе пратката" : "Клиентът праща от локър"}
              </div>
              {r.choice?.shipping.method === "courier" && (
                <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                  <div>{r.choice.shipping.address}</div>
                  <div>
                    тел. {r.choice.shipping.phone}
                    {r.choice.shipping.date && ` · удобна дата ${r.choice.shipping.date}`}
                  </div>
                </div>
              )}
            </div>

            {r.choice?.comment && <p className="rounded-xl bg-muted/50 p-3 text-xs">Коментар: „{r.choice.comment}“</p>}
            {refund > 0 && (
              <p className="text-xs text-muted-foreground">
                За връщане на клиента: <b className="text-foreground">{money(String(refund))}</b>
                {r.shippingPaidBy === "customer" && " (без доставката, която е за негова сметка)"}
              </p>
            )}
          </>
        )}

        {r.conversationId && (
          <Link href={`/inbox?c=${r.conversationId}`} className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:underline">
            <MessageSquare className="size-3.5" /> Отвори разговора
          </Link>
        )}

        {r.status !== "sent" && (
          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">Бележка на екипа (вижда се само тук)</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="w-full resize-none rounded-lg border bg-background px-2.5 py-2 text-sm outline-none focus:border-indigo-400" />
          </label>
        )}
      </div>

      {r.status !== "sent" && r.status !== "done" && r.status !== "rejected" && (
        <div className="flex flex-wrap gap-2 border-t p-3">
          {r.status === "submitted" && (
            <>
              <Button className="flex-1 bg-indigo-600 hover:bg-indigo-700" disabled={pending} onClick={() => move("approved")}>
                {pending ? <Loader2 className="animate-spin" /> : <Check />} Одобри
              </Button>
              <Button variant="outline" className="text-red-600 hover:text-red-700" disabled={pending} onClick={() => move("rejected")}>
                <Ban /> Откажи
              </Button>
            </>
          )}
          {r.status === "approved" && (
            <Button className="flex-1" disabled={pending} onClick={() => move("received")}>
              <PackageCheck /> Пратката е получена
            </Button>
          )}
          {r.status === "received" && (
            <Button className="flex-1 bg-emerald-600 hover:bg-emerald-700" disabled={pending} onClick={() => move("done")}>
              <CheckCheck /> Приключи (парите са върнати / замяната е пратена)
            </Button>
          )}
        </div>
      )}

      <Dialog open={!!photo} onOpenChange={(o) => !o && setPhoto(null)}>
        <DialogContent showCloseButton={false} className="w-auto max-w-[92vw] gap-0 rounded-none border-0 bg-transparent p-0 shadow-none ring-0">
          <DialogTitle className="sr-only">Снимка</DialogTitle>
          {photo && (
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/returns/photo/${photo}`} alt="" className="max-h-[88vh] max-w-[92vw] rounded-xl object-contain shadow-2xl" />
              <a href={`/api/returns/photo/${photo}`} target="_blank" rel="noreferrer" className="absolute -top-3 right-8 flex size-8 items-center justify-center rounded-full bg-white text-zinc-700 shadow-lg" aria-label="Отвори">
                <ExternalLink className="size-4" />
              </a>
              <button type="button" onClick={() => setPhoto(null)} className="absolute -top-3 -right-3 flex size-8 items-center justify-center rounded-full bg-white text-zinc-700 shadow-lg" aria-label="Затвори">
                <X className="size-4" />
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </aside>
  );
}

function Fact({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className={cn("rounded-lg border p-2", warn && "border-amber-200 bg-amber-50")}>
      <div className="text-[10.5px] text-muted-foreground">{label}</div>
      <div className={cn("font-medium", warn && "text-amber-800")}>{value}</div>
    </div>
  );
}
