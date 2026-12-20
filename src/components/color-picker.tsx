"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export const PICK_COLORS = ["#6366f1", "#8b5cf6", "#ec4899", "#ef4444", "#f97316", "#eab308", "#22c55e", "#14b8a6", "#0ea5e9", "#64748b"];

/** A row of color swatches. A value outside the list (e.g. from Gorgias) is shown first. */
export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const colors = PICK_COLORS.includes(value.toLowerCase()) ? PICK_COLORS : [value, ...PICK_COLORS];
  return (
    <div className="flex flex-wrap gap-1.5">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          className={cn("flex size-6 items-center justify-center rounded-full ring-offset-2 transition", value.toLowerCase() === c.toLowerCase() && "ring-2 ring-zinc-400")}
          style={{ background: c }}
          aria-label={`Цвят ${c}`}
        >
          {value.toLowerCase() === c.toLowerCase() && <Check className="size-3.5 text-white" />}
        </button>
      ))}
    </div>
  );
}
