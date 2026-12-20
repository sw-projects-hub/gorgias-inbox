"use client";

import { DeliveryCard } from "./delivery-card";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Bot, Flame, MessagesSquare, RefreshCw, Sparkles, Volume2 } from "lucide-react";
import { analyzeCases, briefing } from "@/app/(app)/assistant/actions";
import { Robot } from "./robot";
import { setCaseyMode } from "@/lib/assistant/casey-mode-pref";
import { getSession } from "@/lib/assistant/casey-session";
import { ChannelIcon } from "@/components/channel-icon";
import { INTENT_META, INTENTS, MOOD_META, type Intent } from "@/lib/assistant/labels";
import { avatarColor, initials, waitDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { QueueCase, AssistantStats } from "@/lib/ai/assistant";
import { DayPanel } from "./day-panel";
import { TodoStrip } from "./todo-strip";
import type { TodoCounts } from "@/lib/assistant/todo";

type Case = QueueCase & { score: number };
/** A case on the page, with the customer's other waiting cases folded into it. */
type Shown = Case & { more: number };
type Filter = Intent | "all" | "angry" | "repeat";
type Sort = "urgent" | "oldest" | "newest";
const PAGE = 10;
const isAngry = (c: Case) => c.insight?.mood === "angry" || c.insight?.mood === "furious";

const firstName = (n: string) => n.replace(/^@/, "").split(/\s+/)[0] ?? n;

function caseLine(c: Case) {
  const i = c.insight;
  const who = `${firstName(c.customer)}${c.store ? ` от ${c.store}` : ""} чака отговор от ${waitDuration(c.waitingSince)}.`;
  if (!i) return `${who} Още не съм го прегледал подробно, но последно писа: „${c.preview.slice(0, 140)}“`;
  const step = i.nextStep.replace(/\.$/, "");
  return `${who} ${i.summary} Аз бих започнал така: ${step.charAt(0).toLowerCase()}${step.slice(1)}.`;
}

export function AssistantDashboard({
  cases,
  stats,
  todo,
  aiEnabled,
  agentName,
  profileName,
  deliveries,
}: {
  cases: Case[];
  stats: AssistantStats;
  todo: TodoCounts;
  aiEnabled: boolean;
  agentName: string | null;
  profileName: string | null;
  deliveries: React.ComponentProps<typeof DeliveryCard>;
}) {
  const router = useRouter();
  const pending = cases.filter((c) => !c.insight).length;
  const hello = `Здрасти${agentName ? `, ${agentName}` : ""}! 👋`;

  const [speech, setSpeech] = useState(() =>
    !aiEnabled
      ? `${hello} Аз съм Кейси, твоят AI асистент. За да започна да ти помагам, свържи Claude в Настройки → Интеграции.`
      : pending
        ? `${hello} Дай ми секунда, преглеждам ${pending} ${pending === 1 ? "нов разговор" : "нови разговора"}…`
        : `${hello} Секунда, гледам какво става…`,
  );
  const [speechKey, setSpeechKey] = useState(0);
  const [typing, setTyping] = useState(true);
  const [thinking, setThinking] = useState(aiEnabled);
  const [analyzing, setAnalyzing] = useState(aiEnabled && pending > 0);
  const [wave, setWave] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("urgent");
  const [limit, setLimit] = useState(PAGE);
  // A new filter or order starts from the first page again.
  const [view, setView] = useState(`${filter}-${sort}`);
  if (view !== `${filter}-${sort}`) {
    setView(`${filter}-${sort}`);
    setLimit(PAGE);
  }
  const heroRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  const say = useCallback((text: string) => {
    setSpeech(text);
    setSpeechKey((k) => k + 1);
    setTyping(true);
  }, []);
  const doneTyping = useCallback(() => setTyping(false), []);

  const boot = useCallback(
    async (force: boolean) => {
      if (!aiEnabled) return;
      if (force) {
        setThinking(true);
        say("Секунда, проверявам пак…");
      }
      const todo = force || pending > 0;
      if (todo) {
        setAnalyzing(true);
        const r = await analyzeCases();
        setAnalyzing(false);
        if (!r.ok) {
          setThinking(false);
          return say(`Ох, не успях да прегледам разговорите: ${r.error}`);
        }
        if (r.analyzed) router.refresh();
      }
      const b = await briefing();
      setThinking(false);
      say(b.ok ? b.text : `Ох, нещо се обърка: ${b.error}`);
    },
    [aiEnabled, pending, router, say],
  );

  useEffect(() => {
    const t = setTimeout(() => setWave(false), 3300);
    if (!started.current) {
      started.current = true;
      void Promise.resolve().then(() => boot(false));
    }
    return () => clearTimeout(t);
  }, [boot]);

  const tell = (c: Case) => {
    say(caseLine(c));
    heroRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // One card per customer: someone who opened two cases shows once, as the more urgent one.
  const perCustomer = new Map<string, Shown>();
  for (const c of cases) {
    const seen = perCustomer.get(c.customerId);
    if (seen) seen.more++;
    else perCustomer.set(c.customerId, { ...c, more: 0 });
  }
  const shown = [...perCustomer.values()];
  const top = shown.slice(0, 3);
  const others = shown.slice(3);
  const counts = new Map<Intent, number>();
  for (const c of shown) if (c.insight) counts.set(c.insight.intent, (counts.get(c.insight.intent) ?? 0) + 1);
  const angry = shown.filter(isAngry).length;
  const repeat = shown.filter((c) => (c.insight?.unanswered ?? 0) >= 2).length;

  // Opens the inbox with Кейси mode on: an active run carries on, otherwise Кейси shows the start screen.
  const startCaseyMode = () => {
    const run = getSession();
    // Carry on only with a case that still exists here (not one from Тест мод or a since-deleted chat).
    const resume = run?.active && !run.finishedAt && cases.some((c) => c.id === run.currentId) ? run.currentId : null;
    setCaseyMode(true);
    router.push(`/inbox?c=${resume ?? cases[0].id}`);
  };

  // A Кейси note shows its cases in the list below.
  const listRef = useRef<HTMLElement>(null);
  const showFilter = (f: Filter) => {
    setFilter(f);
    requestAnimationFrame(() => listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  // A filter looks at every customer (the top three too), so its count matches Кейси's note.
  const rest = (filter === "all" ? others : shown)
    .filter(
      (c) =>
        filter === "all" ||
        (filter === "angry" ? isAngry(c) : filter === "repeat" ? (c.insight?.unanswered ?? 0) >= 2 : c.insight?.intent === filter),
    )
    .sort((a, b) =>
      sort === "oldest"
        ? a.waitingSince.localeCompare(b.waitingSince)
        : sort === "newest"
          ? b.lastMessageAt.localeCompare(a.lastMessageAt)
          : b.score - a.score,
    );

  return (
    <div className="flex-1 overflow-y-auto bg-[radial-gradient(ellipse_at_top,_#eef2ff_0%,_#fafafa_45%)]">
      <div className="mx-auto max-w-7xl space-y-8 px-6 py-7">
        {/* Hero */}
        <div
          ref={heroRef}
          className="relative flex scroll-mt-6 flex-col justify-center overflow-hidden rounded-3xl bg-gradient-to-br from-zinc-950 via-indigo-950 to-violet-950 p-6 shadow-xl shadow-indigo-900/20 md:min-h-[340px] md:p-8"
        >
          <div className="pointer-events-none absolute -top-24 -left-16 size-72 rounded-full bg-indigo-500/30 blur-3xl" />
          <div className="pointer-events-none absolute -right-10 -bottom-28 size-80 rounded-full bg-fuchsia-500/20 blur-3xl" />
          <div className="pointer-events-none absolute top-10 right-1/3 size-40 rounded-full bg-cyan-400/10 blur-2xl" />

          <div className="relative grid items-center gap-6 md:grid-cols-[200px_1fr]">
            <Robot mood={typing ? "talking" : thinking ? "thinking" : "idle"} wave={wave} className="mx-auto w-40 md:w-48" />

            <div className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-white">Кейси</span>
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-indigo-200 ring-1 ring-white/10">AI асистент</span>
                {profileName && (
                  <span className="rounded-full bg-indigo-400/20 px-2 py-0.5 text-[11px] text-indigo-100 ring-1 ring-indigo-300/20">{profileName}</span>
                )}
                {aiEnabled && (
                  <button
                    type="button"
                    onClick={() => void boot(true)}
                    disabled={thinking}
                    className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[12px] text-white ring-1 ring-white/15 transition hover:bg-white/20 disabled:opacity-50"
                  >
                    <RefreshCw className={cn("size-3.5", thinking && "animate-spin")} /> Обнови
                  </button>
                )}
              </div>

              <Speech key={speechKey} text={speech} onDone={doneTyping} />

              {aiEnabled && cases.length > 0 && (
                <button
                  type="button"
                  onClick={startCaseyMode}
                  className="group relative inline-flex items-center gap-2.5 overflow-hidden rounded-2xl bg-gradient-to-r from-violet-500 via-fuchsia-500 to-pink-500 px-5 py-3 text-[14px] font-semibold text-white shadow-lg shadow-fuchsia-500/30 ring-1 ring-white/20 transition hover:scale-[1.02] hover:shadow-fuchsia-500/50 active:scale-[0.99]"
                >
                  <span className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/30 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
                  <Bot className="size-5 transition-transform group-hover:-rotate-12" />
                  Стартирай Кейси мод
                  <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
                </button>
              )}

              <div className="flex flex-wrap gap-2">
                {!aiEnabled && (
                  <Link
                    href="/settings/integrations"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-[12.5px] font-medium text-indigo-950 hover:bg-indigo-50"
                  >
                    Свържи Claude <ArrowRight className="size-3.5" />
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>

        <TodoStrip
          waiting={stats.waiting}
          overDay={stats.overDay}
          notices={deliveries.notices.length}
          returns={todo.returns}
          old={todo.old}
          noise={todo.noise}
          onReply={aiEnabled && cases.length > 0 ? startCaseyMode : undefined}
        />

        <DayPanel replied={stats.repliedToday} byHour={stats.byHour} cases={shown} onFilter={showFilter} />

        <DeliveryCard {...deliveries} />

        {cases.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-3xl border bg-background py-16 text-center shadow-xs">
            <div className="text-4xl">🎉</div>
            <div className="text-base font-semibold">Няма клиенти, които чакат</div>
            <p className="text-sm text-muted-foreground">Всички от последните две седмици имат отговор. Браво!</p>
          </div>
        ) : (
          <>
            {/* Start here */}
            <section className="space-y-3">
              <SectionTitle title="Започни оттук" hint="Най-спешните според Кейси" />
              <div className="grid gap-4 lg:grid-cols-3">
                {top.map((c, i) => (
                  <CaseCard key={c.id} c={c} more={c.more} rank={i + 1} analyzing={analyzing} onTell={() => tell(c)} delay={i * 70} big />
                ))}
              </div>
            </section>

            {/* Everything else */}
            {cases.length > 3 && (
              <section ref={listRef} className="scroll-mt-6 space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <SectionTitle title="Още кейсове" hint={`${others.length} клиента от последните две седмици`} />
                  <div className="ml-auto inline-flex rounded-full bg-zinc-100 p-0.5 text-[12px]">
                    {(
                      [
                        ["urgent", "Най-спешни"],
                        ["oldest", "Чакат най-дълго"],
                        ["newest", "Най-нови"],
                      ] as const
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setSort(k)}
                        className={cn("rounded-full px-3 py-1 transition", sort === k ? "bg-white font-medium text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-800")}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Chip active={filter === "all"} onClick={() => setFilter("all")}>
                    Всички
                  </Chip>
                  {angry > 0 && (
                    <Chip active={filter === "angry"} onClick={() => setFilter("angry")} hot>
                      <Flame className="-mt-0.5 inline size-3.5" /> Ядосани <span className="opacity-60">{angry}</span>
                    </Chip>
                  )}
                  {repeat > 0 && (
                    <Chip active={filter === "repeat"} onClick={() => setFilter("repeat")}>
                      <MessagesSquare className="-mt-0.5 inline size-3.5" /> Писали повече от веднъж <span className="opacity-60">{repeat}</span>
                    </Chip>
                  )}
                  {INTENTS.filter((k) => counts.get(k)).map((k) => (
                    <Chip key={k} active={filter === k} onClick={() => setFilter(k)}>
                      {INTENT_META[k].emoji} {INTENT_META[k].label} <span className="opacity-60">{counts.get(k)}</span>
                    </Chip>
                  ))}
                </div>
                {rest.length > 0 && (
                  <div key={`${filter}-${sort}`} className="overflow-hidden rounded-2xl border bg-background shadow-xs">
                    {rest.slice(0, limit).map((c, i) => (
                      <CaseRow key={c.id} c={c} analyzing={analyzing} onTell={() => tell(c)} delay={Math.min(i, 10) * 35} />
                    ))}
                  </div>
                )}
                {rest.length > limit && (
                  <button
                    type="button"
                    onClick={() => setLimit((n) => n + PAGE)}
                    className="mx-auto flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-[12.5px] font-medium text-zinc-700 shadow-xs ring-1 ring-zinc-200 transition hover:bg-zinc-50"
                  >
                    Покажи още {Math.min(PAGE, rest.length - limit)} <span className="text-zinc-400">· остават {rest.length - limit}</span>
                  </button>
                )}
                {!rest.length && <p className="py-6 text-center text-sm text-muted-foreground">Няма кейсове от този вид.</p>}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Types the text out like speech; a click shows it all at once. */
function Speech({ text, onDone }: { text: string; onDone: () => void }) {
  const [n, setN] = useState(0);
  const all = useRef(false);
  useEffect(() => {
    let i = 0;
    const t = setInterval(() => {
      i = all.current ? text.length : i + 2;
      setN(i);
      if (i >= text.length) {
        clearInterval(t);
        onDone();
      }
    }, 24);
    return () => clearInterval(t);
  }, [text, onDone]);
  const done = n >= text.length;
  return (
    <div
      onClick={() => (all.current = true)}
      className="relative cursor-default rounded-2xl bg-white/[0.08] p-5 text-[16.5px] leading-relaxed text-white ring-1 ring-white/15 backdrop-blur-md md:text-[17.5px]"
    >
      {/* The full text keeps the bubble's height steady while it types. */}
      <span className="invisible block" aria-hidden>
        {text}
      </span>
      <span className="absolute inset-5 block" aria-live="polite">
        {text.slice(0, n)}
        {!done && <span className="ml-0.5 inline-block h-[1.1em] w-[2px] translate-y-[3px] bg-cyan-300" style={{ animation: "caret-blink 0.9s step-end infinite" }} />}
      </span>
    </div>
  );
}

function SectionTitle({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
      <span className="text-xs text-muted-foreground">{hint}</span>
    </div>
  );
}

function Chip({ active, onClick, hot, children }: { active: boolean; onClick: () => void; hot?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full px-3 py-1 text-[12.5px] ring-1 transition",
        active
          ? hot
            ? "bg-red-600 text-white ring-red-600"
            : "bg-indigo-600 text-white ring-indigo-600"
          : hot
            ? "bg-red-50 text-red-700 ring-red-200 hover:bg-red-100"
            : "bg-background text-zinc-700 ring-zinc-200 hover:bg-zinc-50",
      )}
    >
      {children}
    </button>
  );
}

function CaseCard({
  c,
  more = 0,
  rank,
  big,
  analyzing,
  onTell,
  delay,
}: {
  c: Case;
  more?: number;
  rank?: number;
  big?: boolean;
  analyzing: boolean;
  onTell: () => void;
  delay: number;
}) {
  const i = c.insight;
  const hours = c.hours;
  const waitCls = hours >= 24 ? "bg-red-50 text-red-700" : hours >= 6 ? "bg-amber-50 text-amber-800" : "bg-zinc-100 text-zinc-600";
  return (
    <div
      className={cn(
        "group relative flex flex-col gap-3 rounded-2xl border bg-background p-4 shadow-xs transition hover:-translate-y-0.5 hover:shadow-md",
        big && "p-5 ring-1 ring-indigo-100",
      )}
      style={{ animation: `card-in 0.45s cubic-bezier(.2,.8,.2,1) ${delay}ms both` }}
    >
      {rank && (
        <span className="absolute -top-2.5 -left-2.5 flex size-7 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-[12px] font-bold text-white shadow-md shadow-indigo-500/30">
          {rank}
        </span>
      )}
      <div className="flex items-center gap-2.5">
        <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold", avatarColor(c.customer))}>
          {initials(c.customer) || "?"}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[13.5px] font-semibold">{c.customer}</span>
            {more > 0 && (
              <span className="shrink-0 rounded-full bg-zinc-100 px-1.5 py-px text-[10.5px] font-medium text-zinc-600" title="Клиентът има и други отворени кейсове">
                +{more} {more === 1 ? "кейс" : "кейса"}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
            <ChannelIcon type={c.channelType} className="size-3" />
            {c.store && (
              <>
                <span className="size-1.5 rounded-full" style={{ background: c.storeColor ?? "#a1a1aa" }} />
                <span className="truncate">{c.store}</span>
              </>
            )}
          </div>
        </div>
        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", waitCls)}>чака {waitDuration(c.waitingSince)}</span>
      </div>

      {i ? (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium ring-1", INTENT_META[i.intent].tint)}>
              {INTENT_META[i.intent].emoji} {INTENT_META[i.intent].label}
            </span>
            {i.mood !== "neutral" && (
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", MOOD_META[i.mood].cls)}>
                {MOOD_META[i.mood].emoji} {MOOD_META[i.mood].label}
              </span>
            )}
            <span className="ml-auto flex items-center gap-0.5" title={`Спешност ${i.urgency} от 5`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <span key={n} className={cn("h-1.5 w-3 rounded-full", n <= i.urgency ? (i.urgency >= 4 ? "bg-red-500" : "bg-indigo-500") : "bg-zinc-200")} />
              ))}
            </span>
          </div>
          <p className={cn("text-[13px] leading-snug text-zinc-800", big && "text-[14px]")}>{i.summary}</p>
          <div className="flex items-start gap-1.5 rounded-xl bg-violet-50 px-3 py-2 text-[12.5px] text-violet-800">
            <Sparkles className="mt-0.5 size-3.5 shrink-0" />
            <span>{i.nextStep}</span>
          </div>
        </>
      ) : analyzing ? (
        <div className="space-y-2">
          {[70, 95, 55].map((w) => (
            <div
              key={w}
              className="h-3 rounded-full bg-[linear-gradient(90deg,#f4f4f5_25%,#e0e7ff_50%,#f4f4f5_75%)] bg-[length:200%_100%]"
              style={{ width: `${w}%`, animation: "shimmer 1.4s linear infinite" }}
            />
          ))}
        </div>
      ) : (
        <p className="line-clamp-3 text-[13px] text-muted-foreground">{c.preview}</p>
      )}

      <div className="mt-auto flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={onTell}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] text-muted-foreground transition hover:bg-indigo-50 hover:text-indigo-700"
        >
          <Volume2 className="size-3.5" /> Кажи ми
        </button>
        <Link
          href={`/inbox?c=${c.id}`}
          className="ml-auto inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-3 py-1.5 text-[12px] font-medium text-white transition group-hover:bg-indigo-600"
        >
          Отвори <ArrowRight className="size-3.5" />
        </Link>
      </div>
    </div>
  );
}

/** One waiting customer as a slim row: who, what they want, what to do; the actions show on hover. */
function CaseRow({ c, analyzing, onTell, delay }: { c: Shown; analyzing: boolean; onTell: () => void; delay: number }) {
  const router = useRouter();
  const i = c.insight;
  return (
    <div
      role="link"
      tabIndex={0}
      onClick={() => router.push(`/inbox?c=${c.id}`)}
      onKeyDown={(e) => e.key === "Enter" && router.push(`/inbox?c=${c.id}`)}
      className="group relative flex cursor-pointer items-center gap-3.5 border-b px-4 py-3 transition last:border-b-0 hover:bg-indigo-50/40"
      style={{ animation: `card-in 0.35s cubic-bezier(.2,.8,.2,1) ${delay}ms both` }}
    >
      <span className="absolute inset-y-0 left-0 w-0.5 origin-center scale-y-0 bg-indigo-500 transition group-hover:scale-y-100" />
      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold", avatarColor(c.customer))}>
        {initials(c.customer) || "?"}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2 text-[13px]">
          <span className="truncate font-semibold text-zinc-900">{c.customer}</span>
          {c.more > 0 && <span className="shrink-0 rounded-full bg-zinc-100 px-1.5 text-[10.5px] text-zinc-600">+{c.more}</span>}
          <span className="flex shrink-0 items-center gap-1 text-[11.5px] text-muted-foreground">
            <ChannelIcon type={c.channelType} className="size-3" />
            {c.store && <span className="size-1.5 rounded-full" style={{ background: c.storeColor ?? "#a1a1aa" }} />}
            <span className="hidden max-w-36 truncate sm:inline">{c.store}</span>
          </span>
          {i && (
            <span className="hidden shrink-0 text-[11.5px] text-zinc-500 md:inline">
              · {INTENT_META[i.intent].emoji} {INTENT_META[i.intent].label}
            </span>
          )}
        </div>
        {i ? (
          <div className="mt-0.5 flex min-w-0 items-center gap-2 text-[12.5px]">
            <span className="truncate text-zinc-600">{i.summary}</span>
          </div>
        ) : analyzing ? (
          <div
            className="mt-1.5 h-3 w-2/3 rounded-full bg-[linear-gradient(90deg,#f4f4f5_25%,#e0e7ff_50%,#f4f4f5_75%)] bg-[length:200%_100%]"
            style={{ animation: "shimmer 1.4s linear infinite" }}
          />
        ) : (
          <div className="mt-0.5 truncate text-[12.5px] text-muted-foreground">{c.preview}</div>
        )}
        {i && (
          <div className="mt-0.5 flex min-w-0 items-center gap-1 text-[12px] text-violet-700">
            <Sparkles className="size-3 shrink-0" />
            <span className="truncate">{i.nextStep}</span>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-3">
        {i && i.mood !== "neutral" && (
          <span className="text-[16px]" title={MOOD_META[i.mood].label}>
            {MOOD_META[i.mood].emoji}
          </span>
        )}
        <span className="w-14 text-right text-[12px] text-zinc-500 tabular-nums" title="Чака отговор от">
          {waitDuration(c.waitingSince)}
        </span>
        <div className="flex items-center gap-1 opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTell();
            }}
            className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-white hover:text-indigo-700"
            title="Кейси да ми разкаже"
            aria-label="Кажи ми"
          >
            <Volume2 className="size-4" />
          </button>
          <span className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-[12px] font-medium text-white">
            Отвори <ArrowRight className="size-3.5" />
          </span>
        </div>
      </div>
    </div>
  );
}
