"use client";

import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { DEFAULT_UNDO_SECONDS, UNDO_OPTIONS, getUndoSeconds, setUndoSeconds, subscribeSendPrefs } from "@/lib/inbox/send-prefs";

const label = (s: number) => (s === 0 ? "Изключено" : s === 60 ? "1 минута" : `${s} секунди`);
const hint = (s: number) =>
  s === 0 ? "Тръгва веднага, без Undo" : s === DEFAULT_UNDO_SECONDS ? "Препоръчано" : s >= 60 ? "Време за препрочитане" : s <= 5 ? "Само за бърза грешка" : "";

export function SendingSettings() {
  const seconds = useSyncExternalStore(subscribeSendPrefs, getUndoSeconds, () => DEFAULT_UNDO_SECONDS);

  return (
    <section className="rounded-xl border bg-background p-5 shadow-xs">
      <div className="mb-4 flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-600">
          <Undo2 className="size-5" />
        </div>
        <div>
          <h2 className="text-[15px] font-semibold">Време за „Undo“</h2>
          <p className="text-xs text-muted-foreground">
            След „Изпрати“ отговорът чака толкова, преди да тръгне. Дотогава се вижда в разговора с бутон Undo, който го връща в полето.
            Вътрешните бележки се добавят веднага.
          </p>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        {UNDO_OPTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => {
              setUndoSeconds(s);
              toast.success(s ? `Undo: ${label(s)}` : "Undo е изключено – отговорите тръгват веднага");
            }}
            className={cn(
              "rounded-lg border bg-background p-3 text-left transition-colors",
              seconds === s ? "border-indigo-400 ring-2 ring-indigo-200" : "hover:border-zinc-300",
            )}
          >
            <div className="text-[13.5px] font-medium">{label(s)}</div>
            <div className="min-h-4 text-[11.5px] text-muted-foreground">{hint(s)}</div>
          </button>
        ))}
      </div>
      <p className="mt-4 text-[11.5px] text-muted-foreground">
        Ако затвориш или презаредиш таба, докато отговор чака, той не се изпраща. Браузърът ще те предупреди преди това.
      </p>
    </section>
  );
}
