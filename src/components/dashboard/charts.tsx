"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/** One series, one color (dataviz: single series → slot 1, no legend). */
const BAR = "var(--color-indigo-500)";
const BAR_HOVER = "var(--color-indigo-600)";

export interface Column {
  key: string;
  /** Short axis label; empty = no tick. */
  tick: string;
  /** Tooltip heading, e.g. "14:00 – 15:00". */
  label: string;
  value: number;
}

const niceMax = (v: number) => {
  if (v <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * pow).find((s) => s * 4 >= v) ?? pow * 10;
  return step * 4;
};

/**
 * Column chart: thin columns (≤ 24px) with rounded tops grown from one baseline, hairline grid,
 * a per-column hover tooltip with a hit target the full slot wide, the peak labeled, and a table view.
 */
export function ColumnChart({ data, unit, height = 160 }: { data: Column[]; unit: string; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(1, ...data.map((d) => d.value)));
  const peak = data.reduce((best, d, i) => (d.value > (data[best]?.value ?? -1) ? i : best), 0);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));

  return (
    <div>
      <div className="relative flex" style={{ height }}>
        {/* y axis */}
        <div className="relative w-8 shrink-0">
          {ticks.map((t) => (
            <span
              key={t}
              className="absolute right-2 -translate-y-1/2 text-[10px] text-muted-foreground tabular-nums"
              style={{ bottom: `${(t / max) * 100}%` }}
            >
              {t}
            </span>
          ))}
        </div>
        <div className="relative flex-1">
          {ticks.map((t) => (
            <div key={t} className="absolute inset-x-0 h-px bg-black/[0.06]" style={{ bottom: `${(t / max) * 100}%` }} />
          ))}
          <div className="absolute inset-0 flex items-end" onMouseLeave={() => setHover(null)}>
            {data.map((d, i) => {
              const h = (d.value / max) * 100;
              return (
                <div
                  key={d.key}
                  className="relative flex h-full flex-1 cursor-default items-end justify-center"
                  onMouseEnter={() => setHover(i)}
                >
                  {hover === i && <div className="absolute inset-y-0 inset-x-px rounded-md bg-black/[0.03]" />}
                  <div
                    className="relative w-[60%] max-w-6 rounded-t-[4px] transition-[height,background-color] duration-500 ease-out"
                    style={{ height: `${h}%`, minHeight: d.value ? 2 : 0, backgroundColor: hover === i ? BAR_HOVER : BAR }}
                  />
                  {i === peak && d.value > 0 && hover === null && (
                    <span
                      className="absolute -translate-y-1 text-[10px] font-semibold text-foreground tabular-nums"
                      style={{ bottom: `${h}%` }}
                    >
                      {d.value}
                    </span>
                  )}
                  {hover === i && (
                    <div
                      className={cn(
                        "pointer-events-none absolute z-10 mb-2 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-[11px] whitespace-nowrap text-white shadow-lg",
                        i < data.length / 4 ? "left-0" : i > (data.length * 3) / 4 ? "right-0" : "left-1/2 -translate-x-1/2",
                      )}
                      style={{ bottom: `${h}%` }}
                    >
                      <div className="text-white/60">{d.label}</div>
                      <div className="font-semibold tabular-nums">
                        {d.value.toLocaleString("bg-BG")} {unit}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {/* x axis */}
      <div className="ml-8 flex">
        {data.map((d) => (
          <span key={d.key} className="flex-1 pt-1.5 text-center text-[10px] text-muted-foreground">
            {d.tick}
          </span>
        ))}
      </div>
      <TableView rows={data.map((d) => [d.label, d.value])} unit={unit} />
    </div>
  );
}

export interface BarRow {
  key: string;
  label: string;
  value: number;
  /** Identity swatch beside the label (store / tag color); the bar itself stays one color. */
  swatch?: string;
  icon?: React.ReactNode;
  href?: string;
  note?: React.ReactNode;
}

/** Horizontal bars, value at the tip, sorted by the caller. */
export function BarList({ rows, unit, empty }: { rows: BarRow[]; unit: string; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="py-6 text-center text-xs text-muted-foreground">{empty}</p>;
  return (
    <div>
      <ul className="space-y-2.5">
        {rows.map((r, i) => {
          const inner = (
            <>
              <div className="mb-1 flex items-center gap-2 text-[12.5px]">
                {r.swatch && <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: r.swatch }} />}
                {r.icon}
                <span className="min-w-0 flex-1 truncate">{r.label}</span>
                {r.note}
              </div>
              <div className="flex items-center gap-2">
                <div className="h-2 flex-1 rounded-full bg-black/[0.04]">
                  <div
                    className="h-full rounded-full transition-[width] duration-700 ease-out"
                    style={{ width: `${(r.value / max) * 100}%`, minWidth: r.value ? 4 : 0, backgroundColor: BAR }}
                  />
                </div>
                <span className="w-10 shrink-0 text-right text-xs font-medium tabular-nums">{r.value.toLocaleString("bg-BG")}</span>
              </div>
            </>
          );
          return (
            // Rows like "no store" can share a key (or have none): the place keeps them apart.
            <li key={`${r.key ?? ""}:${i}`} title={`${r.label}: ${r.value.toLocaleString("bg-BG")} ${unit}`}>
              {r.href ? (
                <a href={r.href} className="-mx-2 block rounded-lg px-2 py-1 transition-colors hover:bg-black/[0.03]">
                  {inner}
                </a>
              ) : (
                inner
              )}
            </li>
          );
        })}
      </ul>
      <TableView rows={rows.map((r) => [r.label, r.value])} unit={unit} />
    </div>
  );
}

function TableView({ rows, unit }: { rows: (string | number)[][]; unit: string }) {
  return (
    <details className="mt-3 text-xs text-muted-foreground">
      <summary className="cursor-pointer select-none hover:text-foreground">Виж като таблица</summary>
      <table className="mt-2 w-full">
        <tbody>
          {rows.map(([a, b], i) => (
            <tr key={i} className="border-t border-black/5">
              <td className="py-1">{a}</td>
              <td className="py-1 text-right tabular-nums text-foreground">
                {Number(b).toLocaleString("bg-BG")} {unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
