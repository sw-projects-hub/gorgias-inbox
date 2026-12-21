"use client";

import { CalendarRange } from "lucide-react";
import { dayKey, type CaseyRange } from "@/lib/assistant/casey-session";
import { cn } from "@/lib/utils";

/** The last few days up to today: where a range picked by hand starts out. */
export function defaultRange(days = 3): CaseyRange {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - (days - 1));
  return { from: dayKey(from), to: dayKey(to) };
}

const short = (d: string) => {
  const [, m, day] = d.split("-");
  return `${Number(day)}.${m}`;
};

/** "16.12 – 19.12": for chips and summaries. */
export function rangeLabel(r: CaseyRange) {
  const [a, b] = r.from <= r.to ? [r.from, r.to] : [r.to, r.from];
  return a === b ? short(a) : `${short(a)} – ${short(b)}`;
}

/** Two dates, from and to (both included), styled for Кейси mode's dark screens. */
export function DateRangeFields({
  value,
  onChange,
}: {
  value: CaseyRange;
  onChange: (r: CaseyRange) => void;
}) {
  const today = dayKey(new Date());
  const field =
    "rounded-lg bg-white/[0.08] px-2.5 py-1.5 text-[12.5px] text-white ring-1 ring-white/15 outline-none [color-scheme:dark] focus:ring-violet-400/60";
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white/[0.05] px-3 py-2 ring-1 ring-white/10">
      <CalendarRange className="size-4 text-violet-300" />
      <label className="flex items-center gap-1.5 text-[12px] text-white/60">
        от
        <input
          type="date"
          value={value.from}
          max={today}
          onChange={(e) =>
            e.target.value && onChange({ ...value, from: e.target.value })
          }
          className={field}
        />
      </label>
      <label className="flex items-center gap-1.5 text-[12px] text-white/60">
        до
        <input
          type="date"
          value={value.to}
          max={today}
          onChange={(e) =>
            e.target.value && onChange({ ...value, to: e.target.value })
          }
          className={field}
        />
      </label>
      <span className={cn("ml-auto text-[11.5px] text-white/45")}>
        и двата дни влизат
      </span>
    </div>
  );
}
