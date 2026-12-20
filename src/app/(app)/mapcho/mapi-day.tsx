"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  ClipboardList,
  Clock,
  GraduationCap,
  History,
  MapPinX,
  PenLine,
  RefreshCw,
  Sparkles,
  Target,
  ThumbsUp,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import type { MapiLogEntry } from "@/lib/mapcho/service";
import { cn } from "@/lib/utils";
import type { MapchoItem } from "./page";

/* Мапи's day, like Кейси's: what waits on the team, how the day goes, and what happened today. */

const startOfDay = (now: number) => {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const waiting = (it: MapchoItem) =>
  it.status === "issue" || it.status === "failed";

type Task = {
  key: string;
  icon: LucideIcon;
  title: string;
  n: number;
  hint: string;
  cta: string;
  href?: string;
  onClick?: () => void;
  tone: string;
  main?: boolean;
};

export function MapiTodo({
  items,
  now,
  onMode,
  onRescan,
}: {
  items: MapchoItem[];
  now: number;
  onMode: () => void;
  onRescan: () => void;
}) {
  const todo = items.filter(waiting);
  const old = now
    ? todo.filter(
        (it) => it.orderedAt && now - Date.parse(it.orderedAt) > 86_400_000,
      ).length
    : 0;
  const noAddress = todo.filter((it) => !it.original.address1.trim()).length;
  const failed = items.filter((it) => it.status === "failed").length;
  const tasks: Task[] = [
    {
      key: "review",
      icon: MapPinX,
      title: "Адреси за преглед",
      n: todo.length,
      hint: old ? `${old} чакат над 24 ч` : "Мапи е предложил поправки",
      cta: "Мапи мод",
      onClick: onMode,
      tone: "from-rose-400 to-fuchsia-500",
      main: true,
    },
    {
      key: "manual",
      icon: ClipboardList,
      title: "Ръчна обработка",
      n: todo.length,
      hint: "по магазини, без Мапи",
      cta: "Към Поръчки",
      href: "/mapcho/orders",
      tone: "from-teal-500 to-emerald-500",
    },
    {
      key: "empty",
      icon: TriangleAlert,
      title: "Без адрес",
      n: noAddress,
      hint: "поръчки с празен Адрес 1",
      cta: "Прегледай",
      href: "/mapcho/orders",
      tone: "from-amber-500 to-orange-500",
    },
    {
      key: "failed",
      icon: RefreshCw,
      title: "Неуспешни проверки",
      n: failed,
      hint: "Мапи не успя да ги провери",
      cta: "Провери пак",
      onClick: onRescan,
      tone: "from-zinc-500 to-zinc-600",
    },
  ];
  const left = tasks.filter((t) => t.n > 0 && t.key !== "manual").length;
  return (
    <section className="mb-5 space-y-2.5">
      <div className="flex items-baseline gap-2">
        <h2 className="text-[15px] font-semibold tracking-tight">За днес</h2>
        <span className="text-xs text-muted-foreground">
          {left
            ? `${left} ${left === 1 ? "нещо чака" : "неща чакат"} теб`
            : "всичко е свършено 🎉"}
        </span>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {tasks.map((t) => (
          <TaskCard key={t.key} t={t} />
        ))}
      </div>
    </section>
  );
}

function TaskCard({ t }: { t: Task }) {
  const done = t.n === 0;
  const body = (
    <>
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm",
            done ? "from-emerald-400 to-emerald-500" : t.tone,
          )}
        >
          {done ? (
            <Check className="size-4" strokeWidth={3} />
          ) : (
            <t.icon className="size-4" />
          )}
        </span>
        <span
          className={cn(
            "ml-auto text-2xl font-semibold tabular-nums",
            done && "text-muted-foreground/60",
          )}
        >
          {t.n}
        </span>
      </div>
      <div className="mt-2 text-[13px] leading-tight font-medium">
        {t.title}
      </div>
      <div className="mt-0.5 text-[11.5px] text-muted-foreground">
        {done ? "Готово" : t.hint}
      </div>
      {!done && (
        <div className="mt-2.5 inline-flex items-center gap-1 text-[12px] font-semibold text-teal-700 group-hover:gap-1.5">
          {t.cta} <ArrowRight className="size-3.5 transition-all" />
        </div>
      )}
    </>
  );
  const cls = cn(
    "group block rounded-2xl border bg-background p-3.5 text-left shadow-xs transition",
    done ? "opacity-70" : "hover:-translate-y-0.5 hover:shadow-md",
    t.main && !done && "ring-2 ring-rose-200",
  );
  if (done) return <div className={cls}>{body}</div>;
  if (t.onClick)
    return (
      <button type="button" onClick={t.onClick} className={cls}>
        {body}
      </button>
    );
  return (
    <Link href={t.href!} className={cls}>
      {body}
    </Link>
  );
}

/** "Твоят ден": how much of today's work is done, decisions by hour, and the stores with the most to fix. */
export function MapiDayPanel({
  items,
  now,
  onStore,
}: {
  items: MapchoItem[];
  now: number;
  onStore: (name: string) => void;
}) {
  const from = now ? startOfDay(now) : Infinity;
  const today = items.filter(
    (it) => it.decidedAt && Date.parse(it.decidedAt) >= from,
  );
  const todo = items.filter(waiting).length;
  const total = today.length + todo;
  const pct = total ? today.length / total : 1;
  const byHour = Array.from({ length: 24 }, () => 0);
  for (const it of today) byHour[new Date(it.decidedAt!).getHours()]++;
  const hourNow = now ? new Date(now).getHours() : 12;
  const active = byHour.map((n, h) => (n ? h : -1)).filter((h) => h >= 0);
  const hours = Array.from(
    { length: Math.max(20, hourNow, ...active) - Math.min(8, ...active) + 1 },
    (_, i) => Math.min(8, ...active) + i,
  );
  const max = Math.max(1, ...byHour);
  const fixed = today.filter((it) => it.status === "applied").length;
  const learned = items.filter(
    (it) => it.status === "applied" || it.status === "dismissed",
  ).length;
  const R = 52;
  const C = 2 * Math.PI * R;

  const byStore = new Map<
    string,
    { name: string; color: string | null; n: number }
  >();
  for (const it of items.filter(waiting)) {
    const s = byStore.get(it.shopName) ?? {
      name: it.shopName,
      color: it.storeColor,
      n: 0,
    };
    s.n++;
    byStore.set(it.shopName, s);
  }
  const worst = [...byStore.values()].sort((a, b) => b.n - a.n).slice(0, 5);

  const line = !total
    ? "Няма адреси за днес. Почивка! ☕"
    : !todo
      ? "Всичко за днес е прегледано! 🎉"
      : today.length
        ? `Още ${todo} до чисто`
        : "Да започваме? Мапи е готов 🗺️";

  return (
    <section className="mb-5 grid gap-4 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
      <div className="rounded-3xl border bg-background p-5 shadow-xs">
        <div className="mb-3 flex items-center gap-2">
          <Target className="size-4 text-teal-600" />
          <h2 className="text-[15px] font-semibold tracking-tight">
            Твоят ден
          </h2>
          <span
            className="ml-auto inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11.5px] text-violet-700"
            title="Всяко твое решение учи Мапи"
          >
            <GraduationCap className="size-3" /> {learned} урока
          </span>
        </div>
        <div className="flex items-center gap-5">
          <div className="relative size-32 shrink-0">
            <svg viewBox="0 0 120 120" className="size-full -rotate-90">
              <defs>
                <linearGradient id="mapi-ring" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#2dd4bf" />
                  <stop offset="100%" stopColor="#10b981" />
                </linearGradient>
              </defs>
              <circle
                cx="60"
                cy="60"
                r={R}
                fill="none"
                stroke="#f4f4f5"
                strokeWidth="10"
              />
              <circle
                cx="60"
                cy="60"
                r={R}
                fill="none"
                stroke="url(#mapi-ring)"
                strokeWidth="10"
                strokeLinecap="round"
                strokeDasharray={C}
                strokeDashoffset={C * (1 - pct)}
                style={{ transition: "stroke-dashoffset 0.8s ease" }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[28px] leading-none font-semibold tracking-tight tabular-nums">
                {today.length}
                <span className="text-base text-muted-foreground">
                  /{total}
                </span>
              </span>
              <span className="mt-1 text-[11px] text-muted-foreground">
                прегледани
              </span>
            </div>
          </div>
          <div className="min-w-0 flex-1 space-y-3">
            <p className="text-[14px] font-medium text-zinc-800">{line}</p>
            <div className="flex gap-4 text-xs text-muted-foreground">
              <span>
                <b className="text-emerald-700 tabular-nums">{fixed}</b>{" "}
                поправени
              </span>
              <span>
                <b className="text-sky-700 tabular-nums">
                  {today.length - fixed}
                </b>{" "}
                наред
              </span>
              <span>
                <b className="text-rose-700 tabular-nums">{todo}</b> чакат
              </span>
            </div>
            <div>
              <div className="flex h-14 items-end gap-[3px]">
                {hours.map((h) => (
                  <div
                    key={h}
                    className="group relative flex-1"
                    title={`${h}:00 · ${byHour[h]}`}
                  >
                    <div
                      className={cn(
                        "w-full rounded-t-[4px]",
                        h === hourNow
                          ? "bg-teal-500"
                          : byHour[h]
                            ? "bg-teal-300"
                            : "bg-zinc-100",
                      )}
                      style={{
                        height: `${Math.max(6, (byHour[h] / max) * 56)}px`,
                      }}
                    />
                  </div>
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
                <span>{hours[0]}:00</span>
                <span>{hours.at(-1)}:00</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-3xl border bg-background p-5 shadow-xs">
        <div className="mb-3 flex items-center gap-2">
          <Sparkles className="size-4 text-rose-500" />
          <h2 className="text-[15px] font-semibold tracking-tight">
            Къде има най-много работа
          </h2>
        </div>
        {worst.length ? (
          <div className="space-y-1.5">
            {worst.map((s) => (
              <button
                key={s.name}
                type="button"
                onClick={() => onStore(s.name)}
                className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-[13px] transition hover:bg-muted/60"
              >
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ background: s.color ?? "#a1a1aa" }}
                />
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                <span className="h-1.5 w-24 overflow-hidden rounded-full bg-zinc-100">
                  <span
                    className="block h-full rounded-full bg-rose-400"
                    style={{ width: `${(s.n / worst[0].n) * 100}%` }}
                  />
                </span>
                <span className="w-6 text-right font-semibold text-rose-700 tabular-nums">
                  {s.n}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Никой магазин няма адреси за преглед 🎉
          </p>
        )}
      </div>
    </section>
  );
}

const KIND: Record<
  MapiLogEntry["kind"],
  { icon: LucideIcon; tone: string; who: "Мапи" | "Ти" }
> = {
  checked_ok: { icon: Sparkles, tone: "bg-teal-50 text-teal-700", who: "Мапи" },
  checked_issue: {
    icon: MapPinX,
    tone: "bg-rose-50 text-rose-700",
    who: "Мапи",
  },
  applied: { icon: Check, tone: "bg-emerald-50 text-emerald-700", who: "Ти" },
  applied_manual: {
    icon: PenLine,
    tone: "bg-emerald-50 text-emerald-700",
    who: "Ти",
  },
  dismissed: { icon: ThumbsUp, tone: "bg-sky-50 text-sky-700", who: "Ти" },
  dismissed_manual: {
    icon: ThumbsUp,
    tone: "bg-sky-50 text-sky-700",
    who: "Ти",
  },
  gone: { icon: Clock, tone: "bg-zinc-100 text-zinc-500", who: "Мапи" },
};

/** Дневник: today's checks and decisions, who did what and when. */
export function MapiLog({ log }: { log: MapiLogEntry[] }) {
  const [all, setAll] = useState(false);
  const [who, setWho] = useState<"all" | "Мапи" | "Ти">("all");
  const shown = log.filter((e) => who === "all" || KIND[e.kind].who === who);
  return (
    <section className="mt-8 rounded-3xl border bg-background p-5 shadow-xs">
      <div className="mb-3 flex items-center gap-2">
        <History className="size-4 text-zinc-500" />
        <h2 className="text-[15px] font-semibold tracking-tight">
          Дневник за днес
        </h2>
        <span className="text-xs text-muted-foreground">
          {log.length} записа
        </span>
        <div className="ml-auto flex gap-1">
          {(["all", "Мапи", "Ти"] as const).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWho(w)}
              className={cn(
                "rounded-full px-2.5 py-0.5 text-xs",
                who === w
                  ? "bg-zinc-900 text-white"
                  : "text-zinc-500 hover:bg-zinc-100",
              )}
            >
              {w === "all" ? "Всички" : w}
            </button>
          ))}
        </div>
      </div>
      {shown.length ? (
        <ol className="space-y-0.5">
          {(all ? shown : shown.slice(0, 8)).map((e, k) => {
            const m = KIND[e.kind];
            return (
              <li
                key={k}
                className="flex items-center gap-3 rounded-lg px-1 py-1.5 text-[13px]"
              >
                <span className="w-11 shrink-0 text-xs text-muted-foreground tabular-nums">
                  {new Date(e.at).toLocaleTimeString("bg-BG", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full",
                    m.tone,
                  )}
                >
                  <m.icon className="size-3.5" />
                </span>
                <span className="min-w-0 flex-1 truncate">
                  <b className="font-medium">{e.orderName}</b>{" "}
                  <span className="text-muted-foreground">
                    · {e.customerName} · {e.shopName}
                  </span>
                  <span className="block truncate text-xs text-zinc-500">
                    <span className="font-medium text-zinc-700">{m.who}:</span>{" "}
                    {e.text}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="py-4 text-center text-sm text-muted-foreground">
          Днес още нищо не е станало.
        </p>
      )}
      {shown.length > 8 && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="mt-2 text-xs font-medium text-teal-700 hover:underline"
        >
          {all ? "Скрий" : `Виж всички (${shown.length})`}
        </button>
      )}
    </section>
  );
}
