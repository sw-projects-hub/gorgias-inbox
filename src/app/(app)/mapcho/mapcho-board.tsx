"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import Link from "next/link";
import { Check, Loader2, Play, RefreshCw, RotateCcw, Settings2, ShieldCheck, Undo2 } from "lucide-react";
import { MapchoRobot, MapchoSpeech } from "@/components/mapcho/mapcho-robot";
import { Button } from "@/components/ui/button";
import type { AddressFields } from "@/db/schema";
import { cn } from "@/lib/utils";
import { markFine, reopen, revertToOriginal, scanNow } from "./actions";
import { ago, CheckList, IssueCard, OrderHead, plural, ROWS, shownIssues, weight } from "./mapcho-parts";
import { MapchoMode } from "./mapcho-mode";
import { MapiDayPanel, MapiLog, MapiTodo } from "./mapi-day";
import type { MapiLogEntry } from "@/lib/mapcho/service";
import type { MapchoItem } from "./page";

type Last = { at: string; orders: number; checked: number; issues: number } | null;

const TABS = [
  { id: "todo", label: "За преглед", match: (s: MapchoItem["status"]) => s === "issue" || s === "failed" },
  { id: "applied", label: "Поправени", match: (s: MapchoItem["status"]) => s === "applied" },
  { id: "ok", label: "Проверени ✓", match: (s: MapchoItem["status"]) => s === "ok" },
  { id: "dismissed", label: "Потвърдени от теб", match: (s: MapchoItem["status"]) => s === "dismissed" },
  { id: "all", label: "Всички", match: (s: MapchoItem["status"]) => s !== "gone" },
] as const;

const every = (m: number) => (m < 60 ? `${m} мин` : m === 60 ? "час" : `${m / 60} часа`);

export function MapchoBoard({
  items,
  log,
  last,
  settings,
  test,
  scanning: scanningNow,
}: {
  items: MapchoItem[];
  log: MapiLogEntry[];
  last: Last;
  settings: { enabled: boolean; everyMin: number; tag: string; mapStyle?: "mapcho" | "google" };
  test: boolean;
  scanning: boolean;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("todo");
  const [store, setStore] = useState<string | null>(null);
  const [scanning, startScan] = useTransition();
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const t = setTimeout(tick, 0);
    const i = setInterval(tick, 60_000);
    return () => {
      clearTimeout(t);
      clearInterval(i);
    };
  }, []);
  // Back on the tab (a check may have run elsewhere meanwhile): show what's in the database now.
  useEffect(() => {
    const onShow = () => document.visibilityState === "visible" && router.refresh();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("focus", onShow);
    };
  }, [router]);
  // A scan started by the hourly timer: look again shortly.
  useEffect(() => {
    if (!scanningNow) return;
    const t = setTimeout(() => router.refresh(), 5000);
    return () => clearTimeout(t);
  }, [scanningNow, router]);

  const stores = useMemo(() => {
    const m = new Map<string, { name: string; color: string | null; n: number }>();
    for (const it of items) {
      const s = m.get(it.shopName) ?? { name: it.shopName, color: it.storeColor, n: 0 };
      if (it.status === "issue" || it.status === "failed") s.n++;
      m.set(it.shopName, s);
    }
    return [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  }, [items]);
  const inStore = items.filter((it) => !store || it.shopName === store);
  const counts = Object.fromEntries(TABS.map((t) => [t.id, inStore.filter((it) => t.match(it.status)).length]));
  const current = TABS.find((t) => t.id === tab)!;
  const shown = inStore
    .filter((it) => current.match(it.status))
    .sort((a, b) => (tab === "todo" ? weight(b) - weight(a) : 0) || (b.decidedAt ?? b.checkedAt).localeCompare(a.decidedAt ?? a.checkedAt));

  // What Мапи says: about the list, or about what just happened.
  const todo = items.filter((it) => it.status === "issue" || it.status === "failed");
  const verified = items.filter((it) => it.status === "ok");
  const [mode, setMode] = useState(false);
  const top = [...todo].sort((a, b) => weight(b) - weight(a))[0];
  const firstProblem = top ? (shownIssues(top).find((i) => i.level !== "format") ?? shownIssues(top)[0]) : undefined;
  const said = !last
    ? `Здрасти! Аз съм Мапи 📍 Проверявам адресите на поръчките с таг „${settings.tag}“, преди да тръгнат към склада. Натисни „Провери сега“ и почвам.`
    : todo.length
      ? `Имам ${plural(todo.length, "адрес", "адреса")} за преглед. ${top ? `Започни с ${top.orderName} на ${top.customerName.split(" ")[0]}${firstProblem ? `: ${firstProblem.problem.charAt(0).toLowerCase()}${firstProblem.problem.slice(1).replace(/\.$/, "")}` : ""}. ` : ""}Предложил съм поправка, ти решаваш.`
      : verified.length
        ? `Проверих ${plural(verified.length, "адрес", "адреса")} поле по поле: име, улица и номер, пощенски код срещу града, телефон. ${verified.length === 1 ? "Всичко е" : "При всички всичко е"} наред ✅ Виж „Проверени“ за отчета или ги потвърди в Мапи мод.`
        : `Няма поръчки с таг „${settings.tag}“, които чакат склада. ${settings.enabled ? `Пак ще погледна след около ${every(settings.everyMin)}.` : "Изключен съм: проверявам само като натиснеш бутона."}`;
  const [event, setEvent] = useState<{ text: string; emotion: "happy" | "neutral" | "worried" } | null>(null);
  const [talking, setTalking] = useState(true);
  const speech = event?.text ?? said;
  const busy = scanning || scanningNow;
  const emotion = event?.emotion ?? (todo.length || last ? "happy" : "neutral");
  const say = (text: string, e: "happy" | "neutral" | "worried" = "happy") => {
    setEvent({ text, emotion: e });
    setTalking(true);
  };

  const scan = () => {
    say("Минавам през поръчките… 🔍", "neutral");
    startScan(async () => {
      const r = await scanNow();
      if (!r.ok) {
        say(`Опа, не успях: ${r.error}`, "worried");
        return void toast.error(r.error);
      }
      say(
        r.orders === 0
          ? `Няма поръчки с таг „${settings.tag}“, които чакат склада. Почивка! ☕`
          : r.checked === 0
            ? `Погледнах ${plural(r.orders, "поръчка", "поръчки")}: нищо ново от последния път.`
            : r.issues
              ? `Проверих ${plural(r.checked, "нов адрес", "нови адреса")}. ${plural(r.issues, "има нужда", "имат нужда")} от теб 👇`
              : `Проверих ${plural(r.checked, "нов адрес", "нови адреса")}: всички са наред! ✅`,
        "happy",
      );
      router.refresh();
    });
  };
  const onDecided = (it: MapchoItem, kind: "applied" | "fine", edited: boolean, noted: boolean) =>
    say(
      kind === "applied"
        ? `Готово! ${test ? "(Тест) " : ""}Адресът на ${it.orderName} е сменен${test ? "" : " в Shopify"}. ${edited || noted ? "Запомних как го поправи 🧠" : "Радвам се, че предложението ми свърши работа."}`
        : it.status === "ok"
          ? `Потвърдено: адресът на ${it.orderName} е проверен и от теб ✅`
          : `Ясно, значи такъв адрес е наред. Запомних го 🧠${noted ? " и бележката ти също." : ""}`,
    );

  return (
    <div className="flex-1 overflow-y-auto bg-zinc-50/60">
      <div className="mx-auto max-w-7xl space-y-0 px-6 py-7">
        {/* Мапи, talking */}
        <div className="relative mb-8 overflow-hidden flex flex-col justify-center rounded-3xl bg-gradient-to-br from-zinc-950 via-teal-950 to-emerald-950 p-6 shadow-xl shadow-teal-900/20 md:min-h-[340px] md:p-8">
          <div className="pointer-events-none absolute -top-20 -left-12 size-64 rounded-full bg-teal-400/25 blur-3xl" />
          <div className="pointer-events-none absolute -right-10 -bottom-24 size-72 rounded-full bg-rose-400/15 blur-3xl" />
          <div className="relative grid items-center gap-6 md:grid-cols-[200px_1fr]">
            <MapchoRobot mood={busy ? "thinking" : talking ? "talking" : "idle"} emotion={emotion} wave={!last} className="mx-auto w-40 md:w-48" />
            <div className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center gap-2 pr-10">
                <span className="text-sm font-semibold text-white">Мапи</span>
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-teal-100 ring-1 ring-white/10">проверява адреси</span>
                <span className="text-[11.5px] text-teal-100/60">
                  {busy ? "проверявам…" : last ? `последно ${ago(last.at, now)}` : ""}
                  {settings.enabled ? ` · сам на всеки ${every(settings.everyMin)}` : " · само ръчно"}
                </span>
              </div>
              <MapchoSpeech key={speech} text={speech} onDone={() => setTalking(false)} className="p-5 text-[16.5px] md:text-[17.5px]" />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={scan}
                  disabled={busy}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-teal-400 to-emerald-500 px-4 py-2 text-[13.5px] font-semibold text-teal-950 shadow-lg shadow-teal-500/25 transition hover:brightness-110 disabled:opacity-60"
                >
                  {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Провери сега
                </button>
                {todo.length + verified.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMode(true)}
                    className="group relative inline-flex items-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-rose-400 via-pink-500 to-fuchsia-500 px-4 py-2 text-[13.5px] font-semibold text-white shadow-lg shadow-pink-500/30 ring-1 ring-white/20 transition hover:scale-[1.02]"
                  >
                    <span className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/30 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
                    <Play className="size-4 fill-current" /> Мапи мод
                    <span className="rounded-full bg-white/20 px-1.5 text-[11.5px] tabular-nums">{todo.length + verified.length}</span>
                  </button>
                )}
                <Link
                  href="/settings/mapcho"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-[13px] text-white ring-1 ring-white/15 transition hover:bg-white/20"
                >
                  <Settings2 className="size-4" /> Настройки
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* The day, like Кейси's: what waits, how it goes */}
        <MapiTodo items={items} now={now} onMode={() => setMode(true)} onRescan={scan} />
        <MapiDayPanel
          items={items}
          now={now}
          onStore={(name) => {
            setStore(name);
            setTab("todo");
          }}
        />

        {/* Tabs and stores */}
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                "rounded-full px-3 py-1 text-[13px] font-medium transition-colors",
                tab === t.id ? "bg-zinc-900 text-white" : "bg-white text-zinc-600 ring-1 ring-zinc-200 hover:bg-zinc-100",
              )}
            >
              {t.label} <span className={cn("ml-0.5 tabular-nums", tab === t.id ? "text-white/60" : "text-zinc-400")}>{counts[t.id]}</span>
            </button>
          ))}
        </div>
        {stores.length > 1 && (
          <div className="mb-5 flex flex-wrap gap-1.5">
            <button onClick={() => setStore(null)} className={chip(!store)}>
              Всички магазини
            </button>
            {stores.map((s) => (
              <button key={s.name} onClick={() => setStore(store === s.name ? null : s.name)} className={chip(store === s.name)}>
                <span className="size-2 rounded-full" style={{ backgroundColor: s.color ?? "#a1a1aa" }} />
                {s.name}
                {s.n > 0 && <span className="rounded-full bg-rose-100 px-1.5 text-[11px] font-semibold text-rose-700 tabular-nums">{s.n}</span>}
              </button>
            ))}
          </div>
        )}

        {shown.length === 0 ? (
          <Empty tab={tab} hasAny={items.length > 0 || !!last} />
        ) : tab === "todo" ? (
          <div className="space-y-4">
            {shown.map((it) => (
              <IssueCard key={it.id} it={it} now={now} test={test} onDecided={onDecided} />
            ))}
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl bg-white ring-1 ring-zinc-200">
            {shown.map((it) =>
              it.status === "issue" || it.status === "failed" ? (
                <IssueCard key={it.id} it={it} now={now} test={test} onDecided={onDecided} flat />
              ) : (
                <DoneRow key={it.id} it={it} now={now} test={test} onDecided={onDecided} />
              ),
            )}
          </div>
        )}
        <MapiLog log={log} />
      </div>
      {mode && <MapchoMode items={[...todo].sort((a, b) => weight(b) - weight(a))} verified={verified} test={test} mapStyle={settings.mapStyle} onClose={() => setMode(false)} />}
    </div>
  );
}

const chip = (on: boolean) =>
  cn(
    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] transition-colors",
    on ? "bg-emerald-600 text-white" : "bg-white text-zinc-600 ring-1 ring-zinc-200 hover:bg-zinc-100",
  );


function Empty({ tab, hasAny }: { tab: string; hasAny: boolean }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl bg-white px-6 py-14 text-center ring-1 ring-zinc-200">
      <MapchoRobot mood="idle" emotion={tab === "todo" && hasAny ? "happy" : "neutral"} className="w-20" />
      <p className="font-medium">{tab === "todo" ? (hasAny ? "Всички адреси са наред 🎉" : "Мапи още не е проверявал") : "Няма нищо тук"}</p>
      <p className="max-w-md text-sm text-muted-foreground">
        {tab === "todo"
          ? "Когато поръчка получи таг Confirmed и още не е изпратена, Мапи проверява адреса ѝ. Ако нещо не е наред, ще я видиш тук с предложение за поправка."
          : "Тук ще се появят поръчките, щом има такива."}
      </p>
    </div>
  );
}

function DoneRow({ it, now, test, onDecided }: { it: MapchoItem; now: number; test: boolean; onDecided: (it: MapchoItem, kind: "applied" | "fine", edited: boolean, noted: boolean) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(it.status === "ok");
  const [sure, setSure] = useState(false);
  const final = it.final;
  const diffs = final ? ROWS.filter((r) => (it.original[r.key] ?? "") !== (final[r.key] ?? "")) : [];
  const line = (a: AddressFields) => [a.address1, a.address2, [a.zip, a.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-zinc-100 px-5 py-3 last:border-0">
      <div className="min-w-0 flex-1">
        <OrderHead it={it} now={now} />
        <p className="mt-1 truncate text-[13px] text-zinc-500">{line(final ?? it.original) || "—"}</p>
        {diffs.length > 0 && (
          <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px]">
            {diffs.map((r) => (
              <span key={r.key} className="text-zinc-500">
                {r.label}: <s className="text-rose-600/80">{it.original[r.key] || "—"}</s> → <b className="font-medium text-emerald-700">{final![r.key] || "—"}</b>
              </span>
            ))}
          </p>
        )}
        {it.note && <p className="mt-1 text-[12px] text-violet-700">✎ {it.note}</p>}
        {it.checks.length > 0 &&
          (open ? (
            <CheckList checks={it.checks} className="mt-2" />
          ) : (
            <button type="button" onClick={() => setOpen(true)} className="mt-1 inline-flex items-center gap-1 text-[12px] text-teal-700 hover:underline">
              <ShieldCheck className="size-3.5" /> Какво провери Мапи ({it.checks.length})
            </button>
          ))}
      </div>
      <span
        className={cn(
          "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
          it.status === "applied" ? "bg-emerald-50 text-emerald-700" : it.status === "ok" ? "bg-sky-50 text-sky-700" : "bg-zinc-100 text-zinc-600",
        )}
      >
        {it.status === "applied" ? `Поправен ${ago(it.decidedAt, now)}` : it.status === "ok" ? "Проверен от Мапи" : it.status === "gone" ? "Тръгна преди решение" : "Потвърден от теб"}
      </span>
      {it.status === "ok" && (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await markFine(it.id, null);
              if (!r.ok) return void toast.error(r.error);
              onDecided(it, "fine", false, false);
              router.refresh();
            })
          }
        >
          {pending ? <Loader2 className="animate-spin" /> : <Check />} Потвърждавам
        </Button>
      )}
      {it.status === "dismissed" && (
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await reopen(it.id);
              if (!r.ok) toast.error(r.error);
              router.refresh();
            })
          }
        >
          <RotateCcw /> Върни за преглед
        </Button>
      )}
      {it.status === "applied" && final && (
        <>
          {sure && (
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => setSure(false)}>
              Отказ
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            className={cn(sure && "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100")}
            title="Връща адреса от преди промяната (с бележка в поръчката)"
            onClick={() =>
              sure
                ? start(async () => {
                    const r = await revertToOriginal(it.id);
                    if (!r.ok) return void toast.error(r.error);
                    toast.success(test ? "Върнат (тест: Shopify не е пипан)" : `Оригиналният адрес на ${it.orderName} е върнат в Shopify`);
                    setSure(false);
                    router.refresh();
                  })
                : setSure(true)
            }
          >
            {pending ? <Loader2 className="animate-spin" /> : <Undo2 />} {sure ? "Да, върни в Shopify" : "Върни оригинала"}
          </Button>
        </>
      )}
    </div>
  );
}
