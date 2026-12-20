"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, Rocket } from "lucide-react";
import { caseyPlan } from "@/app/(app)/assistant/actions";
import type { CaseyPlanItem } from "@/lib/ai/assistant";
import { GOALS, buildPlan, goalCounts, minutesLabel, type PlanGoal, type PlanTime } from "@/lib/assistant/casey-plan";
import type { CaseySession, CaseySettings } from "@/lib/assistant/casey-session";
import { cn } from "@/lib/utils";
import { Robot } from "./robot";

const PREFS_KEY = "casey-plan-prefs";
const TIMES: { id: PlanTime; label: string }[] = [
  { id: 30, label: "30 мин" },
  { id: 60, label: "1 час" },
  { id: 120, label: "2 часа" },
  { id: 0, label: "Без лимит" },
];
/** Goals whose cases Кейси has to have read to sort them. */
const NEEDS_READING: PlanGoal[] = ["urgent", "shipping", "returns"];

type Prefs = { goals: PlanGoal[]; time: PlanTime };
function loadPrefs(): Prefs {
  const fallback: Prefs = { goals: ["urgent", "fresh"], time: 60 };
  if (typeof window === "undefined") return fallback;
  try {
    return { ...fallback, ...(JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>) };
  } catch {
    return fallback;
  }
}

/** "What do you want to get done?": the agent picks goals and time, Кейси lays out the steps and leads. */
export function PlanBuilder({
  settings,
  onOnly,
  onStart,
}: {
  settings: CaseySettings;
  onOnly: (only: string | null) => void;
  onStart: (s: CaseySession) => void;
}) {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [pool, setPool] = useState<{ items: CaseyPlanItem[]; unread: number; at: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const save = (p: Prefs) => {
    setPrefs(p);
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  };
  const toggle = (g: PlanGoal) => save({ ...prefs, goals: prefs.goals.includes(g) ? prefs.goals.filter((x) => x !== g) : [...prefs.goals, g] });

  // Every store's cases load once; the store filter works on them in the browser.
  useEffect(() => {
    let alive = true;
    caseyPlan({ only: null, analyze: false }).then((r) => {
      if (!alive) return;
      if (r.ok) setPool({ items: r.items, unread: r.unread, at: Date.now() });
      else setError(r.error);
    });
    return () => {
      alive = false;
    };
  }, []);

  const only = settings.only ?? null;
  const inStore = (i: { storeId: string | null }) => !only || (i.storeId ?? "none") === only;
  const mine = useMemo(() => pool?.items.filter((i) => !only || (i.storeId ?? "none") === only) ?? [], [pool, only]);
  const storeList = useMemo(() => {
    const m = new Map<string, { id: string; name: string; color: string | null; n: number }>();
    for (const i of pool?.items ?? []) {
      const k = i.storeId ?? "none";
      const e = m.get(k) ?? { id: k, name: i.store ?? "Без магазин", color: i.storeColor, n: 0 };
      e.n++;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.n - a.n);
  }, [pool]);
  const counts = useMemo(() => (pool ? goalCounts(mine, pool.at) : null), [pool, mine]);
  const plan = useMemo(() => (pool ? buildPlan(mine, prefs.goals, prefs.time, pool.at) : null), [pool, mine, prefs]);
  const byId = useMemo(() => new Map(pool?.items.map((i) => [i.id, i]) ?? []), [pool]);

  const start = async () => {
    if (!pool) return;
    setStarting(true);
    setError(null);
    let items = mine;
    let at = pool.at;
    // Recent cases Кейси hasn't read can't be sorted into "urgent" or "returns": read them first.
    if (pool.unread && prefs.goals.some((g) => NEEDS_READING.includes(g))) {
      const r = await caseyPlan({ only, analyze: true });
      if (!r.ok) {
        setStarting(false);
        return setError(r.error);
      }
      items = r.items.filter(inStore);
      at = Date.now();
    }
    const p = buildPlan(items, prefs.goals, prefs.time, at);
    setStarting(false);
    if (!p.total) return setError("Нищо не чака по тези цели. 🎉 Избери други.");
    const map = new Map(items.map((i) => [i.id, i]));
    const ordered = p.steps.flatMap((s) => s.ids.map((id) => map.get(id)!));
    onStart({
      // Plain order inside the run: the plan already decided who goes first (no store splashes).
      settings: { ...settings, order: "urgent" },
      items: ordered,
      done: [],
      currentId: ordered[0].id,
      splashed: [],
      startedAt: Date.now(),
      finishedAt: null,
      active: true,
      plan: { steps: p.steps },
    });
  };

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h3 className="text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">Какво искаш да свършиш?</h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {GOALS.map((g) => {
            const on = prefs.goals.includes(g.key);
            const n = counts?.[g.key];
            return (
              <button
                key={g.key}
                type="button"
                onClick={() => toggle(g.key)}
                aria-pressed={on}
                className={cn(
                  "relative flex flex-col items-start rounded-2xl p-3 text-left ring-1 transition hover:-translate-y-0.5",
                  on ? "bg-violet-50 ring-2 ring-violet-500" : "bg-white ring-zinc-200 hover:ring-zinc-300",
                  n === 0 && !on && "opacity-55",
                )}
              >
                <span className="flex w-full items-center gap-2">
                  <span className="text-lg leading-none">{g.emoji}</span>
                  <span className={cn("ml-auto text-[15px] font-bold tabular-nums", on ? "text-violet-700" : "text-zinc-700")}>{n ?? "…"}</span>
                  <span
                    className={cn(
                      "flex size-4 items-center justify-center rounded-full ring-1",
                      on ? "bg-violet-600 text-white ring-violet-600" : "ring-zinc-300",
                    )}
                  >
                    {on && <Check className="size-3" strokeWidth={3} />}
                  </span>
                </span>
                <span className="mt-1.5 text-[13px] leading-tight font-semibold">{g.title}</span>
                <span className="text-[11px] text-zinc-500">{g.hint}</span>
              </button>
            );
          })}
        </div>
      </section>

      {storeList.length > 1 && (
        <section className="space-y-2">
          <h3 className="text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">Магазин</h3>
          <div className="flex flex-wrap gap-1.5">
            {[{ id: null as string | null, name: "Всички", color: null as string | null, n: pool?.items.length ?? 0 }, ...storeList].map((st) => {
              const on = only === st.id;
              return (
                <button
                  key={st.id ?? "all"}
                  type="button"
                  onClick={() => onOnly(on && st.id ? null : st.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium ring-1 transition",
                    on ? "bg-zinc-900 text-white ring-zinc-900" : "bg-white text-zinc-700 ring-zinc-200 hover:ring-zinc-300",
                  )}
                >
                  {st.id && <span className="size-2 rounded-full" style={{ background: st.color ?? "#a1a1aa" }} />}
                  {st.name}
                  <span className={cn("tabular-nums", on ? "text-white/70" : "text-zinc-400")}>{st.n}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section className="space-y-2">
        <h3 className="text-[12px] font-semibold tracking-wide text-zinc-500 uppercase">Колко време имаш?</h3>
        <div className="flex flex-wrap gap-1.5">
          {TIMES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => save({ ...prefs, time: t.id })}
              className={cn(
                "rounded-full px-3 py-1.5 text-[12.5px] font-medium ring-1 transition",
                prefs.time === t.id ? "bg-zinc-900 text-white ring-zinc-900" : "bg-white text-zinc-700 ring-zinc-200 hover:ring-zinc-300",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      <section className="rounded-2xl bg-gradient-to-br from-zinc-50 to-violet-50/60 p-4 ring-1 ring-zinc-200">
        <div className="flex items-center gap-2.5">
          <Robot mood={starting ? "thinking" : "talking"} className="w-9 shrink-0" />
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold">{plan?.total ? "Ето плана ти" : "Планът ти"}</div>
            <div className="text-[11.5px] text-zinc-500">
              {!plan
                ? "Броя кейсовете…"
                : plan.total
                  ? `${plan.steps.length} ${plan.steps.length === 1 ? "стъпка" : "стъпки"} · ${plan.total} кейса · ${minutesLabel(plan.total)}`
                  : "Избери поне една цел с кейсове."}
            </div>
          </div>
        </div>
        {plan && plan.steps.length > 0 && (
          <ol className="mt-3 space-y-1.5">
            {plan.steps.map((s, i) => {
              const names = s.ids.slice(0, 3).map((id) => byId.get(id)?.customer ?? "");
              return (
                <li
                  key={s.key}
                  className="flex items-start gap-2.5 rounded-xl bg-white px-3 py-2 ring-1 ring-black/5"
                  style={{ animation: `card-in 0.3s ease-out ${i * 0.05}s both` }}
                >
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-[11px] font-bold text-white">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-1.5 text-[13px]">
                      <span className="font-semibold">
                        {s.emoji} {s.title}
                      </span>
                      <span className="ml-auto shrink-0 text-[11.5px] text-zinc-500 tabular-nums">
                        {s.ids.length} · {minutesLabel(s.ids.length)}
                      </span>
                    </div>
                    <div className="truncate text-[11.5px] text-zinc-500">
                      {names.join(", ")}
                      {s.ids.length > 3 && ` и още ${s.ids.length - 3}`}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {plan && plan.left > 0 && (
          <p className="mt-2 text-[11.5px] text-zinc-500">
            Не влизат в това време: {plan.left} {plan.left === 1 ? "кейс" : "кейса"}. Ще са в следващия план.
          </p>
        )}
        {pool && pool.unread > 0 && prefs.goals.some((g) => NEEDS_READING.includes(g)) && (
          <p className="mt-2 text-[11.5px] text-violet-700">Преди старта ще прочета {Math.min(pool.unread, 48)} нови кейса, за да ги подредя точно.</p>
        )}
      </section>

      {error && <p className="rounded-xl bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900 ring-1 ring-amber-200">{error}</p>}

      <button
        type="button"
        onClick={start}
        disabled={starting || !plan?.total}
        className="group relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-gradient-to-r from-violet-600 via-fuchsia-500 to-indigo-600 bg-[length:200%_100%] py-3.5 text-[15px] font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:-translate-y-0.5 disabled:opacity-50"
        style={{ animation: "casey-flow 4s linear infinite" }}
      >
        <Rocket className="size-4 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        {starting ? "Чета и подреждам…" : plan?.total ? `Започни плана · ${plan.total} кейса` : "Няма план"}
        {!starting && plan?.total ? <ArrowRight className="size-4" /> : null}
      </button>
    </div>
  );
}
