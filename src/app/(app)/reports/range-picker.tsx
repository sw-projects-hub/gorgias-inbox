"use client";

import { useState } from "react";
import { CalendarRange } from "lucide-react";
import {
  STATS_PRESETS,
  oldestDay,
  type StatsPreset,
  type StatsRange,
} from "@/lib/shipments/range";
import { cn } from "@/lib/utils";

/** Ready periods plus two dates picked by hand; the choice lives in the page's address. */
export function RangePicker({
  range,
  today,
  go,
}: {
  range: StatsRange;
  today: string;
  /** Changes the page's address: null removes a parameter. */
  go: (set: Record<string, string | null>) => void;
}) {
  // What the two fields show while being edited; reset whenever the page brings a new period.
  const [draft, setDraft] = useState({ from: range.from, to: range.to, of: `${range.from}|${range.to}` });
  const current = `${range.from}|${range.to}`;
  const shown = draft.of === current ? draft : { from: range.from, to: range.to, of: current };

  const pick = (p: StatsPreset) => go({ p, from: null, to: null });
  const setDay = (which: "from" | "to", v: string) => {
    if (!v) return;
    const next = { ...shown, [which]: v };
    setDraft(next);
    go({ p: null, from: next.from, to: next.to });
  };

  const min = oldestDay(today);
  const field =
    "rounded-md border bg-background px-2 py-1 text-[13px] tabular-nums outline-none focus:ring-2 focus:ring-indigo-500/30";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1">
        {STATS_PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => pick(p.key)}
            className={cn(
              "rounded-md px-2.5 py-1 text-[13px] font-medium transition-colors",
              range.preset === p.key
                ? "bg-background text-indigo-700 shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div
        className={cn(
          "flex items-center gap-2 rounded-lg border bg-background px-2.5 py-1",
          !range.preset && "border-indigo-300 ring-2 ring-indigo-500/15",
        )}
      >
        <CalendarRange className="size-4 text-indigo-600" />
        <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
          от
          <input
            type="date"
            value={shown.from}
            min={min}
            max={today}
            onChange={(e) => setDay("from", e.target.value)}
            className={field}
          />
        </label>
        <label className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
          до
          <input
            type="date"
            value={shown.to}
            min={min}
            max={today}
            onChange={(e) => setDay("to", e.target.value)}
            className={field}
          />
        </label>
      </div>
    </div>
  );
}
