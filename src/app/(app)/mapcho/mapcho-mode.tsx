"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Check, Loader2, PartyPopper, Play, TriangleAlert, X } from "lucide-react";
import { MapchoRobot, MapchoSpeech, type MapchoEmotion } from "@/components/mapcho/mapcho-robot";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { markFine } from "./actions";
import { CheckList, FieldsTable, flag, IssueCard, Kbd, MapPreview, OrderHead, OrderStrip, plural, shownIssues } from "./mapcho-parts";
import type { MapchoItem } from "./page";

type Result = "applied" | "fine" | "confirmed" | "skipped";
const first = (n: string) => n.split(/\s+/)[0] || n;
const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1).replace(/\.$/, "");

/** What Мапи says about one order. */
function talkAbout(it: MapchoItem) {
  const who = `${first(it.customerName)}, ${it.orderName}`;
  if (it.status === "failed") return `${who}: не успях да проверя този адрес. Погледни го ти, или го прескочи и ще опитам пак.`;
  if (it.status === "ok") {
    const street = it.checks.find((c) => c.note.includes("OpenStreetMap"));
    return `${who}: проверих адреса поле по поле и всичко е наред ✅${street?.ok ? " Улицата съществува в града." : ""} Отчетът е в картата. Потвърждаваш ли?`;
  }
  const shown = shownIssues(it);
  const problems = shown.filter((i) => i.level !== "format");
  const main = problems[0] ?? shown[0];
  const more = shown.length - 1;
  if (!main) return `${who}: адресът е наред ✅ Има само дребни поправки (име/телефон), които ще се приложат с „Приложи“.`;
  const fix = it.suggested
    ? it.suggested.address1 !== it.original.address1
      ? ` Предлагам Адрес 1 да стане „${it.suggested.address1}“.`
      : " Предложил съм поправка отдолу."
    : " Нямам сигурна поправка: може да трябва да питаме клиента.";
  return `${who}: ${main ? lower(main.problem) : "нещо не ми харесва"}.${more > 0 ? ` И още ${plural(more, "нещо", "неща")}.` : ""}${fix}`;
}

export function MapchoMode({
  items,
  verified,
  test,
  onClose,
  mapStyle = "mapcho",
}: {
  items: MapchoItem[];
  verified: MapchoItem[];
  test: boolean;
  onClose: () => void;
  mapStyle?: "mapcho" | "google";
}) {
  const [scope, setScope] = useState<"all" | "todo">(items.length ? "all" : "all");
  const [queue, setQueue] = useState<MapchoItem[] | null>(null);
  const [at, setAt] = useState(0);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [reaction, setReaction] = useState<{ text: string; emotion: MapchoEmotion } | null>(null);
  const [talking, setTalking] = useState(true);
  const [problem, setProblem] = useState<string | null>(null); // an "ok" order the agent wants to fix
  const [now, setNow] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setNow(Date.now()), 0);
    return () => clearTimeout(t);
  }, []);

  const begin = useCallback(() => {
    setQueue(scope === "todo" ? items : [...items, ...verified]);
    setAt(0);
    setTalking(true);
  }, [scope, items, verified]);

  // The queue keeps its order, but each card shows the latest check (a recheck may land while it's open).
  const latest = new Map([...items, ...verified].map((x) => [x.id, x]));
  const queued = queue?.[at] ?? null;
  const current = queued ? (latest.get(queued.id) ?? queued) : null;
  const finished = !!queue && at >= queue.length;
  const next = useCallback(() => {
    setReaction(null);
    setProblem(null);
    setTalking(true);
    setAt((a) => a + 1);
  }, []);
  const back = useCallback(() => {
    setReaction(null);
    setProblem(null);
    setAt((a) => Math.max(0, a - 1));
  }, []);
  const record = useCallback(
    (it: MapchoItem, r: Result, text: string) => {
      setResults((x) => ({ ...x, [it.id]: r }));
      setReaction({ text, emotion: "happy" });
      setTalking(true);
      setTimeout(next, 1100);
    },
    [next],
  );
  const skip = useCallback(() => {
    if (!current) return;
    setResults((x) => (x[current.id] ? x : { ...x, [current.id]: "skipped" }));
    next();
  }, [current, next]);

  // Keys: Esc leaves; ←/→ move; Enter starts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (el?.closest?.("input, textarea")) return;
      if (!queue && e.key === "Enter") {
        e.preventDefault();
        begin();
      } else if (queue && !finished && e.key === "ArrowRight") {
        e.preventDefault();
        skip();
      } else if (queue && e.key === "ArrowLeft") {
        e.preventDefault();
        back();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [queue, finished, begin, skip, back, onClose]);

  const done = Object.values(results);
  const count = (r: Result) => done.filter((x) => x === r).length;

  const speech = !queue
    ? `Да минем заедно през поръчките! 📍 Имам ${plural(items.length, "адрес", "адреса")} за преглед${verified.length ? ` и ${plural(verified.length, "проверен адрес", "проверени адреса")}, които само да потвърдиш` : ""}. Аз казвам какво съм видял, ти решаваш.`
    : finished
      ? `Готови сме! 🎉 ${[count("applied") && `Поправихме ${plural(count("applied"), "адрес", "адреса")}`, count("confirmed") + count("fine") && `потвърдихме ${plural(count("confirmed") + count("fine"), "адрес", "адреса")}`, count("skipped") && `прескочихме ${count("skipped")}`].filter(Boolean).join(", ")}. Всеки адрес мина проверка.`
      : (reaction?.text ?? (current ? talkAbout(current) : ""));
  const emotion: MapchoEmotion = finished ? "happy" : (reaction?.emotion ?? (current && current.status !== "ok" ? "worried" : "happy"));

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-gradient-to-br from-zinc-950 via-teal-950 to-emerald-950" style={{ animation: "casey-fade 0.25s ease-out" }}>
      <div className="pointer-events-none absolute -top-32 -left-24 size-[28rem] rounded-full bg-teal-400/20 blur-3xl" />
      <div className="pointer-events-none absolute -right-24 -bottom-40 size-[30rem] rounded-full bg-rose-400/10 blur-3xl" />
      {/* progress, as a thin line along the top */}
      {queue && queue.length > 0 && (
        <div className="absolute inset-x-0 top-0 h-[3px] bg-white/5">
          <div className="h-full bg-gradient-to-r from-teal-300 to-emerald-400 transition-[width] duration-500" style={{ width: `${(Math.min(at, queue.length) / queue.length) * 100}%` }} />
        </div>
      )}

      <div className="relative mx-auto flex min-h-0 w-full max-w-[1500px] flex-1 flex-col gap-4 px-8 pt-4 pb-6">
        {/* Top: the round's orders, and the way out */}
        <div className="flex shrink-0 items-center gap-3">
          <span className="flex shrink-0 items-center gap-2 text-sm font-semibold text-white">
            Мапи мод
            {test && <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[11px] font-medium text-amber-200">тест</span>}
          </span>
          {queue && !finished && (
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5">
              {queue.map((q, idx) => {
                const r = results[q.id];
                const tone = r === "applied" ? "bg-emerald-400" : r === "confirmed" || r === "fine" ? "bg-teal-300" : r === "skipped" ? "bg-white/30" : q.status === "ok" ? "bg-sky-300" : "bg-rose-400";
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setReaction(null);
                      setProblem(null);
                      setAt(idx);
                    }}
                    title={`${q.orderName} · ${q.customerName}`}
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] transition",
                      idx === at ? "bg-white text-zinc-900 shadow" : "bg-white/[0.07] text-white/70 ring-1 ring-white/10 hover:bg-white/15",
                    )}
                  >
                    <span className={cn("size-1.5 rounded-full", tone)} />
                    {q.orderName}
                    {r && r !== "skipped" && <Check className="size-3 text-emerald-500" />}
                  </button>
                );
              })}
            </div>
          )}
          <button type="button" onClick={onClose} className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] text-white/70 hover:bg-white/10 hover:text-white">
            <X className="size-4" /> Изход <Kbd dark>Esc</Kbd>
          </button>
        </div>

        {/* Мапи speaking, across the top (the start screen has its own, bigger Мапи) */}
        <div className={cn("flex shrink-0 items-center gap-5", !queue && "hidden")}>
          <MapchoRobot mood={talking ? "talking" : "idle"} emotion={emotion} wave={!queue || finished} className="w-24 shrink-0" />
          <div className="relative min-w-0 flex-1">
            <span className="absolute top-1/2 -left-1.5 size-3 -translate-y-1/2 rotate-45 bg-white/[0.09] [clip-path:polygon(0_0,0_100%,100%_100%)]" />
            <MapchoSpeech key={speech} text={speech} onDone={() => setTalking(false)} className="text-[15.5px]" />
          </div>
        </div>

        {!queue ? (
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <Start
              items={items}
              verified={verified}
              scope={scope}
              setScope={setScope}
              onStart={begin}
              robot={<MapchoRobot mood={talking ? "talking" : "idle"} emotion={emotion} wave className="mx-auto w-44 xl:w-52" />}
              speech={<MapchoSpeech key={speech} text={speech} onDone={() => setTalking(false)} className="text-[16px]" />}
            />
          </div>
        ) : finished ? (
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <Finish results={results} onClose={onClose} total={queue.length} />
          </div>
        ) : current ? (
          <>
            {/* The order on the left, where it is on the right */}
            <div className="grid min-h-0 flex-1 gap-5 lg:grid-cols-[minmax(340px,1fr)_minmax(0,1.4fr)]">
              <MapPreview key={`map-${current.id}-${current.checkedAt}`} now={current.original} fix={current.status === "ok" ? null : current.suggested} look={mapStyle} className="hidden min-h-[320px] lg:flex" />
              <div key={`${current.id}-${current.checkedAt}`} style={{ animation: "card-in 0.35s ease-out" }} className="dark min-h-0 overflow-y-auto rounded-xl">
                {current.status === "ok" && !problem ? (
                  <VerifiedCard it={current} now={now} test={test} onConfirmed={() => record(current, "confirmed", `Потвърдено ✅ Адресът на ${current.orderName} е проверен два пъти: от мен и от теб.`)} onProblem={() => setProblem(current.id)} />
                ) : (
                  <IssueCard
                    it={current}
                    now={now}
                    test={test}
                    hotkeys
                    onDecided={(it, kind, edited, noted) =>
                      record(
                        it,
                        kind === "applied" ? "applied" : "fine",
                        kind === "applied"
                          ? `Готово! ${test ? "(Тест) " : ""}Адресът на ${it.orderName} е сменен${test ? "" : " в Shopify"}.${edited || noted ? " Запомних как го поправи 🧠" : ""}`
                          : `Ясно, такъв адрес е наред. Запомних го 🧠`,
                      )
                    }
                  />
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-between rounded-xl bg-white/[0.05] px-2 py-1.5 ring-1 ring-white/10">
              <Button variant="ghost" size="sm" onClick={back} disabled={at === 0} className="text-white/70 hover:bg-white/10 hover:text-white">
                <ArrowLeft /> Назад <Kbd dark>←</Kbd>
              </Button>
              <span className="text-[12.5px] text-white/60">
                Поръчка <b className="font-semibold text-white tabular-nums">{at + 1}</b> от {queue.length}
                {queue.length - at - 1 > 0 && <span className="text-white/40"> · остават {queue.length - at - 1}</span>}
              </span>
              <Button variant="ghost" size="sm" onClick={skip} className="text-white/70 hover:bg-white/10 hover:text-white">
                Прескочи <ArrowRight /> <Kbd dark>→</Kbd>
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

function Start({
  items,
  verified,
  scope,
  setScope,
  onStart,
  robot,
  speech,
}: {
  items: MapchoItem[];
  verified: MapchoItem[];
  scope: "all" | "todo";
  setScope: (s: "all" | "todo") => void;
  onStart: () => void;
  robot: React.ReactNode;
  speech: React.ReactNode;
}) {
  const options = [
    { id: "all" as const, title: "Всички адреси", n: items.length + verified.length, hint: "За преглед, после проверените: всеки адрес минава и през теб." },
    { id: "todo" as const, title: "Само за преглед", n: items.length, hint: "Само адресите, при които Мапи има забележки." },
  ];
  const list = scope === "all" ? [...items, ...verified] : items;
  const shops = new Set([...items, ...verified].map((i) => i.shopName)).size;
  const countries = [...new Set([...items, ...verified].map((i) => i.countryCode).filter(Boolean))];
  return (
    <div className="mx-auto grid w-full max-w-6xl items-center gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]" style={{ animation: "card-in 0.35s ease-out" }}>
      {/* Мапи says hello */}
      <div className="flex flex-col items-center gap-5 text-center">
        <div className="relative">
          <span className="absolute inset-x-6 bottom-2 h-10 rounded-full bg-teal-300/20 blur-2xl" />
          {robot}
        </div>
        <div className="relative w-full max-w-md text-left">
          <span className="absolute -top-1.5 left-1/2 size-3 -translate-x-1/2 rotate-45 bg-white/[0.09] [clip-path:polygon(0_0,100%_0,0_100%)]" />
          {speech}
        </div>
        <div className="grid w-full max-w-md grid-cols-3 gap-2">
          {[
            { n: items.length, label: "за преглед", tone: "text-rose-300" },
            { n: verified.length, label: "проверени ✓", tone: "text-sky-300" },
            { n: shops, label: shops === 1 ? "магазин" : "магазина", tone: "text-teal-200", extra: countries.map(flag).join(" ") },
          ].map((x) => (
            <div key={x.label} className="rounded-xl bg-white/[0.05] px-3 py-2.5 ring-1 ring-white/10">
              <div className={cn("text-2xl font-semibold tabular-nums", x.tone)}>{x.n}</div>
              <div className="text-[12px] text-white/55">
                {x.label} {x.extra && <span className="ml-0.5">{x.extra}</span>}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* What to go through */}
      <div className="space-y-4 rounded-2xl bg-white/[0.06] p-6 ring-1 ring-white/10 backdrop-blur">
        <h2 className="text-lg font-semibold text-white">Кои поръчки да минем?</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {options.map((o) => (
            <button
              key={o.id}
              type="button"
              disabled={!o.n}
              onClick={() => setScope(o.id)}
              className={cn(
                "rounded-xl p-4 text-left ring-1 transition disabled:opacity-40",
                scope === o.id ? "bg-teal-400/15 ring-teal-300" : "bg-white/[0.04] ring-white/10 hover:bg-white/[0.08]",
              )}
            >
              <div className="flex items-baseline justify-between">
                <span className="font-medium text-white">{o.title}</span>
                <span className="text-2xl font-semibold text-teal-200 tabular-nums">{o.n}</span>
              </div>
              <p className="mt-1 text-[12.5px] text-white/60">{o.hint}</p>
            </button>
          ))}
        </div>

        {/* The round, in order */}
        <div className="overflow-hidden rounded-xl bg-black/15 ring-1 ring-white/[0.07]">
          <p className="px-3.5 pt-2.5 pb-1 text-[11px] font-medium tracking-wide text-white/40 uppercase">В този кръг · {list.length}</p>
          <ul className="max-h-60 overflow-y-auto">
            {list.map((it, i) => {
              const first = shownIssues(it)[0];
              const ok = it.status === "ok";
              return (
                <li key={it.id} className="flex items-center gap-3 border-t border-white/[0.05] px-3.5 py-2 first:border-0">
                  <span className="w-4 text-right text-[11px] text-white/30 tabular-nums">{i + 1}</span>
                  <span className="text-base leading-none">{flag(it.countryCode)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="text-[13.5px] font-medium text-white">{it.orderName}</span>
                      <span className="truncate text-[12.5px] text-white/50">{it.customerName}</span>
                    </span>
                    <span className="block truncate text-[12px] text-white/45">{ok ? "Мапи не намери проблеми" : (first?.problem ?? "Има предложение за поправка")}</span>
                  </span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                      ok ? "bg-sky-400/15 text-sky-200" : "bg-rose-400/15 text-rose-200",
                    )}
                  >
                    {ok ? "Проверен" : "За преглед"}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[12px] text-white/45">
            <Kbd dark>A</Kbd> приложи · <Kbd dark>N</Kbd> наред · <Kbd dark>→</Kbd> прескочи · <Kbd dark>←</Kbd> назад · <Kbd dark>Esc</Kbd> изход
          </p>
          <button
            type="button"
            onClick={onStart}
            disabled={!list.length}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-teal-300 to-emerald-400 px-6 py-2.5 text-[14px] font-semibold text-teal-950 shadow-lg shadow-teal-500/25 transition hover:brightness-110 disabled:opacity-50"
          >
            <Play className="size-4 fill-current" /> Почваме <Kbd>↵</Kbd>
          </button>
        </div>
      </div>
    </div>
  );
}

/** An address Мапи found fine: its checklist, to confirm or to send to fixing. */
function VerifiedCard({ it, now, test, onConfirmed, onProblem }: { it: MapchoItem; now: number; test: boolean; onConfirmed: () => void; onProblem: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const confirm = useCallback(
    () =>
      start(async () => {
        const r = await markFine(it.id, null);
        if (!r.ok) return void toast.error(r.error);
        onConfirmed();
        setTimeout(() => router.refresh(), 700);
      }),
    [it.id, onConfirmed, router],
  );
  const ref = useRef({ confirm, onProblem });
  useEffect(() => {
    ref.current = { confirm, onProblem };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || (e.target as HTMLElement | null)?.closest?.("input, textarea")) return;
      if (["Enter", "a", "A", "а", "А", "n", "N", "н", "Н"].includes(e.key)) {
        e.preventDefault();
        ref.current.confirm();
      } else if (["p", "P", "п", "П"].includes(e.key)) {
        e.preventDefault();
        ref.current.onProblem();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="overflow-hidden rounded-xl bg-[#0f2b2a]/90 shadow-xl shadow-black/20 ring-1 ring-white/10 backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 bg-gradient-to-r from-teal-400/10 to-transparent px-5 pt-4 pb-3">
        <OrderHead it={it} now={now} />
        <span className="rounded-full bg-emerald-400/15 px-2.5 py-0.5 text-[11.5px] font-semibold text-emerald-300 ring-1 ring-emerald-400/30">Проверен от Мапи ✓</span>
      </div>
      <div className="dark">
        <OrderStrip it={it} />
      </div>
      {/* The same layout as a fix: what Мапи found, what it checked, then the fields */}
      <div className="px-5 py-4">
        <ul className="mb-4">
          <li className="flex items-start gap-2.5 text-[15px] leading-snug text-white">
            <span className="mt-[7px] size-2 shrink-0 rounded-full bg-emerald-400 ring-4 ring-emerald-400/15" />
            Адресът е наред: Мапи провери полетата и няма какво да се сменя.
          </li>
        </ul>
        {it.checks.length ? (
          <CheckList checks={it.checks} folded className="mb-4" />
        ) : (
          <p className="mb-4 text-sm text-white/50">Проверен по старите правила, без отчет. Натисни „Провери наново“ в настройките за пълен отчет.</p>
        )}
        <div className="dark">
          <FieldsTable it={it} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/10 px-5 py-3">
        <Button size="sm" variant="outline" onClick={onProblem} disabled={pending} className="border-white/20 bg-white/10 text-white hover:bg-white/20 hover:text-white">
          <TriangleAlert /> Има проблем <Kbd>P</Kbd>
        </Button>
        <Button size="sm" onClick={confirm} disabled={pending} className="bg-emerald-600 hover:bg-emerald-700">
          {pending ? <Loader2 className="animate-spin" /> : <Check />} Потвърждавам{test ? " (тест)" : ""} <Kbd dark>↵</Kbd>
        </Button>
      </div>
    </div>
  );
}

function Finish({ results, total, onClose }: { results: Record<string, Result>; total: number; onClose: () => void }) {
  const v = Object.values(results);
  const n = (r: Result) => v.filter((x) => x === r).length;
  const tiles = [
    { label: "Поправени", n: n("applied"), tone: "text-emerald-300" },
    { label: "Потвърдени", n: n("confirmed") + n("fine"), tone: "text-teal-200" },
    { label: "Прескочени", n: n("skipped") + Math.max(0, total - v.length), tone: "text-white/60" },
  ];
  return (
    <div className="mx-auto w-full max-w-xl space-y-5 rounded-2xl bg-white/[0.06] p-6 text-center ring-1 ring-white/10" style={{ animation: "casey-pop 0.4s ease-out" }}>
      <PartyPopper className="mx-auto size-10 text-amber-300" />
      <h2 className="text-xl font-semibold text-white">Всички поръчки са минати!</h2>
      <div className="grid grid-cols-3 gap-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-xl bg-white/[0.05] p-3 ring-1 ring-white/10">
            <div className={cn("text-2xl font-semibold tabular-nums", t.tone)}>{t.n}</div>
            <div className="text-[12px] text-white/60">{t.label}</div>
          </div>
        ))}
      </div>
      <Button onClick={onClose} className="bg-gradient-to-r from-teal-300 to-emerald-400 text-teal-950 hover:brightness-110">
        Затвори
      </Button>
    </div>
  );
}
