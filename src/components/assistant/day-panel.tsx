"use client";

import { useSyncExternalStore } from "react";
import { ArrowRight, Flame, MessagesSquare, Minus, Plus, Target } from "lucide-react";
import { INTENT_META, type Intent } from "@/lib/assistant/labels";
import { useNow } from "@/lib/assistant/casey-session";
import { pushPref } from "@/lib/prefs-sync";
import { cn } from "@/lib/utils";
import type { QueueCase } from "@/lib/ai/assistant";

/* The section under Кейси: how the day goes (a goal ring and replies by hour) and what Кейси noticed in the queue. */

export type DayFilter = Intent | "angry" | "repeat";

const GOAL_KEY = "casey-goal";
const GOAL_EVENT = "casey-goal";
const DEFAULT_GOAL = 30;
const subscribe = (cb: () => void) => {
  window.addEventListener(GOAL_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(GOAL_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};
const readGoal = () => Number(localStorage.getItem(GOAL_KEY)) || DEFAULT_GOAL;
function setGoal(n: number) {
  localStorage.setItem(GOAL_KEY, String(Math.min(200, Math.max(5, n))));
  window.dispatchEvent(new Event(GOAL_EVENT));
  pushPref("casey-goal");
}

export function DayPanel({
  replied,
  byHour,
  cases,
  onFilter,
}: {
  replied: number;
  byHour: number[];
  cases: (QueueCase & { more: number })[];
  onFilter: (f: DayFilter) => void;
}) {
  return (
    <section className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <YourDay replied={replied} byHour={byHour} />
      <Noticed cases={cases} onFilter={onFilter} />
    </section>
  );
}

function YourDay({ replied, byHour }: { replied: number; byHour: number[] }) {
  const goal = useSyncExternalStore(subscribe, readGoal, () => DEFAULT_GOAL);
  const nowMs = useNow();
  const hourNow = nowMs ? Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Sofia", hour: "numeric", hourCycle: "h23" }).format(nowMs)) : 12;
  const pct = Math.min(1, replied / goal);
  const reached = replied >= goal;
  const R = 52;
  const C = 2 * Math.PI * R;

  // Working hours, widened to any hour with replies.
  const active = byHour.map((n, h) => (n ? h : -1)).filter((h) => h >= 0);
  const from = Math.min(8, ...active);
  const to = Math.max(20, hourNow, ...active);
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const max = Math.max(1, ...byHour);
  const best = byHour.indexOf(Math.max(...byHour));

  const line =
    replied === 0
      ? "Да започваме? Първият отговор е най-трудният 😉"
      : reached
        ? "Целта е изпълнена! Браво 🎉"
        : pct >= 0.5
          ? `Минахме половината! Още ${goal - replied} 💪`
          : `Още ${goal - replied} до целта`;

  return (
    <div
      className="relative overflow-hidden rounded-3xl border bg-background p-5 shadow-xs"
      style={{ animation: "card-in 0.45s cubic-bezier(.2,.8,.2,1) both" }}
    >
      <div className="mb-3 flex items-center gap-2">
        <Target className="size-4 text-indigo-500" />
        <h2 className="text-[15px] font-semibold tracking-tight">Твоят ден</h2>
        <span className="group/goal ml-auto inline-flex items-center gap-1 rounded-full bg-zinc-100 px-1 py-0.5 text-[11.5px] text-zinc-600">
          <button type="button" onClick={() => setGoal(goal - 5)} className="rounded-full p-0.5 hover:bg-white" aria-label="По-малка цел">
            <Minus className="size-3" />
          </button>
          цел {goal}
          <button type="button" onClick={() => setGoal(goal + 5)} className="rounded-full p-0.5 hover:bg-white" aria-label="По-голяма цел">
            <Plus className="size-3" />
          </button>
        </span>
      </div>

      <div className="flex items-center gap-5">
        {/* goal ring */}
        <div className="relative size-32 shrink-0">
          <svg viewBox="0 0 120 120" className="size-full -rotate-90">
            <defs>
              <linearGradient id="day-ring" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor={reached ? "#10b981" : "#8b5cf6"} />
                <stop offset="100%" stopColor={reached ? "#34d399" : "#ec4899"} />
              </linearGradient>
            </defs>
            <circle cx="60" cy="60" r={R} fill="none" stroke="#f4f4f5" strokeWidth="10" />
            <circle
              cx="60"
              cy="60"
              r={R}
              fill="none"
              stroke="url(#day-ring)"
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - pct)}
              style={{ ["--ring-from" as string]: C, animation: "ring-fill 1.4s cubic-bezier(.22,1,.36,1) 0.2s both", transition: "stroke-dashoffset 0.8s ease" }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span key={replied} className="text-[30px] leading-none font-semibold tracking-tight tabular-nums" style={{ animation: "chat-pop 0.6s cubic-bezier(.3,1.6,.5,1) 0.5s both" }}>
              {replied}
            </span>
            <span className="mt-1 text-[11px] text-muted-foreground">отговорени</span>
          </div>
          {reached && (
            <span className="absolute -top-1 -right-1 text-xl" style={{ animation: "chat-pop 0.6s cubic-bezier(.3,1.6,.5,1) 1.2s both" }}>
              🏆
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-3">
          <p className="text-[14px] font-medium text-zinc-800">{line}</p>
          {/* replies by hour */}
          <div>
            <div className="flex h-16 items-end gap-[3px]">
              {hours.map((h, i) => {
                const n = byHour[h] ?? 0;
                const future = h > hourNow;
                return (
                  <div key={h} className="group/bar relative flex h-full flex-1 items-end" title={`${h}:00 · ${n} ${n === 1 ? "отговор" : "отговора"}`}>
                    <div
                      className={cn(
                        "w-full origin-bottom rounded-t-[4px] transition-colors",
                        n ? (h === hourNow ? "bg-fuchsia-500" : "bg-violet-400 group-hover/bar:bg-violet-500") : future ? "bg-zinc-50" : "bg-zinc-100",
                      )}
                      style={{ height: n ? `${Math.max(12, (n / max) * 100)}%` : "8%", animation: `bar-grow 0.6s cubic-bezier(.22,1,.36,1) ${0.3 + i * 0.03}s both` }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="mt-1 flex justify-between text-[10.5px] text-muted-foreground tabular-nums">
              <span>{from}:00</span>
              {byHour[best] > 0 && (
                <span>
                  най-силен час <b className="font-semibold text-zinc-700">{best}:00</b>
                </span>
              )}
              <span>{to}:00</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

type Note = { key: string; icon: React.ReactNode; tint: string; text: React.ReactNode; filter: DayFilter };

/** Patterns in the waiting cases, worked out from what Кейси already read (no extra AI calls). */
function noticed(cases: (QueueCase & { more: number })[]): Note[] {
  const read = cases.filter((c) => c.insight && !c.insight.spam);
  const notes: (Note & { weight: number })[] = [];

  const byIntent = new Map<Intent, typeof read>();
  for (const c of read) byIntent.set(c.insight!.intent, [...(byIntent.get(c.insight!.intent) ?? []), c]);
  for (const [intent, list] of byIntent) {
    if (intent === "other" || list.length < 3) continue;
    const stores = new Map<string, number>();
    for (const c of list) if (c.store) stores.set(c.store, (stores.get(c.store) ?? 0) + 1);
    const [topStore, topN] = [...stores].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
    const m = INTENT_META[intent];
    notes.push({
      key: intent,
      weight: list.length,
      icon: <span className="text-[18px]">{m.emoji}</span>,
      tint: "bg-indigo-50",
      text: (
        <>
          <b className="font-semibold">{list.length} клиента</b> · {m.label.toLowerCase()}
          {topStore && topN >= 2 && (
            <span className="text-muted-foreground">
              {" "}
              · най-много от {topStore} ({topN})
            </span>
          )}
        </>
      ),
      filter: intent,
    });
  }

  const angry = read.filter((c) => c.insight!.mood === "angry" || c.insight!.mood === "furious").length;
  if (angry)
    notes.push({
      key: "angry",
      weight: 100 + angry,
      icon: <Flame className="size-[18px] text-red-500" />,
      tint: "bg-red-50",
      text: (
        <>
          <b className="font-semibold">{angry} {angry === 1 ? "ядосан клиент" : "ядосани клиенти"}</b>
          <span className="text-muted-foreground"> · бърз отговор ги успокоява най-добре</span>
        </>
      ),
      filter: "angry",
    });

  const repeat = read.filter((c) => c.insight!.unanswered >= 2).length;
  if (repeat)
    notes.push({
      key: "repeat",
      weight: 50 + repeat,
      icon: <MessagesSquare className="size-[18px] text-amber-600" />,
      tint: "bg-amber-50",
      text: (
        <>
          <b className="font-semibold">{repeat} {repeat === 1 ? "клиент е писал" : "клиенти са писали"} повече от веднъж</b>
          <span className="text-muted-foreground"> · един отговор приключва и двете</span>
        </>
      ),
      filter: "repeat",
    });

  return notes.sort((a, b) => b.weight - a.weight).slice(0, 4);
}

function Noticed({ cases, onFilter }: { cases: (QueueCase & { more: number })[]; onFilter: (f: DayFilter) => void }) {
  const notes = noticed(cases);
  return (
    <div
      className="relative overflow-hidden rounded-3xl border bg-background p-5 shadow-xs"
      style={{ animation: "card-in 0.45s cubic-bezier(.2,.8,.2,1) 0.08s both" }}
    >
      <div className="mb-3 flex items-center gap-2">
        <span className="text-[15px]" style={{ animation: "scene-bob 2.6s ease-in-out infinite" }}>
          🔍
        </span>
        <h2 className="text-[15px] font-semibold tracking-tight">Кейси забеляза</h2>
        <span className="text-xs text-muted-foreground">какво се повтаря сред чакащите</span>
      </div>
      {notes.length ? (
        <ul className="space-y-1.5">
          {notes.map((n, i) => (
            <li key={n.key} style={{ animation: `card-in 0.4s cubic-bezier(.2,.8,.2,1) ${0.2 + i * 0.09}s both` }}>
              <button
                type="button"
                onClick={() => onFilter(n.filter)}
                className="group flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left text-[13px] text-zinc-800 transition hover:bg-zinc-50"
              >
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl transition group-hover:scale-110", n.tint)}>{n.icon}</span>
                <span className="min-w-0 flex-1">{n.text}</span>
                <ArrowRight className="size-4 shrink-0 text-zinc-300 transition group-hover:translate-x-0.5 group-hover:text-zinc-600" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">Нищо не се повтаря засега. Спокоен ден 🌿</p>
      )}
    </div>
  );
}
