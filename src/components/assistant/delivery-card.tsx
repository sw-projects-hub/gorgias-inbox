"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlarmClock, ArrowRight, Ban, Check, ChevronDown, Loader2, MapPin, RefreshCw, Send, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ArrivingArt, PickupArt, ReminderArt } from "./delivery-scene";
import { DeliveryLog } from "./delivery-log";
import type { NoticeKind } from "@/db/schema";
import type { Notice } from "@/lib/notices/service";
import { cn } from "@/lib/utils";
import { approveNotices, dismissNotices, scanNow } from "@/app/(app)/notices/actions";

const KIND: Record<NoticeKind, { label: string; hint: string; tone: string; tile: string; ring: string; glow: string; icon: typeof Truck; Art: typeof ArrivingArt }> = {
  arriving: { label: "Пристига скоро", hint: "до 1–2 дни", tone: "bg-sky-50 text-sky-700", tile: "from-sky-50 to-white", ring: "ring-sky-400", glow: "bg-sky-300/45", icon: Truck, Art: ArrivingArt },
  at_pickup: { label: "Чака в офис / автомат", hint: "клиентът да я вземе", tone: "bg-amber-50 text-amber-800", tile: "from-amber-50 to-white", ring: "ring-amber-400", glow: "bg-amber-300/45", icon: MapPin, Art: PickupArt },
  pickup_reminder: { label: "Напомняне", hint: "преди да се върне", tone: "bg-rose-50 text-rose-700", tile: "from-rose-50 to-white", ring: "ring-rose-400", glow: "bg-rose-300/45", icon: AlarmClock, Art: ReminderArt },
};
const SHOWN = 8; // rows shown before "show all"
const LANG: Record<string, string> = { bg: "🇧🇬", en: "🇬🇧", sk: "🇸🇰", cs: "🇨🇿", pl: "🇵🇱", hu: "🇭🇺", hr: "🇭🇷", lt: "🇱🇹", el: "🇬🇷", it: "🇮🇹" };

/** Кейси's delivery notices on the start page: an animated truck, what's due today, approve in one click. */
export function DeliveryCard({
  notices,
  log,
  lastScan,
  test,
  gorgiasDomain,
}: {
  notices: Notice[];
  log: Notice[];
  lastScan: { at: string; checked: number } | null;
  test: boolean;
  gorgiasDomain: string | null;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<NoticeKind | null>(null);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [busy, start] = useTransition();
  const [scanning, setScanning] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);

  const counts = (Object.keys(KIND) as NoticeKind[]).map((k) => ({ k, n: notices.filter((x) => x.kind === k).length }));
  const list = notices.filter((n) => !filter || n.kind === filter);
  const chosen = list.filter((n) => !off.has(n.id)).map((n) => n.id);
  const empty = notices.length === 0;

  const send = () =>
    start(async () => {
      const r = await approveNotices(chosen);
      if (!r.ok) return void toast.error(r.error);
      (r.failed ? toast.warning : toast.success)(`🚚 Изпратени: ${r.sent}`, {
        description:
          [r.skipped && `${r.skipped} пропуснати (пратката вече не е в това състояние)`, r.failed && `${r.failed} с грешка, виж лога отдолу`].filter(Boolean).join(" · ") ||
          undefined,
      });
      setOff(new Set());
      router.refresh();
    });
  /** Sends one notice from its own row. */
  const sendOne = async (n: Notice) => {
    setSendingId(n.id);
    const r = await approveNotices([n.id]);
    setSendingId(null);
    if (!r.ok) return void toast.error(r.error);
    if (r.sent) toast.success(`🚚 Изпратено до ${n.customerName}`, { description: `${n.orderName} · ${n.customerEmail}` });
    else if (r.skipped) toast.warning(`Пропуснато: ${n.orderName}`, { description: "Пратката вече не е в това състояние (доставена, взета или върната)." });
    else toast.error(`Грешка при ${n.orderName}`, { description: r.errors[0] });
    if (open === n.id) setOpen(null);
    router.refresh();
  };
  const skip = () =>
    start(async () => {
      const r = await dismissNotices(chosen);
      if (!r.ok) return void toast.error(r.error);
      router.refresh();
    });
  const scan = async () => {
    setScanning(true);
    const r = await scanNow();
    setScanning(false);
    if (!r.ok) return void toast.error(r.error);
    toast.success(`Проверени ${r.checked} пратки · нови известия: ${r.created}`);
    router.refresh();
  };
  const toggle = (id: string) =>
    setOff((s) => {
      const x = new Set(s);
      if (x.has(id)) x.delete(id);
      else x.add(id);
      return x;
    });

  return (
    <section id="deliveries" className="scroll-mt-6 overflow-hidden rounded-3xl border bg-background shadow-xs">
      <div className="delivery-art space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold tracking-tight">Известия за доставка</h2>
            <p className="text-xs text-muted-foreground">
              {empty ? "Няма нищо за пращане сега 🎉" : `${notices.length} ${notices.length === 1 ? "имейл чака" : "имейла чакат"} твоето „Изпрати“`}
              {lastScan && (
                <>
                  {" · "}
                  {test ? "Тест мод · " : ""}проверени {lastScan.checked} пратки в {new Date(lastScan.at).toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" })}
                </>
              )}
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => void scan()} disabled={scanning} className="text-muted-foreground">
            <RefreshCw className={cn(scanning && "animate-spin")} /> {scanning ? (test ? "Проверявам…" : "Проверявам… (няколко минути)") : "Провери сега"}
          </Button>
          <Link href="/notices" className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline">
            Всички <ArrowRight className="size-3" />
          </Link>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {counts.map(({ k, n }) => {
            const K = KIND[k];
            return (
              <button
                key={k}
                type="button"
                disabled={!n}
                onClick={() => {
                  setFilter(filter === k ? null : k);
                  setAll(false);
                }}
                className={cn(
                  "group relative overflow-hidden rounded-2xl border bg-gradient-to-b px-4 pt-3 pb-3.5 text-left transition",
                  K.tile,
                  n ? "hover:-translate-y-0.5 hover:shadow-md" : "opacity-55",
                  filter === k && cn("ring-2", K.ring),
                )}
              >
                <div className={cn("pointer-events-none absolute -top-10 left-1/2 h-36 w-56 -translate-x-1/2 rounded-full blur-3xl", K.glow)} />
                <div className="relative">
                  <K.Art active={n > 0} />
                </div>
                <div className="relative mt-1 flex items-baseline gap-2">
                  <span className="text-3xl font-semibold tabular-nums">{n}</span>
                  <span className="text-[13.5px] font-medium">{K.label}</span>
                </div>
                <div className="relative text-[11.5px] text-muted-foreground">{K.hint}</div>
              </button>
            );
          })}
        </div>

        {!empty && (
          <>
            <div className="divide-y overflow-hidden rounded-2xl border">
              {(all ? list : list.slice(0, SHOWN)).map((n, i) => {
                const K = KIND[n.kind];
                const on = !off.has(n.id);
                const expanded = open === n.id;
                return (
                  <div key={n.id} className="animate-in fade-in slide-in-from-bottom-1" style={{ animationDelay: `${i * 40}ms`, animationFillMode: "backwards" }}>
                    <div className={cn("flex items-center gap-2.5 px-3 py-2.5 transition", !on && "opacity-50")}>
                      <button
                        type="button"
                        aria-label="Избери"
                        onClick={() => toggle(n.id)}
                        className={cn("flex size-4.5 shrink-0 items-center justify-center rounded border transition", on ? "border-indigo-600 bg-indigo-600 text-white" : "border-zinc-300")}
                      >
                        {on && <Check className="size-3" strokeWidth={3} />}
                      </button>
                      <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg", K.tone)}>
                        <K.icon className="size-3.5" />
                      </span>
                      <button type="button" onClick={() => setOpen(expanded ? null : n.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 text-[13px] font-medium">
                            <span>{LANG[n.lang] ?? "🌍"}</span>
                            <span className="truncate">{n.customerName}</span>
                            <span className="shrink-0 font-mono text-[11px] font-normal text-muted-foreground">{n.orderName}</span>
                          </span>
                          <span className="block truncate text-[11.5px] text-muted-foreground">
                            {n.courier} · {n.reason}
                            {n.codAmount && <> · 💶 {n.codAmount}</>}
                          </span>
                        </span>
                        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition", expanded && "rotate-180")} />
                      </button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy || !!sendingId}
                        onClick={() => void sendOne(n)}
                        className="h-7 shrink-0 gap-1 rounded-full px-2.5 text-[12px] text-indigo-700 hover:bg-indigo-50 hover:text-indigo-800"
                        title={`Изпрати само на ${n.customerName}`}
                      >
                        {sendingId === n.id ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />} Изпрати
                      </Button>
                    </div>
                    {expanded && (
                      <div className="animate-in fade-in border-t bg-muted/30 px-4 py-3">
                        <div className="mb-1 text-[11px] text-muted-foreground">До: {n.customerEmail}</div>
                        <div className="mb-1.5 text-[13px] font-semibold">{n.subject}</div>
                        <p className="text-[12.5px] leading-relaxed whitespace-pre-line text-zinc-700">{n.body}</p>
                        <div className="mt-3 flex items-center gap-3">
                          <Link href="/notices" className="text-[11.5px] text-indigo-600 hover:underline">
                            Редактирай текста →
                          </Link>
                          <Button
                            size="sm"
                            disabled={busy || !!sendingId}
                            onClick={() => void sendOne(n)}
                            className="ml-auto bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700"
                          >
                            {sendingId === n.id ? <Loader2 className="animate-spin" /> : <Send />} Изпрати този имейл
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {list.length > SHOWN && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setAll(!all)}
                  className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
                >
                  {all ? "Покажи по-малко" : `Покажи всички (${list.length})`}
                  <ChevronDown className={cn("size-3.5 transition", all && "rotate-180")} />
                </button>
              </div>
            )}
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" disabled={busy || !chosen.length} onClick={skip} className="text-muted-foreground">
                <Ban /> Пропусни
              </Button>
              <Button className="ml-auto bg-gradient-to-r from-indigo-600 to-violet-600 shadow-md hover:from-indigo-700 hover:to-violet-700" disabled={busy || !chosen.length} onClick={send}>
                {busy ? <Loader2 className="animate-spin" /> : <Send />} Изпрати {chosen.length} {chosen.length === 1 ? "имейл" : "имейла"}
              </Button>
            </div>
          </>
        )}
        {log.length > 0 && <DeliveryLog log={log} gorgiasDomain={gorgiasDomain} />}
      </div>
    </section>
  );
}
