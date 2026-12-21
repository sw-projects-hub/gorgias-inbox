"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  Building2,
  Globe2,
  Loader2,
  RefreshCw,
  Search,
  Store,
  Truck,
  X,
} from "lucide-react";
import type { ScanState, ShipmentStats, StatsFilter } from "@/lib/shipments/service";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { runShipmentScan, shipmentScanState } from "./actions";
import { RangePicker } from "./range-picker";
import { rangeText, type StatsRange } from "@/lib/shipments/range";
import { LOOK, ORDER, num, pct, type Counts, type Outcome } from "./look";
import { TrendChart } from "./trend-chart";

type Before = { total: number; counts: Counts; rate: number | null; from: string; to: string };
type Dim = "store" | "courier" | "country";
const MONTHS = [
  "яну",
  "фев",
  "мар",
  "апр",
  "май",
  "юни",
  "юли",
  "авг",
  "сеп",
  "окт",
  "ное",
  "дек",
];
const monthName = (k: string) => {
  const [y, m] = k.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
};
const day = (d: Date | string) =>
  new Date(d).toLocaleDateString("bg-BG", { day: "2-digit", month: "2-digit" });
const rateTone = (r: number | null) =>
  r === null
    ? "text-muted-foreground"
    : r >= 0.9
      ? "text-emerald-700"
      : r >= 0.8
        ? "text-amber-700"
        : "text-rose-700";

export function DeliveriesTab({
  stats,
  scan: initial,
  test,
  profile,
  range,
  today,
  filter,
  before,
}: {
  stats: ShipmentStats;
  scan: ScanState | null;
  test: boolean;
  profile: string | null;
  range: StatsRange;
  today: string;
  filter: StatsFilter;
  before: Before | null;
}) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [navigating, navigate] = useTransition();
  /** Changes the page's address (period, filters); the numbers stay on screen, dimmed, until the new ones arrive. */
  const go = (set: Record<string, string | null>) => {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(set)) {
      if (v === null) q.delete(k);
      else q.set(k, v);
    }
    navigate(() => router.push(`${path}?${q}`, { scroll: false }));
  };
  const toggle = (dim: Dim, key: string) => go({ [dim]: filter[dim] === key ? null : key });
  const active = (["store", "courier", "country"] as const).filter((d) => filter[d]);
  const [scan, setScan] = useState(initial);
  const [pending, start] = useTransition();
  const running = !!scan?.running;

  // While the scan runs: follow its progress and refresh the numbers as parcels come in.
  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      const s = await shipmentScanState();
      setScan(s);
      router.refresh();
    }, 4000);
    return () => clearInterval(t);
  }, [running, router]);

  const run = () =>
    start(async () => {
      const r = await runShipmentScan();
      if (!r.ok) return void toast.error(r.error);
      setScan(await shipmentScanState());
      toast.success(
        r.started ? "Започнах да проверявам пратките" : "Проверката вече върви",
      );
    });

  const c = stats.counts as Counts;
  const phase =
    scan?.phase === "orders"
      ? "Чета поръчките от Shopify"
      : scan?.phase === "tracking"
        ? "Отварям проследяванията"
        : scan?.phase === "ai"
          ? "Claude преглежда неясните"
          : scan?.phase === "details"
            ? "Допълвам сумите и датите"
            : "";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Пратките по дата на поръчката:{" "}
          <span className="font-medium text-foreground">{rangeText(range)}</span>
          {profile ? ` · профил ${profile}` : ""}. Success rate = взети ÷ (взети + невзети +
          изгубени); пътуващите още не се броят.
        </p>
        <div className="flex items-center gap-3">
          {scan?.finishedAt && !running && (
            <span className="text-xs text-muted-foreground">
              Последна проверка{" "}
              {new Date(scan.finishedAt).toLocaleString("bg-BG", {
                day: "2-digit",
                month: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          )}
          <Button size="sm" onClick={run} disabled={pending || running || test}>
            {running || pending ? (
              <Loader2 className="animate-spin" />
            ) : (
              <RefreshCw />
            )}{" "}
            {stats.total ? "Провери отново" : "Провери пратките"}
          </Button>
        </div>
      </div>

      <div className="sticky top-0 z-20 -mx-6 space-y-2 bg-zinc-50/90 px-6 py-2 backdrop-blur">
        <div className="flex flex-wrap items-center gap-3">
          <RangePicker range={range} today={today} go={go} />
          {navigating && <Loader2 className="size-4 animate-spin text-indigo-600" />}
        </div>
        {active.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <span className="text-muted-foreground">Само:</span>
            {active.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => go({ [d]: null })}
                className="flex items-center gap-1.5 rounded-full bg-indigo-600 py-1 pr-2 pl-2.5 font-medium text-white hover:bg-indigo-700"
              >
                {d === "store" ? <Store className="size-3.5" /> : d === "courier" ? <Truck className="size-3.5" /> : <Globe2 className="size-3.5" />}
                {filterName(d, filter[d]!, stats)}
                <X className="size-3.5 opacity-80" />
              </button>
            ))}
            {active.length > 1 && (
              <button
                type="button"
                onClick={() => go({ store: null, courier: null, country: null })}
                className="text-muted-foreground underline-offset-2 hover:underline"
              >
                Изчисти всички
              </button>
            )}
          </div>
        )}
      </div>

      {test && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          В тест мод няма истински пратки. Изключи тест мода, за да видиш
          статистиката.
        </p>
      )}
      {scan?.phase === "error" && !running && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
          {scan.error}
        </p>
      )}
      {running && (
        <div className="rounded-xl border bg-background p-4">
          <div className="mb-2 flex items-center justify-between text-sm">
            <span className="flex items-center gap-2 font-medium">
              <Loader2 className="size-4 animate-spin text-indigo-600" />{" "}
              {phase}
            </span>
            <span className="text-muted-foreground tabular-nums">
              {num(scan!.done)} / {num(scan!.total)}{" "}
              {scan!.phase === "orders" ? "магазина" : "пратки"}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
            <div
              className="h-full rounded-full bg-indigo-500 transition-all"
              style={{
                width: `${scan!.total ? (scan!.done / scan!.total) * 100 : 3}%`,
              }}
            />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Първият път отнема по-дълго: чета всяко проследяване. После четем
            само пратките, които още пътуват. Можеш да затвориш страницата.
          </p>
        </div>
      )}

      {!stats.total && !running && !test && (
        <div className="rounded-xl border border-dashed bg-background p-8 text-center">
          <Truck className="mx-auto mb-2 size-8 text-indigo-500" />
          {scan?.finishedAt ? (
            <>
              <p className="font-medium">Няма пратки за този избор</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Пробвай по-дълъг период{active.length ? " или махни филтъра" : ""}.
              </p>
            </>
          ) : (
            <>
              <p className="font-medium">Още няма данни за пратките</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Натисни „Провери пратките“: ще отворя проследяването на всяка
                поръчка от последните 6 месеца.
              </p>
            </>
          )}
        </div>
      )}

      {stats.total > 0 && (
        <div className={cn("space-y-6 transition-opacity", navigating && "opacity-50")}>
          {/* Headline + the four outcomes, each against the period before */}
          <div className="grid gap-3 md:grid-cols-[1.2fr_repeat(4,1fr)]">
            <div className="rounded-xl border bg-background p-4 shadow-xs">
              <div className="text-[12px] font-medium text-muted-foreground">
                Success delivery rate
              </div>
              <div
                className={cn(
                  "mt-1 text-5xl font-semibold tracking-tight",
                  rateTone(stats.rate ?? null),
                )}
              >
                {pct(stats.rate ?? null)}
              </div>
              <Delta
                now={stats.rate ?? null}
                then={before?.rate ?? null}
                good="up"
                before={before}
              />
              <div className="mt-1 text-xs text-muted-foreground">
                от {num(stats.ended ?? 0)} приключили · {num(stats.total)}{" "}
                пратки общо
              </div>
            </div>
            {ORDER.map((o) => {
              const L = LOOK[o];
              const share = (x: { counts: Counts; total: number } | null) =>
                x && x.total ? x.counts[o] / x.total : null;
              return (
                <div
                  key={o}
                  className="rounded-xl border bg-background p-4 shadow-xs"
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        "flex size-8 items-center justify-center rounded-lg",
                        L.tile,
                      )}
                    >
                      <L.icon className="size-4" />
                    </span>
                    <span className="text-2xl font-semibold">{num(c[o])}</span>
                  </div>
                  <div className="mt-2 text-sm font-medium">{L.label}</div>
                  <div className="text-xs text-muted-foreground">
                    {L.hint} · {Math.round((share(stats) ?? 0) * 100)}%
                  </div>
                  <Delta
                    now={share(stats)}
                    then={share(before)}
                    good={GOOD[o]}
                    before={before}
                    small
                  />
                </div>
              );
            })}
          </div>

          <TrendChart
            days={stats.days}
            from={range.from}
            to={range.to}
            average={stats.rate ?? null}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Legend />
            <span className="text-[11.5px] text-muted-foreground">
              Цъкни ред, за да видиш само него навсякъде.
            </span>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Rows title="По магазин" icon={Store} dim="store" rows={stats.stores} selected={filter.store} onPick={toggle} />
            <Rows title="По куриер" icon={Truck} dim="courier" rows={stats.couriers} selected={filter.courier} onPick={toggle} />
            <Rows title="По държава" icon={Globe2} dim="country" rows={stats.countries} selected={filter.country} onPick={toggle} />
            <section className="flex flex-col justify-center gap-2 rounded-xl border border-dashed bg-background/60 p-4 text-[12.5px] text-muted-foreground">
              <p className="font-medium text-foreground">Как се чете</p>
              <p>Лентата е делът на всеки изход в групата, числото до нея е колко пратки има, а вдясно е success rate.</p>
              <p>Цъкни магазин, куриер или държава и цялата страница, графиката и списъците, ще показват само него. Може да комбинираш, напр. магазин + куриер.</p>
              <p>Последните 2–3 седмици са непълни: много пратки още пътуват, а невзетите се връщат по-късно, затова там rate-ът изглежда по-висок.</p>
            </section>
          </div>

          <MoneySection money={stats.money} />
          <ReasonsSection reasons={stats.reasons} />
          <TimesSection times={stats.times} />

          <div className="grid gap-4 lg:grid-cols-2">
            <ParcelList
              title="Вероятно изгубени"
              tone="text-rose-700"
              items={stats.lost}
              empty="Няма изгубени пратки."
            />
            <ParcelList
              title="Невзети"
              tone="text-amber-700"
              items={stats.notTaken}
              empty="Няма невзети пратки."
            />
          </div>
        </div>
      )}
    </div>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
      {ORDER.map((o) => (
        <span key={o} className="flex items-center gap-1.5">
          <span className={cn("size-2.5 rounded-sm", LOOK[o].bar)} />{" "}
          {LOOK[o].label}
        </span>
      ))}
    </div>
  );
}

function Panel({
  title,
  right = "success rate",
  children,
}: {
  title: string;
  right?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border bg-background p-4 shadow-xs">
      <div className="mb-3 flex items-center justify-between text-sm font-semibold">
        {title}
        <span className="text-[11px] font-normal text-muted-foreground">
          {right}
        </span>
      </div>
      {children}
    </section>
  );
}

type Row = {
  key: string;
  name: string;
  color?: string | null;
  counts: Counts;
  rate: number | null;
  ended: number;
};

/** How a change is read: more taken is good, more not taken or lost is bad, travelling says nothing. */
const GOOD: Record<Outcome, "up" | "down" | null> = {
  taken: "up",
  not_taken: "down",
  lost: "down",
  travelling: null,
};

/** The change against the period before, in percentage points. */
function Delta({
  now,
  then,
  good,
  before,
  small,
}: {
  now: number | null;
  then: number | null;
  good: "up" | "down" | null;
  before: Before | null;
  small?: boolean;
}) {
  if (!before) return null;
  if (now === null || then === null)
    return <div className="mt-1 text-[11px] text-muted-foreground">няма с какво да сравня</div>;
  const d = (now - then) * 100;
  const flat = Math.abs(d) < 0.05;
  const better = good === null || flat ? null : (d > 0) === (good === "up");
  const Icon = d > 0 ? ArrowUp : ArrowDown;
  return (
    <div
      className={cn("mt-1 flex items-center gap-1.5", small ? "text-[11px]" : "flex-wrap text-[12px]")}
      title={`Преди: ${rangeText(before)} · ${pct(then)}`}
    >
      <span
        className={cn(
          "flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold tabular-nums",
          better === null ? "bg-zinc-100 text-zinc-600" : better ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700",
        )}
      >
        {!flat && <Icon className="size-3" />}
        {flat ? "±0" : `${d > 0 ? "+" : "−"}${Math.abs(d).toFixed(1).replace(".", ",")}`} п.п.
      </span>
      {!small && <span className="text-muted-foreground">спрямо предишния период</span>}
    </div>
  );
}

function filterName(dim: Dim, key: string, stats: ShipmentStats) {
  const list = dim === "store" ? stats.stores : dim === "courier" ? stats.couriers : stats.countries;
  return list.find((r) => r.key === key)?.name ?? (key === "?" || key === "-" ? "Неизвестен" : key);
}

/** One line per group: a stacked bar of the four outcomes and the rate. A click narrows the whole page to it. */
function Rows({
  title,
  icon: Icon,
  dim,
  rows,
  selected,
  onPick,
}: {
  title: string;
  icon: typeof Building2;
  dim: Dim;
  rows: Row[];
  selected?: string;
  onPick: (dim: Dim, key: string) => void;
}) {
  const [sort, setSort] = useState<"ended" | "rate">("ended");
  const [hover, setHover] = useState<string | null>(null);
  const sorted = useMemo(
    () =>
      [...rows].sort((a, b) =>
        sort === "rate" ? (b.rate ?? -1) - (a.rate ?? -1) : b.ended - a.ended,
      ),
    [rows, sort],
  );
  return (
    <section className="rounded-xl border bg-background p-4 shadow-xs">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <Icon className="size-4 text-indigo-600" />
        {title}
        <div className="ml-auto flex rounded-md bg-zinc-100 p-0.5 text-[11px] font-medium">
          {(
            [
              ["ended", "брой"],
              ["rate", "rate"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSort(k)}
              className={cn(
                "rounded px-1.5 py-0.5",
                sort === k ? "bg-background text-foreground shadow-xs" : "text-muted-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {!sorted.length ? (
        <p className="py-4 text-center text-xs text-muted-foreground">Няма данни.</p>
      ) : (
        <ul className="space-y-0.5" onPointerLeave={() => setHover(null)}>
          {sorted.map((r) => {
            const total = ORDER.reduce((n, o) => n + r.counts[o], 0);
            const on = selected === r.key;
            return (
              <li key={r.key} className="relative">
                <button
                  type="button"
                  onClick={() => onPick(dim, r.key)}
                  onPointerEnter={() => setHover(r.key)}
                  onFocus={() => setHover(r.key)}
                  onBlur={() => setHover(null)}
                  aria-pressed={on}
                  aria-label={`${r.name}: success rate ${pct(r.rate)}, ${ORDER.map((o) => `${LOOK[o].label} ${r.counts[o]}`).join(", ")}`}
                  className={cn(
                    "grid w-full grid-cols-[minmax(0,10rem)_1fr_2.8rem_3.2rem] items-center gap-2.5 rounded-lg px-1.5 py-1 text-left text-[12.5px] transition-colors",
                    on ? "bg-indigo-50 ring-1 ring-indigo-200" : "hover:bg-zinc-50",
                    selected && !on && "opacity-60",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    {r.color && <span className="size-2 shrink-0 rounded-full" style={{ background: r.color }} />}
                    <span className="truncate">{r.name}</span>
                  </span>
                  <div className="h-2.5 rounded-full bg-zinc-100">
                    <div className="flex h-full gap-[2px]">
                      {ORDER.map((o) =>
                        r.counts[o] ? (
                          <div
                            key={o}
                            className={cn("h-full first:rounded-l-full last:rounded-r-full", LOOK[o].bar)}
                            style={{ flexGrow: r.counts[o], flexBasis: 0 }}
                          />
                        ) : null,
                      )}
                    </div>
                  </div>
                  <span className="text-right text-[11.5px] text-muted-foreground tabular-nums">{num(total)}</span>
                  <span className={cn("text-right font-semibold tabular-nums", rateTone(r.rate))}>{pct(r.rate)}</span>
                </button>
                {hover === r.key && (
                  <div className="pointer-events-none absolute top-full right-0 z-10 mt-1 w-48 rounded-lg border bg-background p-2.5 text-[12px] shadow-lg">
                    <div className="mb-1 truncate font-medium">{r.name}</div>
                    <ul className="space-y-0.5 tabular-nums">
                      {ORDER.map((o) => (
                        <li key={o} className="flex items-center gap-2">
                          <span className={cn("h-0.5 w-3 rounded-full", LOOK[o].bar)} />
                          <span className="font-medium">{num(r.counts[o])}</span>
                          <span className="text-muted-foreground">{LOOK[o].label}</span>
                          <span className="ml-auto text-muted-foreground">
                            {total ? Math.round((r.counts[o] / total) * 100) : 0}%
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-1.5 border-t pt-1.5 text-[11px] text-muted-foreground">
                      {on ? "Цъкни, за да махнеш филтъра" : "Цъкни, за да видиш само него"}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

type Parcel = ShipmentStats["lost"][number];

function ParcelList({
  title,
  tone,
  items,
  empty,
}: {
  title: string;
  tone: string;
  items: Parcel[];
  empty: string;
}) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = needle
    ? items.filter((p) =>
        [p.order, p.number, p.store, p.courier, p.note].some((v) => v?.toLowerCase().includes(needle)),
      )
    : items;
  return (
    <section className="rounded-xl border bg-background p-4 shadow-xs">
      <div className="mb-3 flex items-center gap-2">
        <span className={cn("text-sm font-semibold", tone)}>{title}</span>
        <span className="text-sm text-muted-foreground">
          · {items.length === 100 ? "първите 100" : items.length}
        </span>
        {items.length > 5 && (
          <label className="ml-auto flex items-center gap-1.5 rounded-md border px-2 py-1 text-[12px] focus-within:ring-2 focus-within:ring-indigo-500/20">
            <Search className="size-3.5 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Поръчка, номер…"
              className="w-28 bg-transparent outline-none"
            />
          </label>
        )}
      </div>
      {!shown.length ? (
        <p className="py-4 text-center text-xs text-muted-foreground">
          {items.length ? "Нищо не отговаря на търсенето." : empty}
        </p>
      ) : (
        <ul className="max-h-80 divide-y overflow-y-auto text-[12.5px]">
          {shown.map((p) => (
            <li key={p.number} className="flex items-start gap-3 py-1.5">
              <span className="w-12 shrink-0 text-muted-foreground tabular-nums">
                {day(p.orderedAt)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="font-medium">{p.order}</span>{" "}
                <span className="text-muted-foreground">
                  · {p.store ?? "—"}
                </span>
                <span className="block truncate text-[11.5px] text-muted-foreground">
                  {p.note ??
                    (p.lastEventAt
                      ? `последно движение ${p.lastEventAt.slice(0, 10)}`
                      : "няма данни в проследяването")}
                </span>
              </span>
              <a
                href={`https://orders-tracker.com/?wb=${encodeURIComponent(p.number)}`}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 font-mono text-[11px] text-indigo-600 hover:underline"
              >
                {p.number}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------- Money, reasons, times ---------- */

const eurText = (n: number) => `${Math.round(n).toLocaleString("bg-BG")} €`;
const daysText = (n: number) => `${n.toFixed(1).replace(".", ",")} д.`;

function SectionTitle({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="mt-2">
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: string;
}) {
  return (
    <div className="rounded-xl border bg-background p-4 shadow-xs">
      <div className="text-[12px] font-medium text-muted-foreground">
        {label}
      </div>
      <div
        className={cn(
          "mt-1 text-2xl font-semibold tracking-tight tabular-nums",
          tone,
        )}
      >
        {value}
      </div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

/** A plain horizontal bar with its value at the end. */
function Bar({
  label,
  value,
  max,
  text,
  color,
  swatch,
}: {
  label: string;
  value: number;
  max: number;
  text: string;
  color: string;
  swatch?: string | null;
}) {
  return (
    <li className="grid grid-cols-[minmax(0,9rem)_1fr_6.5rem] items-center gap-3 text-[12.5px]">
      <span className="flex min-w-0 items-center gap-1.5">
        {swatch && (
          <span
            className="size-2 shrink-0 rounded-full"
            style={{ background: swatch }}
          />
        )}
        <span className="truncate" title={label}>
          {label}
        </span>
      </span>
      <div className="h-3 rounded-full bg-zinc-100" title={`${label}: ${text}`}>
        <div
          className={cn("h-full rounded-full", color)}
          style={{ width: `${max ? Math.max(2, (value / max) * 100) : 0}%` }}
        />
      </div>
      <span className="text-right font-medium tabular-nums">{text}</span>
    </li>
  );
}

function MoneySection({ money }: { money: ShipmentStats["money"] }) {
  if (!money.byStore.length) return null;
  const maxStore = Math.max(1, ...money.byStore.map((s) => s.eur));
  const maxMonth = Math.max(1, ...money.byMonth.map((m) => m.eur));
  const share =
    money.eur + money.takenEur ? money.eur / (money.eur + money.takenEur) : 0;
  return (
    <>
      <SectionTitle
        title="Загубени пари"
        hint="Стойността на невзетите поръчки: при наложен платеж тези пари не са събрани. Сборът в € е приблизителен, по ориентировъчен курс."
      />
      <div className="grid gap-3 md:grid-cols-4">
        <Stat
          label="Несъбрани от невзети"
          value={`≈ ${eurText(money.eur)}`}
          sub={`${Math.round(share * 100)}% от стойността на всички приключили`}
          tone="text-amber-700"
        />
        <Stat
          label="С наложен платеж"
          value={`≈ ${eurText(money.codEur)}`}
          sub={`${num(money.cod)} поръчки`}
        />
        <Stat
          label="Предплатени, но върнати"
          value={num(money.prepaid)}
          sub="платени предварително: провери дали са възстановени"
        />
        <div className="rounded-xl border bg-background p-4 shadow-xs">
          <div className="text-[12px] font-medium text-muted-foreground">
            По валута
          </div>
          <ul className="mt-1.5 space-y-0.5 text-[13px] tabular-nums">
            {money.byCurrency.map((c) => (
              <li key={c.currency} className="flex justify-between gap-2">
                <span className="font-medium">
                  {Math.round(c.amount).toLocaleString("bg-BG")} {c.currency}
                </span>
                <span className="text-muted-foreground">{num(c.n)} бр.</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="По магазин" right="≈ €">
          <ul className="space-y-2.5">
            {money.byStore.map((s) => (
              <Bar
                key={s.key}
                label={s.name}
                swatch={s.color}
                value={s.eur}
                max={maxStore}
                text={eurText(s.eur)}
                color="bg-amber-500"
              />
            ))}
          </ul>
        </Panel>
        <Panel title="По месец на поръчката" right="≈ €">
          <ul className="space-y-2.5">
            {money.byMonth.map((m) => (
              <Bar
                key={m.key}
                label={monthName(m.key)}
                value={m.eur}
                max={maxMonth}
                text={eurText(m.eur)}
                color="bg-amber-500"
              />
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}

const REASON_LOOK: Record<
  string,
  { label: string; hint: string; color: string }
> = {
  refused: {
    label: "Отказана",
    hint: "клиентът я е отказал при доставка",
    color: "bg-rose-500",
  },
  not_collected: {
    label: "Не е потърсена",
    hint: "стояла в офис / автомат и не са я взели",
    color: "bg-amber-500",
  },
  absent: {
    label: "Неуспешна доставка",
    hint: "клиентът не е открит или не вдига",
    color: "bg-violet-500",
  },
  address: {
    label: "Проблем с адреса",
    hint: "грешен или непълен адрес",
    color: "bg-sky-500",
  },
  other: {
    label: "Друго / не се вижда",
    hint: "проследяването не казва защо",
    color: "bg-zinc-400",
  },
};
const REASON_ORDER = [
  "refused",
  "not_collected",
  "absent",
  "address",
  "other",
] as const;

function ReasonsSection({ reasons }: { reasons: ShipmentStats["reasons"] }) {
  if (!reasons.total) return null;
  const max = Math.max(1, ...reasons.rows.map((r) => r.n));
  return (
    <>
      <SectionTitle
        title="Защо не са взети"
        hint="Причината, както я пише в проследяването на куриера, преди пратката да тръгне обратно."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Причини" right="бр. · дял">
          <ul className="space-y-3">
            {reasons.rows.map((r) => {
              const L = REASON_LOOK[r.reason];
              return (
                <li key={r.reason}>
                  <ul>
                    <Bar
                      label={L.label}
                      value={r.n}
                      max={max}
                      text={`${num(r.n)} · ${Math.round((r.n / reasons.total) * 100)}%`}
                      color={L.color}
                    />
                  </ul>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {L.hint}
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
        <Panel title="Причини по куриер" right="невзети">
          <div className="mb-3 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
            {REASON_ORDER.map((r) => (
              <span key={r} className="flex items-center gap-1">
                <span
                  className={cn("size-2.5 rounded-sm", REASON_LOOK[r].color)}
                />{" "}
                {REASON_LOOK[r].label}
              </span>
            ))}
          </div>
          <ul className="space-y-2.5">
            {reasons.byCourier.map((g) => (
              <li
                key={g.name}
                className="grid grid-cols-[minmax(0,7rem)_1fr_3rem] items-center gap-3 text-[12.5px]"
              >
                <span className="truncate">{g.name}</span>
                <div
                  className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-zinc-100"
                  title={`${g.name}: ${REASON_ORDER.map((r) => `${REASON_LOOK[r].label} ${g.counts[r]}`).join(" · ")}`}
                >
                  {REASON_ORDER.map((r) =>
                    g.counts[r] ? (
                      <div
                        key={r}
                        className={cn(
                          "h-full first:rounded-l-full last:rounded-r-full",
                          REASON_LOOK[r].color,
                        )}
                        style={{ width: `${(g.counts[r] / g.total) * 100}%` }}
                      />
                    ) : null,
                  )}
                </div>
                <span className="text-right text-muted-foreground tabular-nums">
                  {num(g.total)}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}

function TimesSection({ times }: { times: ShipmentStats["times"] }) {
  if (!times.delivery) return null;
  const maxB = Math.max(1, ...times.buckets.map((b) => b.n));
  const maxC = Math.max(
    1,
    ...times.byCourier.map((c) => c.q.med),
    ...times.byCountry.map((c) => c.q.med),
  );
  const maxP = Math.max(
    1,
    ...times.pickupBuckets.map((b) => b.taken + b.notTaken),
  );
  return (
    <>
      <SectionTitle
        title="Време за доставка"
        hint="От поръчката до момента, в който клиентът я взема. Само взетите пратки с известна дата на доставка."
      />
      <div className="grid gap-3 md:grid-cols-4">
        <Stat
          label="Медиана"
          value={daysText(times.delivery.med)}
          sub={`от ${num(times.delivery.n)} взети пратки`}
          tone="text-indigo-700"
        />
        <Stat label="Средно" value={daysText(times.delivery.avg)} />
        <Stat
          label="8 от 10 пристигат до"
          value={daysText(times.delivery.p80)}
        />
        <Stat
          label="Чакат в офис / автомат"
          value={times.pickup ? daysText(times.pickup.med) : "—"}
          sub={
            times.notCollectedWait
              ? `медиана, преди да я вземат · непотърсените стоят ${daysText(times.notCollectedWait.med)}`
              : "медиана, преди да я вземат"
          }
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Колко дни отнема" right="пратки">
          <ul className="space-y-2.5">
            {times.buckets.map((b) => (
              <Bar
                key={b.label}
                label={b.label}
                value={b.n}
                max={maxB}
                text={num(b.n)}
                color="bg-indigo-500"
              />
            ))}
          </ul>
        </Panel>
        <Panel title="Дни в офис / автомат" right="взети · невзети">
          <ul className="space-y-2.5">
            {times.pickupBuckets.map((b) => (
              <li
                key={b.label}
                className="grid grid-cols-[minmax(0,9rem)_1fr_6.5rem] items-center gap-3 text-[12.5px]"
              >
                <span>{b.label}</span>
                <div
                  className="flex h-3 gap-0.5"
                  title={`${b.label}: взети ${b.taken} · невзети ${b.notTaken}`}
                >
                  {b.taken > 0 && (
                    <div
                      className="h-full rounded-full bg-emerald-500"
                      style={{ width: `${(b.taken / maxP) * 100}%` }}
                    />
                  )}
                  {b.notTaken > 0 && (
                    <div
                      className="h-full rounded-full bg-amber-500"
                      style={{ width: `${(b.notTaken / maxP) * 100}%` }}
                    />
                  )}
                </div>
                <span className="text-right tabular-nums">
                  <span className="text-emerald-700">{num(b.taken)}</span> ·{" "}
                  <span className="text-amber-700">{num(b.notTaken)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="По куриер" right="медиана · 8/10 до">
          <ul className="space-y-2.5">
            {times.byCourier.map((c) => (
              <Bar
                key={c.name}
                label={c.name}
                value={c.q.med}
                max={maxC}
                text={`${daysText(c.q.med)} · ${daysText(c.q.p80)}`}
                color="bg-indigo-500"
              />
            ))}
          </ul>
        </Panel>
        <Panel title="По държава" right="медиана · 8/10 до">
          <ul className="space-y-2.5">
            {times.byCountry.map((c) => (
              <Bar
                key={c.name}
                label={c.name}
                value={c.q.med}
                max={maxC}
                text={`${daysText(c.q.med)} · ${daysText(c.q.p80)}`}
                color="bg-indigo-500"
              />
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
