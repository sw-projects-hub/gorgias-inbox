"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlarmClock, Ban, Check, ChevronDown, Loader2, MapPin, RefreshCw, Send, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { NoticeKind } from "@/db/schema";
import type { Notice } from "@/lib/notices/service";
import { cn } from "@/lib/utils";
import { approveNotices, dismissNotices, saveNotice, scanNow } from "./actions";

const KIND: Record<NoticeKind, { label: string; tone: string; icon: typeof Truck }> = {
  arriving: { label: "Пристига скоро", tone: "bg-sky-50 text-sky-700", icon: Truck },
  at_pickup: { label: "Чака в офис / автомат", tone: "bg-amber-50 text-amber-800", icon: MapPin },
  pickup_reminder: { label: "Напомняне преди връщане", tone: "bg-red-50 text-red-700", icon: AlarmClock },
};

const LANG: Record<string, string> = { bg: "🇧🇬", en: "🇬🇧", sk: "🇸🇰", cs: "🇨🇿", pl: "🇵🇱", hu: "🇭🇺", hr: "🇭🇷", lt: "🇱🇹", el: "🇬🇷", it: "🇮🇹" };

const TABS = [
  { id: "pending", label: "За одобрение" },
  { id: "sent", label: "Изпратени" },
  { id: "other", label: "Пропуснати / грешки" },
] as const;

const when = (d: Date | string) => new Date(d).toLocaleString("bg-BG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function NoticesBoard({ items, test, lastScan }: { items: Notice[]; test: boolean; lastScan: { at: string; checked: number; created: number } | null }) {
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("pending");
  const pending = items.filter((n) => n.status === "pending");
  const [off, setOff] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [scanning, setScanning] = useState(false);

  const shown = items.filter((n) => (tab === "pending" ? n.status === "pending" : tab === "sent" ? n.status === "sent" : n.status === "skipped" || n.status === "failed"));
  const chosen = pending.filter((n) => !off.has(n.id)).map((n) => n.id);

  const send = () =>
    start(async () => {
      const r = await approveNotices(chosen);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`Изпратени: ${r.sent}`, { description: [r.skipped && `${r.skipped} пропуснати (пратката вече не е в това състояние)`, r.failed && `${r.failed} с грешка`].filter(Boolean).join(" · ") || undefined });
      router.refresh();
    });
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
    toast.success(`Проверени ${r.checked} пратки, нови известия: ${r.created}`);
    router.refresh();
  };

  return (
    <div className="min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-4xl px-6 py-8">
        <div className="mb-6 flex items-end gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold tracking-tight">Известия за доставка</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Всяка сутрин Кейси проверява тракинга на пратките и подготвя имейли до клиентите: когато пратката пристига до 1–2 дни, когато чака в офис / автомат, и напомняне след 3 дни. Тръгват само след като ги одобриш.
              {test && " Тест мод: примерни известия, които отиват само в тест разговорите."}
            </p>
            {lastScan && (
              <p className="mt-1 text-xs text-muted-foreground">
                Последна проверка: {when(lastScan.at)} · {lastScan.checked} пратки · {lastScan.created} нови известия
              </p>
            )}
          </div>
          <Button variant="outline" size="sm" onClick={() => void scan()} disabled={scanning}>
            <RefreshCw className={cn(scanning && "animate-spin")} /> {scanning ? "Проверявам… (няколко минути)" : "Провери сега"}
          </Button>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          {TABS.map((t) => {
            const n = t.id === "pending" ? pending.length : items.filter((x) => (t.id === "sent" ? x.status === "sent" : x.status === "skipped" || x.status === "failed")).length;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn("rounded-full border px-3 py-1 text-[13px] transition", tab === t.id ? "border-zinc-900 bg-zinc-900 text-white" : "bg-background text-muted-foreground hover:text-foreground")}
              >
                {t.label}
                <span className={cn("ml-1.5 tabular-nums", tab === t.id ? "text-white/60" : "text-muted-foreground/70")}>{n}</span>
              </button>
            );
          })}
          {tab === "pending" && pending.length > 0 && (
            <div className="ml-auto flex items-center gap-2">
              <Button variant="ghost" size="sm" disabled={busy || !chosen.length} onClick={skip}>
                <Ban /> Пропусни
              </Button>
              <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700" disabled={busy || !chosen.length} onClick={send}>
                {busy ? <Loader2 className="animate-spin" /> : <Send />} Изпрати избраните ({chosen.length})
              </Button>
            </div>
          )}
        </div>

        {shown.length ? (
          <div className="overflow-hidden rounded-xl border bg-background shadow-xs">
            {shown.map((n) => {
              const k = KIND[n.kind];
              const expanded = open === n.id;
              const selected = !off.has(n.id);
              return (
                <div key={n.id} className="border-b last:border-0">
                  <div className="flex items-center gap-3 px-4 py-3">
                    {n.status === "pending" && (
                      <button
                        type="button"
                        aria-label="Избери"
                        onClick={() =>
                          setOff((s) => {
                            const x = new Set(s);
                            if (x.has(n.id)) x.delete(n.id);
                            else x.add(n.id);
                            return x;
                          })
                        }
                        className={cn("flex size-4.5 shrink-0 items-center justify-center rounded border transition", selected ? "border-indigo-600 bg-indigo-600 text-white" : "border-zinc-300")}
                      >
                        {selected && <Check className="size-3" strokeWidth={3} />}
                      </button>
                    )}
                    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium", k.tone)}>
                      <k.icon className="size-3" />
                      {k.label}
                    </span>
                    <button type="button" onClick={() => setOpen(expanded ? null : n.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-sm font-medium">
                          <span>{LANG[n.lang] ?? "🌍"}</span>
                          <span className="truncate">{n.customerName}</span>
                          <span className="shrink-0 font-mono text-xs font-normal text-muted-foreground">{n.orderName}</span>
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {n.shopName} · {n.courier} · {n.reason}
                          {n.codAmount && <> · наложен платеж {n.codAmount}</>}
                        </span>
                        {n.error && <span className="block truncate text-xs text-red-700">{n.error}</span>}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">{when(n.decidedAt ?? n.createdAt)}</span>
                      <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition", expanded && "rotate-180")} />
                    </button>
                  </div>
                  {expanded && <Preview key={n.id} n={n} />}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
            {tab === "pending" ? "Няма известия за одобрение. Цъкни „Провери сега“, за да провериш пратките." : "Няма нищо тук."}
          </div>
        )}
      </div>
    </div>
  );
}

function Preview({ n }: { n: Notice }) {
  const router = useRouter();
  const [subject, setSubject] = useState(n.subject);
  const [body, setBody] = useState(n.body);
  const [saving, start] = useTransition();
  const editable = n.status === "pending";
  const dirty = subject !== n.subject || body !== n.body;
  return (
    <div className="animate-in fade-in space-y-2 border-t bg-muted/30 px-4 py-3">
      <div className="text-xs text-muted-foreground">
        До: {n.customerEmail} · пратка {n.trackingNumber}
      </div>
      <input
        value={subject}
        readOnly={!editable}
        onChange={(e) => setSubject(e.target.value)}
        className="h-9 w-full rounded-md border bg-background px-2.5 text-sm font-medium outline-none focus:border-indigo-400"
      />
      <textarea
        value={body}
        readOnly={!editable}
        onChange={(e) => setBody(e.target.value)}
        rows={Math.min(14, body.split("\n").length + 1)}
        className="w-full resize-y rounded-md border bg-background px-2.5 py-2 text-sm outline-none focus:border-indigo-400"
      />
      {editable && dirty && (
        <div className="flex justify-end">
          <Button
            size="sm"
            disabled={saving}
            onClick={() =>
              start(async () => {
                const r = await saveNotice(n.id, subject, body);
                if (!r.ok) return void toast.error(r.error);
                toast.success("Запазено");
                router.refresh();
              })
            }
          >
            Запази промените
          </Button>
        </div>
      )}
    </div>
  );
}
