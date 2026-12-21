"use client";

import { createPortal } from "react-dom";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  Clock,
  Flame,
  GripVertical,
  Hourglass,
  ListChecks,
  Rocket,
  SlidersHorizontal,
  Sparkles,
  Store,
  Trophy,
  X,
  Zap,
  CalendarRange,
} from "lucide-react";
import { toast } from "sonner";
import { caseyDueReminders, caseyRun, caseySnooze } from "@/app/(app)/assistant/actions";
import { markSpam, setStatus } from "@/app/(app)/inbox/actions";
import type { CaseyOrder, CaseyQueueItem } from "@/lib/ai/assistant";
import type { ChannelType } from "@/db/schema";
import type { LinkedIdentity } from "@/lib/links/service";
import { callCasey, setCaseyMode, useCaseyCall, useCaseyMode } from "@/lib/assistant/casey-mode-pref";
import {
  caseyAfter,
  markDone,
  periodBounds,
  saveSession,
  saveSettings,
  updateSession,
  useCaseySession,
  useCaseySettings,
  type CaseyPeriod,
  type CaseySession,
  type CaseySettings,
} from "@/lib/assistant/casey-session";
import { loadPrefs, playSound } from "@/lib/notify/sounds";
import { cn } from "@/lib/utils";
import { Robot } from "./robot";
import { CaseyModePopup, type RunInfo } from "./casey-mode";
import { queueDraftFor } from "./casey-events";
import { PlanBuilder } from "./casey-plan";
import { DateRangeFields, defaultRange, rangeLabel } from "./casey-dates";
import type { PlanStep } from "@/lib/assistant/casey-plan";

/* ───────────── Shared frame ───────────── */

function Frame({ children, onClose, wide }: { children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement;
      e.stopImmediatePropagation();
      if (e.key === "Escape") onClose();
      else if (!typing) return;
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 text-white" role="dialog" aria-modal aria-label="Кейси мод">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,#3b1d6e_0%,#1b1233_45%,#0f0b1f_100%)]" style={{ animation: "casey-fade 0.25s ease-out both" }} />
      <div
        className={cn(
          "relative max-h-[92vh] w-full overflow-y-auto rounded-[28px] bg-white/[0.04] shadow-2xl ring-1 ring-white/10 backdrop-blur-xl",
          wide ? "max-w-3xl" : "max-w-xl",
        )}
        style={{ animation: "casey-pop 0.5s cubic-bezier(.2,.9,.25,1.1) both" }}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 z-10 rounded-full p-1.5 text-white/60 hover:bg-white/10"
          aria-label="Изключи Кейси мод (Esc)"
          title="Изключи Кейси мод (Esc)"
        >
          <X className="size-4" />
        </button>
        {children}
      </div>
    </div>
  );
}

/* ───────────── Start screen ───────────── */

const ORDERS: { id: CaseyOrder; emoji: string; title: string; hint: string }[] = [
  {
    id: "urgent",
    emoji: "🔥",
    title: "Най-спешните първо",
    hint: "Сърдитите и спешните най-отпред",
  },
  {
    id: "stores",
    emoji: "🏪",
    title: "По магазини",
    hint: "Магазин по магазин, в твоя ред",
  },
  {
    id: "oldest",
    emoji: "⏳",
    title: "Най-дълго чакащите",
    hint: "Който чака най-много, е пръв",
  },
  {
    id: "newest",
    emoji: "🆕",
    title: "Най-новите първо",
    hint: "Каквото току-що е дошло",
  },
];
const PERIODS: { id: CaseyPeriod; label: string }[] = [
  { id: "today", label: "Днес" },
  { id: "2d", label: "Вчера и днес" },
  { id: "3d", label: "3 дни" },
  { id: "7d", label: "7 дни" },
  { id: "all", label: "Всички" },
];

type Preview = {
  items: CaseyQueueItem[];
  stores: { id: string; name: string; color: string | null; count: number }[];
};

function Setup({ session, onStart, onClose }: { session: CaseySession | null; onStart: (s: CaseySession) => void; onClose: () => void }) {
  const settings = useCaseySettings();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resumable = session && !session.finishedAt && session.done.length < session.items.length ? session : null;

  const set = (patch: Partial<CaseySettings>) => saveSettings({ ...settings, ...patch });

  const { since, until } = periodBounds(settings);

  // How many cases the choice gives (no reading by Кейси yet: that's on start).
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      caseyRun({
        order: settings.order,
        since,
        until,
        storeOrder: settings.storeOrder,
        analyze: false,
        only: settings.only ?? null,
      }).then((r) => {
        if (!alive) return;
        setLoading(false);
        if (r.ok) setPreview({ items: r.items, stores: r.stores });
        else setError(r.error);
      });
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [settings.order, since, until, settings.storeOrder, settings.only]);

  // Stores in the agent's order (new ones at the end).
  const stores = useMemo(() => {
    const list = preview?.stores ?? [];
    const rank = (id: string) => {
      const i = settings.storeOrder.indexOf(id);
      return i < 0 ? 1e6 : i;
    };
    return [...list].sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name));
  }, [preview, settings.storeOrder]);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= stores.length || from === to) return;
    const ids = stores.map((s) => s.id);
    const [x] = ids.splice(from, 1);
    ids.splice(to, 0, x);
    set({ storeOrder: ids });
  };

  const start = async () => {
    setStarting(true);
    setError(null);
    const r = await caseyRun({
      order: settings.order,
      since,
      until,
      storeOrder: settings.storeOrder,
      analyze: settings.order === "urgent",
      only: settings.only ?? null,
    });
    setStarting(false);
    if (!r.ok) return setError(r.error);
    if (!r.items.length) return setError("Няма чакащи кейсове за този период. 🎉");
    onStart({
      settings,
      items: r.items,
      done: [],
      currentId: r.items[0].id,
      splashed: [],
      startedAt: Date.now(),
      finishedAt: null,
      active: true,
    });
  };

  const count = preview?.items.length ?? 0;
  const planMode = (settings.mode ?? "plan") === "plan";

  return (
    <Frame onClose={onClose} wide={planMode}>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-gradient-to-b from-violet-500/25 via-fuchsia-400/10 to-transparent" />
      <div className="relative flex items-center gap-4 px-6 pt-6">
        <Robot mood={starting ? "thinking" : "idle"} wave={!starting} className="w-24 shrink-0" />
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">
            <Sparkles className="size-3" /> Кейси мод
          </div>
          <h2 className="mt-1.5 text-xl font-bold tracking-tight">
            {starting ? "Подреждам кейсовете…" : planMode ? "Какъв е планът за днес?" : "Как да минем кейсовете?"}
          </h2>
          <p className="text-[13px] text-white/70">
            {starting && settings.order === "urgent"
              ? "Чета новите, за да знам кои са най-спешни. Отнема малко."
              : planMode
                ? "Кажи ми какво искаш да свършиш. Аз ще го разделя на стъпки и ще те водя."
                : "Избери реда и периода, а аз ще те водя един по един."}
          </p>
        </div>
      </div>

      <div className="relative space-y-5 px-6 pt-5 pb-6">
        <div className="flex rounded-full bg-white/[0.08] p-1 text-[12.5px] font-semibold" role="tablist">
          {(
            [
              { id: "plan", icon: ListChecks, label: "План за действие" },
              {
                id: "manual",
                icon: SlidersHorizontal,
                label: "Сам избирам реда",
              },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={(settings.mode ?? "plan") === t.id}
              onClick={() => set({ mode: t.id })}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 transition",
                (settings.mode ?? "plan") === t.id ? "bg-white/15 text-white shadow-sm" : "text-white/55 hover:text-white",
              )}
            >
              <t.icon className="size-3.5" /> {t.label}
            </button>
          ))}
        </div>

        {resumable && (
          <button
            type="button"
            onClick={() => onStart({ ...resumable, active: true })}
            className="flex w-full items-center gap-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 p-3.5 text-left text-white shadow-md shadow-emerald-500/30 transition hover:-translate-y-0.5"
          >
            <Zap className="size-5" />
            <div className="flex-1">
              <div className="text-[14px] font-semibold">Продължи, откъдето спря</div>
              <div className="text-[12px] text-white/85">
                {resumable.done.length} от {resumable.items.length} готови ·{" "}
                {resumable.plan ? `план с ${resumable.plan.steps.length} стъпки` : ORDERS.find((o) => o.id === resumable.settings.order)?.title}
              </div>
            </div>
            <ArrowRight className="size-5" />
          </button>
        )}

        {!planMode && (
          <>
            <section className="space-y-2">
              <h3 className="text-[12px] font-semibold tracking-wide text-white/60 uppercase">Ред</h3>
              <div className="grid grid-cols-2 gap-2">
                {ORDERS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => set({ order: o.id })}
                    className={cn(
                      "flex items-start gap-2.5 rounded-2xl p-3 text-left ring-1 transition hover:-translate-y-0.5",
                      settings.order === o.id ? "bg-violet-500/20 ring-2 ring-violet-400" : "bg-white/[0.06] ring-white/10 hover:ring-white/25",
                    )}
                  >
                    <span className="text-xl leading-none">{o.emoji}</span>
                    <span>
                      <span className="block text-[13px] font-semibold">{o.title}</span>
                      <span className="block text-[11.5px] text-white/60">{o.hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <section className="space-y-2">
              <h3 className="text-[12px] font-semibold tracking-wide text-white/60 uppercase">Период</h3>
              <div className="flex flex-wrap gap-1.5">
                {PERIODS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => set({ period: p.id })}
                    className={cn(
                      "rounded-full px-3 py-1.5 text-[12.5px] font-medium ring-1 transition",
                      settings.period === p.id ? "bg-white text-zinc-900 ring-white" : "bg-white/[0.06] text-white/80 ring-white/10 hover:ring-white/25",
                    )}
                  >
                    {p.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => set({ period: "custom", range: settings.range ?? defaultRange() })}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium ring-1 transition",
                    settings.period === "custom" ? "bg-white text-zinc-900 ring-white" : "bg-white/[0.06] text-white/80 ring-white/10 hover:ring-white/25",
                  )}
                >
                  <CalendarRange className="size-3.5" />
                  {settings.period === "custom" && settings.range ? rangeLabel(settings.range) : "Избери дати"}
                </button>
              </div>
              {settings.period === "custom" && (
                <DateRangeFields value={settings.range ?? defaultRange()} onChange={(range) => set({ period: "custom", range })} />
              )}
            </section>
          </>
        )}

        {!planMode && (
          <section className="space-y-2">
            <h3 className="text-[12px] font-semibold tracking-wide text-white/60 uppercase">Магазин</h3>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => set({ only: null })}
                className={cn(
                  "rounded-full px-3 py-1.5 text-[12.5px] font-medium ring-1 transition",
                  !settings.only ? "bg-white text-zinc-900 ring-white" : "bg-white/[0.06] text-white/80 ring-white/10 hover:ring-white/25",
                )}
              >
                Всички
              </button>
              {[...(preview?.stores ?? [])]
                .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
                .map((st) => {
                  const on = settings.only === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => set({ only: on ? null : st.id })}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium ring-1 transition",
                        on ? "bg-white text-zinc-900 ring-white" : "bg-white/[0.06] text-white/80 ring-white/10 hover:ring-white/25",
                        !st.count && !on && "opacity-50",
                      )}
                    >
                      <span className="size-2 rounded-full" style={{ background: st.color ?? "#a1a1aa" }} />
                      {st.name}
                      <span className={cn("tabular-nums", on ? "text-zinc-500" : "text-white/45")}>{st.count}</span>
                    </button>
                  );
                })}
            </div>
          </section>
        )}

        {planMode && <PlanBuilder settings={settings} onOnly={(only) => set({ only })} onStart={onStart} />}

        {!planMode && settings.order === "stores" && !settings.only && (
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[12px] font-semibold tracking-wide text-white/60 uppercase">Ред на магазините</h3>
              <span className="text-[11px] text-white/45">влачи или ползвай стрелките</span>
            </div>
            <StoreOrderList stores={stores} onMove={move} empty={!stores.length && !loading} />
            <label className="flex cursor-pointer items-center gap-2 pt-1 text-[12.5px] text-white/80">
              <input
                type="checkbox"
                checked={settings.storeSplash}
                onChange={(e) => set({ storeSplash: e.target.checked })}
                className="size-4 accent-violet-600"
              />
              Кажи ми, когато минаваме на следващия магазин
            </label>
          </section>
        )}

        {!planMode && error && <p className="rounded-xl bg-amber-400/10 px-3 py-2 text-[12.5px] text-amber-100 ring-1 ring-amber-400/30">{error}</p>}

        {!planMode && (
          <button
            type="button"
            onClick={start}
            disabled={starting || loading || !count}
            className="group relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-gradient-to-r from-violet-600 via-fuchsia-500 to-indigo-600 bg-[length:200%_100%] py-3.5 text-[15px] font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:-translate-y-0.5 disabled:opacity-50"
            style={{ animation: "casey-flow 4s linear infinite" }}
          >
            <Rocket className="size-4 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            {starting ? "Подреждам…" : loading ? "Броя кейсовете…" : count ? `Започни · ${count} ${count === 1 ? "кейс" : "кейса"}` : "Няма кейсове"}
          </button>
        )}
      </div>
    </Frame>
  );
}

/* ───────────── Store order: drag with live reflow ───────────── */

type StoreRow = {
  id: string;
  name: string;
  color: string | null;
  count: number;
};
type Drag = {
  id: string;
  from: number;
  startY: number;
  dy: number;
  rowH: number;
  settling: boolean;
};

function StoreOrderList({ stores, onMove, empty }: { stores: StoreRow[]; onMove: (from: number, to: number) => void; empty: boolean }) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const [instant, setInstant] = useState(false);
  const rows = useRef(new Map<string, HTMLLIElement>());
  const tops = useRef(new Map<string, number>());
  const skipFlip = useRef(false);
  const order = stores.map((s) => s.id).join(",");

  const target = drag ? Math.max(0, Math.min(stores.length - 1, drag.from + Math.round(drag.dy / drag.rowH))) : -1;

  // Arrow moves glide (FLIP): each row starts where it was and slides to its new place.
  useLayoutEffect(() => {
    const prev = tops.current;
    const next = new Map<string, number>();
    rows.current.forEach((el, id) => next.set(id, el.offsetTop));
    if (!skipFlip.current) {
      rows.current.forEach((el, id) => {
        const before = prev.get(id);
        const after = next.get(id);
        if (before == null || after == null || before === after) return;
        el.animate([{ transform: `translateY(${before - after}px)` }, { transform: "translateY(0)" }], {
          duration: 260,
          easing: "cubic-bezier(.2,.8,.2,1)",
        });
      });
    }
    skipFlip.current = false;
    tops.current = next;
  }, [order]);

  // Right after a drop the rows are already in place: show the new order without sliding again.
  useEffect(() => {
    if (!instant) return;
    const r = requestAnimationFrame(() => setInstant(false));
    return () => cancelAnimationFrame(r);
  }, [instant]);

  const onPointerDown = (e: React.PointerEvent<HTMLLIElement>, id: string, from: number) => {
    if ((e.target as HTMLElement).closest("button") || e.button !== 0) return;
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      /* the pointer is already gone */
    }
    const gap = 4;
    setDrag({
      id,
      from,
      startY: e.clientY,
      dy: 0,
      rowH: el.offsetHeight + gap,
      settling: false,
    });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag || drag.settling) return;
    // Keep the row inside the list.
    const min = -drag.from * drag.rowH;
    const max = (stores.length - 1 - drag.from) * drag.rowH;
    setDrag({
      ...drag,
      dy: Math.max(min - 12, Math.min(max + 12, e.clientY - drag.startY)),
    });
  };
  const onPointerUp = () => {
    if (!drag || drag.settling) return;
    const to = target;
    // Glide into the slot, then commit the order without a second animation.
    setDrag({ ...drag, dy: (to - drag.from) * drag.rowH, settling: true });
    setTimeout(() => {
      skipFlip.current = true;
      setInstant(true);
      setDrag(null);
      if (to !== drag.from) onMove(drag.from, to);
    }, 170);
  };

  return (
    <ol className="relative space-y-1 select-none" onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
      {stores.map((s, i) => {
        const dragging = drag?.id === s.id;
        let shift = 0;
        if (drag && !dragging) {
          if (drag.from < target && i > drag.from && i <= target) shift = -drag.rowH;
          else if (target < drag.from && i >= target && i < drag.from) shift = drag.rowH;
        }
        const shown = dragging ? target : i + Math.sign(shift);
        return (
          <li
            key={s.id}
            ref={(el) => {
              if (el) rows.current.set(s.id, el);
              else rows.current.delete(s.id);
            }}
            onPointerDown={(e) => onPointerDown(e, s.id, i)}
            style={{
              transform: dragging ? `translateY(${drag.dy}px) scale(1.025)` : `translateY(${shift}px)`,
              transition: instant
                ? "none"
                : dragging
                  ? drag.settling
                    ? "transform 170ms cubic-bezier(.2,.8,.2,1)"
                    : "box-shadow 150ms"
                  : "transform 220ms cubic-bezier(.2,.8,.2,1)",
              touchAction: "none",
            }}
            className={cn(
              "relative flex items-center gap-2 rounded-xl bg-white/[0.06] px-2 py-1.5 ring-1",
              dragging ? "z-10 cursor-grabbing shadow-xl shadow-violet-500/25 ring-2 ring-violet-400" : "cursor-grab ring-white/10 hover:ring-white/25",
              !s.count && !dragging && "opacity-55",
            )}
            title={s.count ? undefined : "Няма чакащи кейсове в този период"}
          >
            <GripVertical className={cn("size-3.5", dragging ? "text-violet-300" : "text-white/45")} />
            <span className={cn("w-4 text-[11px] font-semibold tabular-nums transition-colors", dragging ? "text-violet-300" : "text-white/45")}>
              {shown + 1}
            </span>
            <span className="size-2 rounded-full" style={{ background: s.color ?? "#a1a1aa" }} />
            <span className="flex-1 truncate text-[13px] font-medium">{s.name}</span>
            <span className={cn("rounded-full px-1.5 text-[11px] tabular-nums", s.count ? "bg-white/[0.08] text-white/70" : "text-white/45")}>
              {s.count || "0 ✓"}
            </span>
            <button
              type="button"
              onClick={() => onMove(i, i - 1)}
              disabled={i === 0 || !!drag}
              className="rounded p-0.5 text-white/60 hover:bg-white/10 disabled:opacity-30"
              aria-label="Нагоре"
            >
              <ArrowUp className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onMove(i, i + 1)}
              disabled={i === stores.length - 1 || !!drag}
              className="rounded p-0.5 text-white/60 hover:bg-white/10 disabled:opacity-30"
              aria-label="Надолу"
            >
              <ArrowDown className="size-3.5" />
            </button>
          </li>
        );
      })}
      {/* Where the row will land. */}
      {drag && (
        <li
          aria-hidden
          className="pointer-events-none absolute inset-x-0 rounded-xl border-2 border-dashed border-violet-400/50 bg-violet-500/10"
          style={{
            top: target * drag.rowH,
            height: drag.rowH - 4,
            transition: "top 220ms cubic-bezier(.2,.8,.2,1)",
          }}
        />
      )}
      {empty && <li className="text-[12.5px] text-white/60">Няма магазини.</li>}
    </ol>
  );
}

/* ───────────── Next store splash ───────────── */

function StoreSplash({
  prev,
  store,
  color,
  count,
  first,
  onGo,
}: {
  prev: string | null;
  store: string;
  color: string | null;
  count: number;
  first: boolean;
  onGo: () => void;
}) {
  useEffect(() => {
    const t = setTimeout(onGo, 3200);
    const onKey = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      if (["Enter", " ", "ArrowRight", "Escape"].includes(e.key)) {
        e.preventDefault();
        onGo();
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey, { capture: true });
    };
  }, [onGo]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 text-white" role="dialog" aria-modal aria-label="Следващ магазин" onClick={onGo}>
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,#3b1d6e_0%,#1b1233_45%,#0f0b1f_100%)]" style={{ animation: "casey-fade 0.25s ease-out both" }} />
      <div className="pointer-events-none absolute top-1/2 left-1/2 size-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-25 blur-3xl" style={{ background: color ?? "#8b5cf6" }} />
      <Confetti />
      <div
        className="relative w-full max-w-md p-7 text-center"
        style={{
          animation: "casey-pop 0.55s cubic-bezier(.2,.9,.25,1.2) both",
        }}
      >
        <Robot mood="talking" wave emotion="happy" className="mx-auto w-36" />
        {!first && prev && (
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-400/15 px-3 py-1 text-[12.5px] font-semibold text-emerald-200 ring-1 ring-emerald-400/30">
            ✅ {prev} е готов!
          </div>
        )}
        <div className="mt-4 text-[14px] font-medium text-white/60">{first ? "Започваме с" : "Следващ магазин"}</div>
        <div className="mt-1 flex items-center justify-center gap-2.5 text-[32px] font-bold tracking-tight">
          <Store className="size-7" style={{ color: color ?? "#8b5cf6" }} />
          {store}
        </div>
        <div className="mt-1 text-[14px] text-white/70">
          {count} {count === 1 ? "кейс" : "кейса"} чакат
        </div>
        <button
          type="button"
          className="mt-6 inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-[14px] font-semibold text-zinc-900 shadow-lg shadow-violet-900/40 transition hover:bg-violet-200"
        >
          Давай <ArrowRight className="size-4" />
        </button>
        <div className="mt-3 text-[11.5px] text-white/40">Enter или → · продължава само след малко</div>
      </div>
    </div>
  );
}

/* ───────────── Plan: the screen between steps ───────────── */

function StepSplash({
  steps,
  at,
  left,
  done,
  onGo,
  onClose,
}: {
  steps: PlanStep[];
  at: number;
  left: number;
  done: string[];
  onGo: () => void;
  onClose: () => void;
}) {
  const step = steps[at];
  const first = at === 0;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopImmediatePropagation();
      if (["Enter", " ", "ArrowRight"].includes(e.key)) {
        e.preventDefault();
        onGo();
      } else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [onGo, onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 text-white" role="dialog" aria-modal aria-label={`Стъпка ${at + 1}: ${step.title}`}>
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,#3b1d6e_0%,#1b1233_45%,#0f0b1f_100%)]" style={{ animation: "casey-fade 0.25s ease-out both" }} />
      {!first && <Confetti />}
      <div
        className="relative w-full max-w-md p-6"
        style={{ animation: "casey-pop 0.55s cubic-bezier(.2,.9,.25,1.2) both" }}
      >
        <button
          type="button"
          onClick={onClose}
          className="fixed top-4 right-6 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] text-white/75 hover:bg-white/10 hover:text-white"
          aria-label="Изключи Кейси мод (Esc)"
        >
          <X className="size-4" /> Изход <kbd className="rounded bg-white/10 px-1 text-[10.5px]">Esc</kbd>
        </button>
        <div className="text-center">
          <Robot mood="talking" wave emotion="happy" className="mx-auto w-32" />
          {!first && (
            <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-400/15 px-3 py-1 text-[12.5px] font-semibold text-emerald-200 ring-1 ring-emerald-400/30">
              ✅ {steps[at - 1].title}: готово!
            </div>
          )}
          <div className="mt-3 text-[13px] font-medium text-white/60">
            {first ? "Започваме" : "Следва"} · стъпка {at + 1} от {steps.length}
          </div>
          <div className="mt-1 text-[28px] font-bold tracking-tight">
            {step.emoji} {step.title}
          </div>
          <div className="mt-1 text-[13.5px] text-white/70">
            {left} {left === 1 ? "кейс" : "кейса"} · {step.why}
          </div>
        </div>
        <ol className="mt-6 space-y-1 rounded-2xl bg-white/[0.06] p-2 ring-1 ring-white/10 backdrop-blur-md">
          {steps.map((st, i) => {
            const finished = st.ids.filter((x) => done.includes(x)).length;
            const state = i < at ? "done" : i === at ? "now" : "later";
            return (
              <li
                key={st.key}
                className={cn(
                  "flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-[12.5px]",
                  state === "now" ? "bg-violet-500/20 font-semibold text-white ring-1 ring-violet-400/40" : state === "done" ? "text-white/40" : "text-white/75",
                )}
              >
                <span
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-full text-[10.5px] font-bold",
                    state === "done" ? "bg-emerald-500 text-white" : state === "now" ? "bg-violet-500 text-white" : "bg-white/10 text-white/60",
                  )}
                >
                  {state === "done" ? <Check className="size-3" strokeWidth={3} /> : i + 1}
                </span>
                <span className={cn("flex-1", state === "done" && "line-through")}>
                  {st.emoji} {st.title}
                </span>
                <span className="tabular-nums">{state === "later" ? st.ids.length : `${finished}/${st.ids.length}`}</span>
              </li>
            );
          })}
        </ol>
        <button
          type="button"
          onClick={onGo}
          autoFocus
          className="mt-5 flex w-full items-center justify-center gap-1.5 rounded-2xl bg-white py-3 text-[14px] font-semibold text-zinc-900 shadow-lg shadow-violet-900/40 transition hover:bg-violet-200"
        >
          {first ? "Давай" : "Към следващата стъпка"} <ArrowRight className="size-4" />
        </button>
      </div>
    </div>
  );
}
function Confetti() {
  const bits = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => ({
        left: (i * 37) % 100,
        delay: (i % 7) * 0.12,
        dur: 1.6 + (i % 5) * 0.25,
        color: ["#8b5cf6", "#ec4899", "#f59e0b", "#10b981", "#0ea5e9"][i % 5],
        rot: (i * 47) % 360,
      })),
    [],
  );
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {bits.map((b, i) => (
        <span
          key={i}
          className="absolute top-[-12px] h-2.5 w-1.5 rounded-sm"
          style={{
            left: `${b.left}%`,
            background: b.color,
            transform: `rotate(${b.rot}deg)`,
            animation: `confetti-fall ${b.dur}s ease-in ${b.delay}s both`,
          }}
        />
      ))}
    </div>
  );
}

/* ───────────── Finish ───────────── */

function Finish({ session, onAgain, onClose }: { session: CaseySession; onAgain: () => void; onClose: () => void }) {
  const mins = Math.max(1, Math.round(((session.finishedAt ?? session.startedAt) - session.startedAt) / 60_000));
  const done = session.done.length;
  const per = done ? Math.max(1, Math.round(mins / done)) : 0;
  const stores = new Set(session.items.filter((i) => session.done.includes(i.id)).map((i) => i.storeId)).size;
  const angry = session.items.filter((i) => session.done.includes(i.id) && (i.mood === "furious" || i.mood === "angry" || i.mood === "upset")).length;
  return (
    <Frame onClose={onClose}>
      <Confetti />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-gradient-to-b from-amber-300/30 via-fuchsia-300/10 to-transparent" />
      <div className="relative px-6 pt-7 pb-6 text-center">
        <Robot mood="talking" wave emotion="happy" className="mx-auto w-32" />
        <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 px-3 py-1 text-[12px] font-semibold text-amber-200">
          <Trophy className="size-3.5" /> Готово!
        </div>
        <h2 className="mt-2 text-2xl font-bold tracking-tight">{session.plan ? "Планът е изпълнен! 🎉" : "Браво, мина всичко! 🎉"}</h2>
        <p className="text-[13px] text-white/70">
          {session.plan
            ? `Мина ${session.plan.steps.length} ${session.plan.steps.length === 1 ? "стъпка" : "стъпки"}: ${session.plan.steps.map((s) => `${s.emoji} ${s.title}`).join(", ")}.`
            : "Опашката е празна. Кейси е горд с теб."}
        </p>
        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat icon={<Zap className="size-4 text-violet-300" />} value={`${done}/${session.items.length}`} label="кейса" />
          <Stat icon={<Clock className="size-4 text-sky-300" />} value={`${mins} мин`} label="общо" />
          <Stat icon={<Hourglass className="size-4 text-emerald-300" />} value={per ? `~${per} мин` : "—"} label="на кейс" />
          <Stat icon={<Flame className="size-4 text-rose-300" />} value={`${angry}`} label="укротени 😤" />
        </div>
        {stores > 1 && <p className="mt-3 text-[12px] text-white/60">Мина през {stores} магазина.</p>}
        <div className="mt-6 flex justify-center gap-2">
          <button
            type="button"
            onClick={onAgain}
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-[13px] font-semibold text-zinc-900 hover:bg-violet-200"
          >
            <Rocket className="size-4" /> {session.plan ? "Нов план" : "Нова игра"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-[13px] font-medium text-white/70 ring-1 ring-white/10 hover:bg-white/10"
          >
            Изключи Кейси мод
          </button>
        </div>
      </div>
    </Frame>
  );
}

function Stat({ icon, value, label }: { icon: React.ReactNode; value: string; label: string }) {
  return (
    <div className="rounded-2xl bg-white/[0.05] p-3 ring-1 ring-white/10" style={{ animation: "card-in 0.4s ease-out both" }}>
      <div className="flex justify-center">{icon}</div>
      <div className="mt-1 text-[17px] font-bold tabular-nums">{value}</div>
      <div className="text-[11px] text-white/60">{label}</div>
    </div>
  );
}

/* ───────────── HUD (popup hidden while you write the reply) ───────────── */

const slotOf = () => document.querySelector<HTMLElement>("[data-casey-hud-slot]");
const noSubscribe = () => () => {};

/** A small pill in the reply tabs row (out of the way of the composer's buttons). */
function Hud({ run, onShow, onNext }: { run: RunInfo | null; onShow: () => void; onNext: () => void }) {
  const slot = useSyncExternalStore(noSubscribe, slotOf, () => null);
  if (!slot) return null;
  return createPortal(
    <div
      className="flex shrink-0 items-center rounded-full bg-zinc-900 p-0.5 pl-1 text-white shadow-sm ring-1 ring-violet-500/30"
      style={{ animation: "card-in 0.3s ease-out both" }}
    >
      <button type="button" onClick={onShow} className="flex items-center gap-1.5 rounded-full px-1.5 py-0.5 hover:bg-white/10" title="Покажи Кейси">
        <Robot mood="idle" className="w-[18px]" />
        <span className="text-[11px] font-semibold max-[1100px]:hidden">Кейси</span>
        {run && (
          <span className="text-[10.5px] text-white/60 tabular-nums">
            {run.step ? `${run.step.emoji} ${run.step.n}/${run.step.steps} · ` : ""}
            {run.index + 1}/{run.total} · ✓{run.done}
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={onNext}
        className="inline-flex h-6 items-center gap-1 rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 px-2.5 text-[11px] font-semibold hover:brightness-110"
      >
        {run ? "Следващ" : "Обратно в играта"} <ArrowRight className="size-3" />
      </button>
    </div>,
    slot,
  );
}

/* ───────────── The host: what Кейси mode shows for the open case ───────────── */

type CaseProps = {
  conversationId: string;
  customer: string;
  store: string | null;
  storeColor: string | null;
  channelType: ChannelType;
  subject: string | null;
  lastMessageAt: string;
  waitingSince: string | null;
  gorgiasUrl: string | null;
  shopify?: React.ReactNode;
  linked?: LinkedIdentity;
  to: string;
  customerLang: string | null;
};

export function CaseyModeHost({ onNavigate, ...c }: CaseProps & { onNavigate: (id: string) => void }) {
  const on = useCaseyMode();
  const called = useCaseyCall();
  const session = useCaseySession();
  // Кейси was called to another case, or the case page is gone: the call is over.
  useEffect(() => {
    if (called && called !== c.conversationId) callCasey(null);
  }, [called, c.conversationId]);
  useEffect(() => () => callCasey(null), []);
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  if (!on && hiddenFor) setHiddenFor(null);
  /** The case we are on our way to: until its page is up, the old one must not flash by. */
  const [goingTo, setGoingTo] = useState<string | null>(null);
  const pending = goingTo && goingTo !== c.conversationId ? goingTo : null;
  if (goingTo && !pending) setGoingTo(null);
  useEffect(() => {
    if (!pending) return;
    // If the page never comes (another link was clicked), don't wait forever.
    const t = setTimeout(() => setGoingTo(null), 8000);
    return () => clearTimeout(t);
  }, [pending]);

  const id = pending ?? c.conversationId;
  const items = session?.items ?? [];
  const at = items.findIndex((i) => i.id === id);
  const runAt = at >= 0 ? at : items.findIndex((i) => i.id === session?.currentId);
  const live = !!session?.active && !session.finishedAt;

  // The run follows the case you're on.
  useEffect(() => {
    if (on && live && !pending && at >= 0 && session?.currentId !== id) updateSession((s) => ({ ...s, currentId: id }));
  }, [on, live, pending, at, id, session?.currentId]);

  if (!on) return called === c.conversationId ? <CaseyCall {...c} onNavigate={onNavigate} /> : null;
  const turnOff = () => setCaseyMode(false);
  const go = (to: string) => {
    updateSession((s) => ({ ...s, currentId: to }));
    if (to !== c.conversationId) setGoingTo(to);
    onNavigate(to);
  };

  if (!session || !session.active) {
    return (
      <Setup
        session={session}
        onClose={turnOff}
        onStart={(s) => {
          saveSession(s);
          if (s.currentId && s.currentId !== id) {
            setGoingTo(s.currentId);
            onNavigate(s.currentId);
          }
        }}
      />
    );
  }
  if (session.finishedAt)
    return (
      <Finish
        session={session}
        onClose={turnOff}
        onAgain={() =>
          saveSession({
            ...session,
            active: false,
            finishedAt: null,
            items: [],
            done: [],
          })
        }
      />
    );

  const item = at >= 0 ? items[at] : null;
  const steps = session.plan?.steps ?? [];
  const stepAt = item ? steps.findIndex((st) => st.ids.includes(item.id)) : -1;
  const step = stepAt >= 0 ? steps[stepAt] : null;
  if (step && !session.splashed.includes(`step:${step.key}`)) {
    return (
      <StepSplash
        steps={steps}
        at={stepAt}
        left={step.ids.filter((x) => !session.done.includes(x)).length}
        done={session.done}
        onGo={() => updateSession((s) => ({ ...s, splashed: [...s.splashed, `step:${step.key}`] }))}
        onClose={turnOff}
      />
    );
  }
  const storeSplash = item && session.settings.order === "stores" && session.settings.storeSplash && !session.splashed.includes(item.storeId ?? "none");
  if (storeSplash) {
    const key = item.storeId ?? "none";
    const prev = at > 0 ? items[at - 1] : null;
    return (
      <StoreSplash
        first={at === 0 || !prev}
        prev={prev?.store ?? null}
        store={item.store ?? "Без магазин"}
        color={item.storeColor}
        count={items.filter((i) => (i.storeId ?? "none") === key && !session.done.includes(i.id)).length}
        onGo={() => updateSession((s) => ({ ...s, splashed: [...s.splashed, key] }))}
      />
    );
  }

  // The splash for the case ahead may already show; the case itself waits for its page.
  if (pending) return <Opening />;

  const run: RunInfo | null =
    at >= 0
      ? {
          index: at,
          total: items.length,
          done: session.done.length,
          step: step
            ? { emoji: step.emoji, title: step.title, n: stepAt + 1, steps: steps.length, index: step.ids.indexOf(id) + 1, total: step.ids.length }
            : null,
          store:
            session.settings.order === "stores" && item
              ? (() => {
                  const same = items.filter((i) => i.storeId === item.storeId);
                  return {
                    name: item.store ?? "",
                    color: item.storeColor,
                    index: same.findIndex((i) => i.id === id) + 1,
                    total: same.length,
                  };
                })()
              : null,
        }
      : null;

  /** Skip ahead without counting this case as done (the arrows, the HUD). */
  const next = () => {
    if (at < 0 && runAt >= 0) {
      // Back to the run: the case you left, or the next one if that one is done.
      const back = items.slice(runAt).find((i) => !session.done.includes(i.id));
      if (back) return go(back.id);
      return updateSession((s) => ({ ...s, finishedAt: Date.now() }));
    }
    const to = items[at + 1];
    if (to) go(to.id);
    else updateSession((s) => ({ ...s, finishedAt: Date.now() }));
  };
  /** This case is dealt with (put off): on to the next one. */
  const doneAndNext = () => {
    const to = caseyAfter(id);
    if (to) onNavigate(to);
  };

  if (hiddenFor === id) return <Hud run={run} onShow={() => setHiddenFor(null)} onNext={next} />;

  return (
    <CaseyModePopup
      key={id}
      {...c}
      run={run}
      prevId={at > 0 ? items[at - 1].id : undefined}
      nextId={at >= 0 ? items[at + 1]?.id : runAt >= 0 ? items[runAt].id : undefined}
      onNavigate={go}
      onClose={turnOff}
      onHide={() => setHiddenFor(id)}
      onChosen={() => at >= 0 && markDone(id)}
      onSent={() => {
        // Sent from Кейси mode: the next case in the run, or back to this one's page outside a run.
        if (at >= 0) doneAndNext();
        else setHiddenFor(id);
      }}
      onSnooze={async (when, label) => {
        const r = await caseySnooze(id, when.toISOString());
        if (!r.ok) return void toast.error(r.error);
        toast(`⏰ Отложено. Ще ти напомня ${label.toLowerCase()}.`, {
          duration: 2500,
        });
        if (at >= 0) doneAndNext();
        else setHiddenFor(id);
      }}
      onCloseCase={async () => {
        try {
          await setStatus([id], "closed");
        } catch {
          return void toast.error("Не успях да затворя кейса.");
        }
        toast("✓ Затворен без отговор", { duration: 2000 });
        if (at >= 0) doneAndNext();
        else setHiddenFor(id);
      }}
      onRelayDraft={(target, instructions) => {
        if (at >= 0) markDone(id);
        queueDraftFor(target, instructions);
        setHiddenFor(target);
        onNavigate(target);
      }}
      onSpam={async () => {
        // The ticket leaves the app once Gorgias has it as spam, so pick where to go first.
        const to = at >= 0 ? caseyAfter(id) : runAt >= 0 ? items[runAt].id : undefined;
        try {
          await markSpam([id]);
        } catch {
          return void toast.error("Не успях да го маркирам като спам.");
        }
        toast("🚫 Маркирано като спам", { duration: 2000 });
        if (to) onNavigate(to);
      }}
    />
  );
}

/** "Повикай Кейси": her dark screen for the one case you are on. No plan, no next case; closing it is back to the case. */
function CaseyCall({ onNavigate, ...c }: CaseProps & { onNavigate: (id: string) => void }) {
  const id = c.conversationId;
  const end = () => callCasey(null);
  return (
    <CaseyModePopup
      key={id}
      {...c}
      run={null}
      onNavigate={(to) => {
        end();
        onNavigate(to);
      }}
      onClose={end}
      onHide={end}
      onChosen={() => {}}
      onSent={end}
      onSnooze={async (when, label) => {
        const r = await caseySnooze(id, when.toISOString());
        if (!r.ok) return void toast.error(r.error);
        toast(`⏰ Отложено. Ще ти напомня ${label.toLowerCase()}.`, { duration: 2500 });
        end();
      }}
      onCloseCase={async () => {
        try {
          await setStatus([id], "closed");
        } catch {
          return void toast.error("Не успях да затворя кейса.");
        }
        toast("✓ Затворен без отговор", { duration: 2000 });
        end();
      }}
      onRelayDraft={(target, instructions) => {
        queueDraftFor(target, instructions);
        end();
        onNavigate(target);
      }}
      onSpam={async () => {
        try {
          await markSpam([id]);
        } catch {
          return void toast.error("Не успях да го маркирам като спам.");
        }
        toast("🚫 Маркирано като спам", { duration: 2000 });
        end();
      }}
    />
  );
}

/** Between two cases: Кейси mode's own dark screen, never the case that is leaving. */
function Opening() {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-[radial-gradient(ellipse_at_top_left,#3b1d6e_0%,#1b1233_45%,#0f0b1f_100%)] text-white" role="dialog" aria-modal aria-label="Кейси мод">
      <Robot mood="thinking" className="w-24" />
      <span className="text-[13px] text-white/60">Отварям кейса…</span>
    </div>
  );
}

/* ───────────── Reminders ───────────── */

const REMIND_MS = 30_000;

/** Кейси taps you on the shoulder when a case you put off is due (on any page of the app). */
export function CaseyReminders() {
  const router = useRouter();
  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const due = await caseyDueReminders();
        if (!alive) return;
        const p = loadPrefs();
        for (const d of due) {
          if (p.soundOn) playSound(p.sound, p.volume);
          const open = () => router.push(`/inbox?view=all&c=${d.id}`);
          if (document.visibilityState !== "visible" && typeof Notification !== "undefined" && Notification.permission === "granted") {
            const n = new Notification(`Кейси: време е за ${d.customer}`, {
              body: d.subject ?? d.preview ?? "",
              tag: `casey-${d.id}`,
              icon: "/notify-icon.svg",
            });
            n.onclick = () => {
              window.focus();
              open();
              n.close();
            };
          }
          toast.custom(
            (t) => (
              <div
                className="flex w-[360px] items-center gap-3 rounded-2xl bg-white p-3 shadow-xl ring-1 ring-violet-200"
                style={{ animation: "casey-pop 0.45s ease-out both" }}
              >
                <Robot mood="talking" wave className="w-12 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-[12px] font-semibold text-violet-700">⏰ Кейси ти напомня</div>
                  <div className="truncate text-[13px] font-semibold">{d.customer}</div>
                  <div className="truncate text-[12px] text-zinc-500">{[d.store, d.subject ?? d.preview].filter(Boolean).join(" · ")}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    open();
                    toast.dismiss(t);
                  }}
                  className="rounded-full bg-zinc-900 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-violet-600"
                >
                  Отвори
                </button>
                <button
                  type="button"
                  onClick={() => toast.dismiss(t)}
                  className="rounded-full p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                  aria-label="Затвори"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ),
            { duration: Infinity },
          );
        }
      } catch {
        /* offline: next time */
      }
    };
    void check();
    const t = setInterval(check, REMIND_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [router]);
  return null;
}
