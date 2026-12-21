"use client";

import { useMemo, useState } from "react";
import { Table2, TrendingUp } from "lucide-react";
import type { ShipmentStats } from "@/lib/shipments/service";
import { addDays } from "@/lib/shipments/range";
import { cn } from "@/lib/utils";
import { LOOK, ORDER, pct, num, type Counts } from "./look";

type Bucket = {
  key: string;
  label: string;
  long: string;
  counts: Counts;
  ended: number;
  rate: number | null;
  /** Many parcels still on their way: the rate will still move (returns come back later than deliveries). */
  open: boolean;
};
/** Above this share still travelling, a bucket is drawn as not final yet. */
const OPEN_SHARE = 0.15;

const empty = (): Counts => ({ taken: 0, not_taken: 0, lost: 0, travelling: 0 });
const dm = (k: string) => `${Number(k.slice(8, 10))}.${k.slice(5, 7)}`;
/** Monday of the week the day falls in. */
const monday = (k: string) => {
  const wd = (new Date(`${k}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(k, -wd);
};
/** Below this many finished parcels a bucket's rate says little: no point is drawn for it. */
const MIN_ENDED = 5;

function buckets(days: ShipmentStats["days"], from: string, to: string) {
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  const weekly = span > 45;
  const byDay = new Map(days.map((d) => [d.day, d.counts]));
  const out: Bucket[] = [];
  for (let d = weekly ? monday(from) : from; d <= to; d = addDays(d, weekly ? 7 : 1)) {
    const counts = empty();
    const last = weekly ? addDays(d, 6) : d;
    for (let x = d < from ? from : d; x <= last && x <= to; x = addDays(x, 1)) {
      const c = byDay.get(x);
      if (c) for (const o of ORDER) counts[o] += c[o];
    }
    const ended = counts.taken + counts.not_taken + counts.lost;
    const start = d < from ? from : d;
    const end = last > to ? to : last;
    out.push({
      key: d,
      label: dm(start),
      long: weekly ? `седмица ${dm(start)} – ${dm(end)}` : dm(d),
      counts,
      ended,
      rate: ended >= MIN_ENDED ? counts.taken / ended : null,
      open: counts.travelling > (ended + counts.travelling) * OPEN_SHARE,
    });
  }
  return { list: out, weekly };
}

/** Success rate over time, and below it how many parcels each day or week had, with one hover for both. */
export function TrendChart({
  days,
  from,
  to,
  average,
}: {
  days: ShipmentStats["days"];
  from: string;
  to: string;
  average: number | null;
}) {
  const { list, weekly } = useMemo(() => buckets(days, from, to), [days, from, to]);
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const n = list.length;
  if (!n) return null;

  // Rate axis: round tens around the data, so small changes are visible but not exaggerated.
  const rates = list.map((b) => b.rate).filter((r): r is number => r !== null);
  const lo = rates.length ? Math.max(0, Math.floor((Math.min(...rates, average ?? 1) * 100 - 5) / 10) / 10) : 0;
  const hi = rates.length ? Math.min(1, Math.ceil((Math.max(...rates, average ?? 0) * 100 + 5) / 10) / 10) : 1;
  const ticks: number[] = [];
  for (let t = lo; t <= hi + 1e-9; t += hi - lo > 0.5 ? 0.2 : 0.1) ticks.push(Math.round(t * 100) / 100);
  const y = (r: number) => (1 - (r - lo) / (hi - lo || 1)) * 100;
  const x = (i: number) => ((i + 0.5) / n) * 100;

  // The line breaks where a bucket has too few finished parcels, and turns dashed into buckets not final yet.
  const segments: { pts: string; open: boolean }[] = [];
  let prev: { i: number; b: Bucket } | null = null;
  let cur: string[] = [];
  let curOpen = false;
  const flush = () => {
    if (cur.length > 1) segments.push({ pts: cur.join(" "), open: curOpen });
    cur = [];
  };
  list.forEach((b, i) => {
    if (b.rate === null) {
      flush();
      prev = null;
      return;
    }
    const pt = `${x(i) * 10},${y(b.rate)}`;
    if (prev && b.open !== curOpen) {
      // Start the new kind of segment from the previous point, so the line stays joined.
      const p: { i: number; b: Bucket } = prev;
      flush();
      cur = [`${x(p.i) * 10},${y(p.b.rate!)}`];
    }
    if (!cur.length) curOpen = b.open;
    curOpen = b.open;
    cur.push(pt);
    prev = { i, b };
  });
  flush();
  const lastPoint = list.findLastIndex((q) => q.rate !== null);

  const maxTotal = Math.max(1, ...list.map((b) => ORDER.reduce((s, o) => s + b.counts[o], 0)));
  const every = Math.max(1, Math.ceil(n / 8));
  const h = hover !== null ? list[hover] : null;
  const hTotal = h ? ORDER.reduce((s, o) => s + h.counts[o], 0) : 0;

  return (
    <section className="rounded-xl border bg-background p-4 shadow-xs">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <TrendingUp className="size-4 text-indigo-600" />
        <h3 className="text-sm font-semibold">Success rate във времето</h3>
        <span className="text-[11.5px] text-muted-foreground">
          по {weekly ? "седмици" : "дни"} на поръчката · пунктир: още много пратки пътуват</span>
        <button
          type="button"
          onClick={() => setTable((v) => !v)}
          className={cn(
            "ml-auto flex items-center gap-1 rounded-md px-2 py-1 text-[12px] text-muted-foreground hover:bg-zinc-100",
            table && "bg-zinc-100 text-foreground",
          )}
        >
          <Table2 className="size-3.5" /> {table ? "Графика" : "Таблица"}
        </button>
      </div>

      {table ? (
        <div className="max-h-80 overflow-y-auto">
          <table className="w-full text-[12.5px] tabular-nums">
            <thead className="sticky top-0 bg-background text-left text-[11px] text-muted-foreground">
              <tr>
                <th className="py-1 font-medium">{weekly ? "Седмица" : "Ден"}</th>
                <th className="py-1 text-right font-medium">Rate</th>
                {ORDER.map((o) => (
                  <th key={o} className="py-1 text-right font-medium">
                    {LOOK[o].label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {list.map((b) => (
                <tr key={b.key}>
                  <td className="py-1">{b.long}</td>
                  <td className="py-1 text-right font-medium">{pct(b.rate)}</td>
                  {ORDER.map((o) => (
                    <td key={o} className="py-1 text-right">
                      {num(b.counts[o])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative pl-10" onPointerLeave={() => setHover(null)}>
          {/* Rate line */}
          <div className="relative h-44">
            {ticks.map((t) => (
              <div key={t} className="absolute inset-x-0 border-t border-zinc-100" style={{ top: `${y(t)}%` }}>
                <span className="absolute -top-2 -left-10 w-8 text-right text-[10.5px] text-muted-foreground tabular-nums">
                  {Math.round(t * 100)}%
                </span>
              </div>
            ))}
            {average !== null && average >= lo && average <= hi && (
              <div
                className="absolute inset-x-0 border-t-[1.5px] border-dashed border-zinc-400"
                style={{ top: `${y(average)}%` }}
              >
                <span className="absolute -top-4 right-0 bg-background px-1 text-[10.5px] text-muted-foreground">
                  средно {pct(average)}
                </span>
              </div>
            )}
            <svg viewBox="0 0 1000 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
              {segments.map((sg) => (
                <polyline
                  key={sg.pts}
                  points={sg.pts}
                  fill="none"
                  stroke={sg.open ? "#a5b4fc" : "#4f46e5"}
                  strokeDasharray={sg.open ? "5 4" : undefined}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
            {h && (
              <div className="pointer-events-none absolute inset-y-0 border-l border-zinc-300" style={{ left: `${x(hover!)}%` }} />
            )}
            {list.map((b, i) =>
              b.rate !== null && (i === hover || i === lastPoint) ? (
                <span
                  key={b.key}
                  className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-600 ring-2 ring-background"
                  style={{ left: `${x(i)}%`, top: `${y(b.rate)}%` }}
                />
              ) : null,
            )}
          </div>

          {/* Parcels per bucket */}
          <div className="relative mt-4 flex h-24 items-end border-b border-zinc-200">
            <span className="absolute -top-1.5 -left-10 w-8 text-right text-[10.5px] text-muted-foreground tabular-nums">
              {num(maxTotal)}
            </span>
            <div className="absolute inset-x-0 top-0 border-t border-zinc-100" />
            {list.map((b, i) => {
              const total = ORDER.reduce((s, o) => s + b.counts[o], 0);
              return (
                <div key={b.key} className="flex h-full flex-1 items-end justify-center px-[1px]">
                  <div
                    className={cn(
                      "flex w-full max-w-6 flex-col-reverse gap-[2px] transition-opacity",
                      hover !== null && hover !== i && "opacity-50",
                    )}
                    style={{ height: `${(total / maxTotal) * 100}%` }}
                  >
                    {ORDER.map((o) =>
                      b.counts[o] ? (
                        <div
                          key={o}
                          className={cn("min-h-[1px] w-full last:rounded-t-[4px]", LOOK[o].bar)}
                          style={{ flexGrow: b.counts[o], flexBasis: 0 }}
                        />
                      ) : null,
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="relative mt-1 h-4">
            {list.map((b, i) =>
              i % every === 0 ? (
                <span
                  key={b.key}
                  className="absolute -translate-x-1/2 text-[10.5px] whitespace-nowrap text-muted-foreground tabular-nums"
                  style={{ left: `${x(i)}%` }}
                >
                  {b.label}
                </span>
              ) : null,
            )}
          </div>

          {/* Hit targets: one column per bucket over both charts, for the pointer and the keyboard */}
          <div className="absolute inset-y-0 right-0 left-10 flex">
            {list.map((b, i) => (
              <button
                key={b.key}
                type="button"
                className="h-full flex-1 outline-none focus-visible:bg-indigo-500/5"
                onPointerEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                aria-label={`${b.long}: success rate ${pct(b.rate)}, ${ORDER.map((o) => `${LOOK[o].label} ${b.counts[o]}`).join(", ")}`}
              />
            ))}
          </div>

          {h && (
            <div className="pointer-events-none absolute inset-y-0 right-0 left-10">
              <div
                className="absolute top-0 z-10 w-52 rounded-lg border bg-background p-2.5 text-[12px] shadow-lg"
                style={x(hover!) > 60 ? { right: `calc(${100 - x(hover!)}% + 14px)` } : { left: `calc(${x(hover!)}% + 14px)` }}
              >
                <div className="mb-1.5 text-[11px] text-muted-foreground">{h.long}</div>
                <div className="mb-1.5 flex items-baseline justify-between">
                  <span className="text-lg font-semibold">{pct(h.rate)}</span>
                  <span className="text-[11px] text-muted-foreground">success rate</span>
                </div>
                {h.open && (
                  <div className="mb-1.5 rounded bg-sky-50 px-1.5 py-1 text-[11px] text-sky-800">
                    Още не е окончателно: {num(h.counts.travelling)} пратки пътуват.
                  </div>
                )}
                <ul className="space-y-0.5 tabular-nums">
                  {ORDER.map((o) => (
                    <li key={o} className="flex items-center gap-2">
                      <span className={cn("h-0.5 w-3 rounded-full", LOOK[o].bar)} />
                      <span className="font-medium">{num(h.counts[o])}</span>
                      <span className="text-muted-foreground">{LOOK[o].label}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-1.5 border-t pt-1.5 text-[11px] text-muted-foreground">{num(hTotal)} пратки</div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
