"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Clock, Loader2, MapPin, PackageX, RefreshCw, Truck, Undo2 } from "lucide-react";
import type { Tracking, TrackingState } from "@/lib/tracking";
import { cn } from "@/lib/utils";

const LOOK: Record<TrackingState, { label: string; tone: string; icon: typeof Truck }> = {
  delivered: { label: "Доставена", tone: "bg-emerald-50 text-emerald-700", icon: CheckCircle2 },
  out_for_delivery: { label: "При куриера за доставка", tone: "bg-sky-50 text-sky-700", icon: Truck },
  at_pickup_point: { label: "Чака в офис / автомат", tone: "bg-amber-50 text-amber-800", icon: MapPin },
  problem: { label: "Проблем с доставката", tone: "bg-red-50 text-red-700", icon: PackageX },
  returning: { label: "Връща се към нас", tone: "bg-red-50 text-red-700", icon: Undo2 },
  in_transit: { label: "В път", tone: "bg-indigo-50 text-indigo-700", icon: Truck },
  not_shipped: { label: "Още не е тръгнала", tone: "bg-zinc-100 text-zinc-600", icon: Clock },
};

const when = (at: string) => {
  const d = new Date(at.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? at : d.toLocaleString("bg-BG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

type Item = { number: string | null; url: string | null; company: string | null };

/** The order's shipments with their live tracking history (read from the tracking page, cached on the server). */
type Eta = { from: string; to: string; late: boolean } | null;

export function TrackingBox({ items, shop, ordered, country }: { items: Item[]; shop: string | null; ordered: string; country: string | null }) {
  const numbers = items.map((t) => t.number).filter((n): n is string => !!n);
  const key = numbers.join(",");
  const extra = `&shop=${encodeURIComponent(shop ?? "")}&ordered=${encodeURIComponent(ordered)}&country=${encodeURIComponent(country ?? "")}`;
  const [data, setData] = useState<Record<string, Tracking & { eta: Eta }> | null>(null);
  const [loading, setLoading] = useState(numbers.length > 0);
  const [open, setOpen] = useState<string | null>(null);

  const load = async (fresh: boolean) => {
    if (!key) return;
    setLoading(true);
    const q = key.split(",").map((n) => `n=${encodeURIComponent(n)}`).join("&");
    const r = await fetch(`/api/tracking?${q}${extra}${fresh ? "&fresh=1" : ""}`).catch(() => null);
    setData(r?.ok ? await r.json() : {});
    setLoading(false);
  };

  useEffect(() => {
    let live = true;
    if (!key) return;
    const q = key.split(",").map((n) => `n=${encodeURIComponent(n)}`).join("&");
    fetch(`/api/tracking?${q}${extra}`)
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((j) => {
        if (!live) return;
        setData(j);
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [key, extra]);

  return (
    <div className="space-y-1.5">
      {items.map((t, i) => {
        const tr = t.number ? data?.[t.number] : undefined;
        const look = tr ? LOOK[tr.facts.state] : null;
        const expanded = open === t.number;
        return (
          <div key={i} className="rounded-md border bg-background">
            <div className="flex items-center gap-1.5 px-2 py-1.5 text-[11.5px]">
              <Truck className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">
                {(tr?.courier ?? t.company) && <span className="text-muted-foreground">{tr?.courier ?? t.company} · </span>}
                {t.url || tr ? (
                  <a href={t.url ?? tr!.pageUrl} target="_blank" rel="noreferrer" className="font-medium text-indigo-600 hover:underline">
                    {t.number ?? "проследи"}
                  </a>
                ) : (
                  <span className="font-medium">{t.number}</span>
                )}
              </span>
              {loading && !tr && <Loader2 className="size-3 animate-spin text-muted-foreground" />}
              {tr && (
                <button
                  type="button"
                  title="Обнови от куриера"
                  onClick={() => void load(true)}
                  className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <RefreshCw className={cn("size-3", loading && "animate-spin")} />
                </button>
              )}
            </div>
            {tr && look && (
              <>
                <button type="button" onClick={() => setOpen(expanded ? null : t.number)} className="flex w-full items-start gap-1.5 border-t px-2 py-1.5 text-left text-[11.5px] hover:bg-muted/40">
                  <span className={cn("inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-px font-medium", look.tone)}>
                    <look.icon className="size-3" />
                    {look.label}
                  </span>
                  <span className="min-w-0 flex-1 text-muted-foreground">
                    {tr.facts.last && (
                      <>
                        {tr.facts.last.details ?? tr.facts.last.status} · {when(tr.facts.last.at)}
                      </>
                    )}
                  </span>
                  <ChevronDown className={cn("mt-0.5 size-3 shrink-0 text-muted-foreground transition", expanded && "rotate-180")} />
                </button>
                {tr.eta && !tr.facts.stuck && (
                  <div className={cn("flex items-center gap-1.5 border-t px-2 py-1 text-[11px]", tr.eta.late ? "bg-amber-50 text-amber-800" : "text-muted-foreground")}>
                    <Clock className="size-3 shrink-0" />
                    {tr.eta.late ? "Закъснява спрямо обичайното за магазина" : <>Очаквано: <b className="font-medium text-foreground">{tr.eta.from === tr.eta.to ? tr.eta.from : `${tr.eta.from} – ${tr.eta.to}`}</b></>}
                  </div>
                )}
                {tr.facts.stuck && (
                  <div className="flex items-center gap-1.5 border-t bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                    <AlertTriangle className="size-3 shrink-0" />
                    Няма движение {tr.facts.daysSinceMove} дни: може да е заседнала, провери с куриера.
                  </div>
                )}
                {expanded && (
                  <ol className="animate-in fade-in max-h-64 space-y-1.5 overflow-y-auto border-t px-2 py-2">
                    {[...tr.events].reverse().map((e, k) => (
                      <li key={k} className="relative pl-3.5 text-[11px]">
                        <span className={cn("absolute top-1 left-0 size-1.5 rounded-full", k === 0 ? "bg-indigo-500" : "bg-zinc-300")} />
                        <div className={cn(k === 0 ? "font-medium" : "text-muted-foreground")}>
                          {e.status}
                          {e.details && <span className="font-normal"> · {e.details}</span>}
                        </div>
                        <div className="text-[10.5px] text-muted-foreground/80">{when(e.at)}</div>
                      </li>
                    ))}
                    {tr.carrierUrl && (
                      <li>
                        <a href={tr.carrierUrl} target="_blank" rel="noreferrer" className="text-[11px] text-indigo-600 hover:underline">
                          Страницата на куриера →
                        </a>
                      </li>
                    )}
                  </ol>
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
