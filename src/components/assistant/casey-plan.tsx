"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, CalendarRange, Check, Rocket } from "lucide-react";
import { caseyPlan } from "@/app/(app)/assistant/actions";
import type { CaseyPlanItem } from "@/lib/ai/assistant";
import {
  goalsFor,
  buildPlan,
  goalCounts,
  minutesLabel,
  type PlanGoal,
} from "@/lib/assistant/casey-plan";
import {
  rangeBounds,
  type CaseyRange,
  type CaseySession,
  type CaseySettings,
} from "@/lib/assistant/casey-session";
import { DateRangeFields, defaultRange, rangeLabel } from "./casey-dates";
import { cn } from "@/lib/utils";
import { Robot } from "./robot";

const PREFS_KEY = "casey-plan-prefs";
/** Goals whose cases Кейси has to have read to sort them. */
const NEEDS_READING: PlanGoal[] = ["urgent", "shipping", "returns"];

type Prefs = { goals: PlanGoal[]; range?: CaseyRange | null };
function loadPrefs(): Prefs {
  const fallback: Prefs = { goals: ["urgent", "fresh"] };
  if (typeof window === "undefined") return fallback;
  try {
    const saved = JSON.parse(
      localStorage.getItem(PREFS_KEY) ?? "{}",
    ) as Partial<Prefs>;
    return { goals: saved.goals ?? fallback.goals, range: saved.range ?? null };
  } catch {
    return fallback;
  }
}

/** "What do you want to get done?": the agent picks goals, Кейси lays out the steps and leads. */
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
  const [pool, setPool] = useState<{
    items: CaseyPlanItem[];
    unread: number;
    at: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const save = (p: Prefs) => {
    setPrefs(p);
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  };
  const toggle = (g: PlanGoal) =>
    save({
      ...prefs,
      goals: prefs.goals.includes(g)
        ? prefs.goals.filter((x) => x !== g)
        : [...prefs.goals, g],
    });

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
  const inStore = (i: { storeId: string | null }) =>
    !only || (i.storeId ?? "none") === only;
  // Days picked by hand: only cases whose last message falls in them.
  const bounds = useMemo(
    () => (prefs.range ? rangeBounds(prefs.range) : null),
    [prefs.range],
  );
  const inDates = useCallback(
    (i: { lastMessageAt: string }) =>
      !bounds ||
      (i.lastMessageAt >= bounds.since && i.lastMessageAt < bounds.until),
    [bounds],
  );
  const mine = useMemo(
    () =>
      pool?.items.filter(
        (i) => (!only || (i.storeId ?? "none") === only) && inDates(i),
      ) ?? [],
    [pool, only, inDates],
  );
  const storeList = useMemo(() => {
    const m = new Map<
      string,
      { id: string; name: string; color: string | null; n: number }
    >();
    for (const i of pool?.items ?? []) {
      if (!inDates(i)) continue;
      const k = i.storeId ?? "none";
      const e = m.get(k) ?? {
        id: k,
        name: i.store ?? "Без магазин",
        color: i.storeColor,
        n: 0,
      };
      e.n++;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.n - a.n);
  }, [pool, inDates]);
  const counts = useMemo(
    () => (pool ? goalCounts(mine, pool.at, !!prefs.range) : null),
    [pool, mine, prefs.range],
  );
  const plan = useMemo(
    () =>
      pool ? buildPlan(mine, prefs.goals, 0, pool.at, !!prefs.range) : null,
    [pool, mine, prefs],
  );
  const byId = useMemo(
    () => new Map(pool?.items.map((i) => [i.id, i]) ?? []),
    [pool],
  );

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
      items = r.items.filter((i) => inStore(i) && inDates(i));
      at = Date.now();
    }
    const p = buildPlan(items, prefs.goals, 0, at, !!prefs.range);
    setStarting(false);
    if (!p.total)
      return setError("Нищо не чака по тези цели. 🎉 Избери други.");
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
        <h3 className="text-[12px] font-semibold tracking-wide text-white/60 uppercase">
          Дати
        </h3>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => save({ ...prefs, range: null })}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium ring-1 transition",
              !prefs.range
                ? "bg-white text-zinc-900 ring-white"
                : "bg-white/[0.06] text-white/80 ring-white/10 hover:ring-white/25",
            )}
          >
            Всички дати
          </button>
          <button
            type="button"
            onClick={() =>
              save({
                ...prefs,
                range: prefs.range ?? defaultRange(),
                goals: prefs.goals.includes("inDates")
                  ? prefs.goals
                  : [...prefs.goals, "inDates"],
              })
            }
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium ring-1 transition",
              prefs.range
                ? "bg-white text-zinc-900 ring-white"
                : "bg-white/[0.06] text-white/80 ring-white/10 hover:ring-white/25",
            )}
          >
            <CalendarRange className="size-3.5" />
            {prefs.range ? rangeLabel(prefs.range) : "Избери дати"}
          </button>
        </div>
        {prefs.range && (
          <DateRangeFields
            value={prefs.range}
            onChange={(range) => save({ ...prefs, range })}
          />
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-[12px] font-semibold tracking-wide text-white/60 uppercase">
          Какво искаш да свършиш?
        </h3>
        <div
          className={cn(
            "grid grid-cols-2 gap-2",
            !prefs.range && "sm:grid-cols-3",
          )}
        >
          {goalsFor(!!prefs.range).map((g) => {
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
                  on
                    ? "bg-violet-500/20 ring-2 ring-violet-400"
                    : "bg-white/[0.06] ring-white/10 hover:ring-white/25",
                  n === 0 && !on && "opacity-55",
                )}
              >
                <span className="flex w-full items-center gap-2">
                  <span className="text-lg leading-none">{g.emoji}</span>
                  <span
                    className={cn(
                      "ml-auto text-[15px] font-bold tabular-nums",
                      on ? "text-violet-300" : "text-white/80",
                    )}
                  >
                    {n ?? "…"}
                  </span>
                  <span
                    className={cn(
                      "flex size-4 items-center justify-center rounded-full ring-1",
                      on
                        ? "bg-violet-600 text-white ring-violet-600"
                        : "ring-white/20",
                    )}
                  >
                    {on && <Check className="size-3" strokeWidth={3} />}
                  </span>
                </span>
                <span className="mt-1.5 text-[13px] leading-tight font-semibold">
                  {g.title}
                </span>
                <span className="text-[11px] text-white/60">{g.hint}</span>
              </button>
            );
          })}
        </div>
      </section>

      {storeList.length > 1 && (
        <section className="space-y-2">
          <h3 className="text-[12px] font-semibold tracking-wide text-white/60 uppercase">
            Магазин
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {[
              {
                id: null as string | null,
                name: "Всички",
                color: null as string | null,
                n: pool?.items.filter(inDates).length ?? 0,
              },
              ...storeList,
            ].map((st) => {
              const on = only === st.id;
              return (
                <button
                  key={st.id ?? "all"}
                  type="button"
                  onClick={() => onOnly(on && st.id ? null : st.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium ring-1 transition",
                    on
                      ? "bg-white text-zinc-900 ring-white"
                      : "bg-white/[0.06] text-white/80 ring-white/10 hover:ring-white/25",
                  )}
                >
                  {st.id && (
                    <span
                      className="size-2 rounded-full"
                      style={{ background: st.color ?? "#a1a1aa" }}
                    />
                  )}
                  {st.name}
                  <span
                    className={cn(
                      "tabular-nums",
                      on ? "text-zinc-500" : "text-white/45",
                    )}
                  >
                    {st.n}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section className="rounded-2xl bg-gradient-to-br from-white/[0.06] to-violet-500/10 p-4 ring-1 ring-white/10">
        <div className="flex items-center gap-2.5">
          <Robot
            mood={starting ? "thinking" : "talking"}
            className="w-9 shrink-0"
          />
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold">
              {plan?.total ? "Ето плана ти" : "Планът ти"}
            </div>
            <div className="text-[11.5px] text-white/60">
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
              const names = s.ids
                .slice(0, 3)
                .map((id) => byId.get(id)?.customer ?? "");
              return (
                <li
                  key={s.key}
                  className="flex items-start gap-2.5 rounded-xl bg-white/[0.06] px-3 py-2 ring-1 ring-white/10"
                  style={{
                    animation: `card-in 0.3s ease-out ${i * 0.05}s both`,
                  }}
                >
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-violet-500 text-[11px] font-bold text-white">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-1.5 text-[13px]">
                      <span className="font-semibold">
                        {s.emoji} {s.title}
                      </span>
                      <span className="ml-auto shrink-0 text-[11.5px] text-white/60 tabular-nums">
                        {s.ids.length} · {minutesLabel(s.ids.length)}
                      </span>
                    </div>
                    <div className="truncate text-[11.5px] text-white/60">
                      {names.join(", ")}
                      {s.ids.length > 3 && ` и още ${s.ids.length - 3}`}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {pool &&
          pool.unread > 0 &&
          prefs.goals.some((g) => NEEDS_READING.includes(g)) && (
            <p className="mt-2 text-[11.5px] text-violet-300">
              Преди старта ще прочета {Math.min(pool.unread, 48)} нови кейса, за
              да ги подредя точно.
            </p>
          )}
      </section>

      {error && (
        <p className="rounded-xl bg-amber-400/10 px-3 py-2 text-[12.5px] text-amber-100 ring-1 ring-amber-400/30">
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={start}
        disabled={starting || !plan?.total}
        className="group relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-gradient-to-r from-violet-600 via-fuchsia-500 to-indigo-600 bg-[length:200%_100%] py-3.5 text-[15px] font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:-translate-y-0.5 disabled:opacity-50"
        style={{ animation: "casey-flow 4s linear infinite" }}
      >
        <Rocket className="size-4 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        {starting
          ? "Чета и подреждам…"
          : plan?.total
            ? `Започни плана · ${plan.total} кейса`
            : "Няма план"}
        {!starting && plan?.total ? <ArrowRight className="size-4" /> : null}
      </button>
    </div>
  );
}
