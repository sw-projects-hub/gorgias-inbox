"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRight, Check, GraduationCap, Loader2, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { MapchoRobot, MapchoSpeech } from "@/components/mapcho/mapcho-robot";
import { cn } from "@/lib/utils";
import { forgetLessonNote, saveSettings, scanNow } from "@/app/(app)/mapcho/actions";

type Settings = { enabled: boolean; everyMin: number; tag: string; excludedShops: string[]; address1Only: boolean; mapStyle: "mapcho" | "google" };
type Shop = { id: string; name: string; color: string | null };
type Lessons = { count: number; notes: { id: string; orderName: string; shopName: string; status: string; note: string | null; decidedAt: string | null }[] };

const INTERVALS = [
  { min: 15, label: "15 мин" },
  { min: 30, label: "30 мин" },
  { min: 60, label: "1 час" },
  { min: 180, label: "3 часа" },
];

export function MapchoSettingsForm({ settings, shops, lessons }: { settings: Settings; shops: Shop[]; lessons: Lessons }) {
  const router = useRouter();
  const [s, setS] = useState(settings);
  const [saving, start] = useTransition();
  const [talking, setTalking] = useState(true);
  const dirty = JSON.stringify(s) !== JSON.stringify(settings);
  const on = shops.filter((sh) => !s.excludedShops.includes(sh.id));
  const toggleShop = (id: string) =>
    setS((x) => ({ ...x, excludedShops: x.excludedShops.includes(id) ? x.excludedShops.filter((e) => e !== id) : [...x.excludedShops, id] }));

  // Мапи speaks about what is saved, not about every keystroke.
  const live = shops.filter((sh) => !settings.excludedShops.includes(sh.id));
  const speech = !settings.enabled
    ? "Почивам си 😴 Включи ме, когато искаш пак да проверявам адресите сам."
    : live.length === 0
      ? "Не си ми оставил нито един магазин. Избери поне един отдолу и почвам."
      : `Проверявам поръчките с таг „${settings.tag}“ в ${live.length} ${live.length === 1 ? "магазин" : "магазина"}, на всеки ${INTERVALS.find((i) => i.min === settings.everyMin)?.label ?? `${settings.everyMin} мин`}. ${lessons.count ? `Досега съм научил ${lessons.count} ${lessons.count === 1 ? "урок" : "урока"} от теб.` : "Всяко твое решение ме учи."}`;

  const [rechecking, startRecheck] = useTransition();
  const save = () =>
    start(async () => {
      const rulesChanged = s.address1Only !== settings.address1Only;
      const r = await saveSettings(s);
      if (!r.ok) return void toast.error(r.error);
      toast.success(rulesChanged ? "Запазено. Мапи проверява наново адресите по новото правило…" : "Настройките на Мапи са запазени");
      router.refresh();
      if (rulesChanged) recheck();
    });
  const recheck = () =>
    startRecheck(async () => {
      const r = await scanNow(true);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`Проверих наново ${r.checked} ${r.checked === 1 ? "адрес" : "адреса"} · ${r.issues ? `${r.issues} за преглед` : "всички са наред"}`);
      router.refresh();
    });

  return (
    <div className="space-y-6">
      {/* Мапи himself */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-zinc-950 via-teal-950 to-emerald-950 p-5 shadow-lg shadow-teal-900/20">
        <div className="pointer-events-none absolute -top-16 -left-10 size-56 rounded-full bg-teal-400/25 blur-3xl" />
        <div className="pointer-events-none absolute -right-10 -bottom-20 size-60 rounded-full bg-rose-400/15 blur-3xl" />
        <div className="relative grid items-center gap-4 sm:grid-cols-[120px_1fr]">
          <MapchoRobot mood={talking ? "talking" : "idle"} emotion={settings.enabled ? "happy" : "neutral"} wave className="mx-auto w-24 sm:w-28" />
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-white">Мапи</span>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-teal-100 ring-1 ring-white/10">проверява адреси</span>
              <Link href="/mapcho" className="ml-auto inline-flex items-center gap-1 text-[12px] text-teal-200 hover:text-white">
                Към Мапи <ArrowRight className="size-3" />
              </Link>
            </div>
            <MapchoSpeech key={speech} text={speech} onDone={() => setTalking(false)} />
          </div>
        </div>
      </div>

      <Section title="Включен" hint="Сам проверява новите поръчки. Изключен, проверява само когато натиснеш „Провери сега“.">
        <label className="flex items-center gap-3">
          <Switch checked={s.enabled} onCheckedChange={(v) => setS((x) => ({ ...x, enabled: v }))} />
          <span className="text-sm">{s.enabled ? "Проверява сам" : "Само ръчно"}</span>
        </label>
      </Section>

      <Section title="Колко често" hint="Потвърдените поръчки обикновено тръгват към склада бързо: по-често = по-малко изпуснати.">
        <div className="flex flex-wrap gap-1.5">
          {INTERVALS.map((o) => (
            <button
              key={o.min}
              type="button"
              disabled={!s.enabled}
              onClick={() => setS((x) => ({ ...x, everyMin: o.min }))}
              className={cn(
                "rounded-lg px-3 py-1.5 text-[13px] ring-1 transition disabled:opacity-40",
                s.everyMin === o.min ? "bg-teal-600 font-medium text-white ring-teal-600" : "bg-white text-zinc-700 ring-zinc-200 hover:bg-zinc-50",
              )}
            >
              на всеки {o.label}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Таг в Shopify" hint="Мапи гледа само отворени, неизпратени поръчки с този таг (главни/малки букви няма значение).">
        <input
          value={s.tag}
          onChange={(e) => setS((x) => ({ ...x, tag: e.target.value }))}
          className="h-9 w-64 rounded-lg bg-white px-3 text-sm ring-1 ring-zinc-200 outline-none focus:ring-2 focus:ring-teal-400"
        />
      </Section>

      <Section
        title="Всичко в Адрес 1"
        hint="Куриерската интеграция не чете полето Адрес 2. Мапи мести всичко (вход, етаж, апартамент…) в Адрес 1 и предлага Адрес 2 да е празно."
      >
        <label className="flex items-center gap-3">
          <Switch checked={s.address1Only} onCheckedChange={(v) => setS((x) => ({ ...x, address1Only: v }))} />
          <span className="text-sm">{s.address1Only ? "Адрес 2 винаги празно" : "Адрес 2 се ползва"}</span>
        </label>
      </Section>

      <Section title="Карта в Мапи мод" hint="Как да изглежда картата с адреса. Ако новата не ти хареса, върни стандартната на Google.">
        <div className="grid max-w-xl gap-2 sm:grid-cols-2">
          {(
            [
              { id: "mapcho", title: "Мапи", hint: "Изчистена, в нашите цветове, с адреса над пина (OpenStreetMap)" },
              { id: "google", title: "Google Maps", hint: "Стандартната карта на Google, с всичките ѝ обекти" },
            ] as const
          ).map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => setS((x) => ({ ...x, mapStyle: o.id }))}
              className={cn(
                "rounded-xl px-3.5 py-3 text-left ring-1 transition",
                s.mapStyle === o.id ? "bg-teal-50 ring-2 ring-teal-400" : "bg-white ring-zinc-200 hover:ring-zinc-300",
              )}
            >
              <span className="block text-sm font-medium text-zinc-900">{o.title}</span>
              <span className="mt-0.5 block text-[12.5px] leading-snug text-zinc-500">{o.hint}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Провери наново" hint="Мапи минава пак през всички адреси, по които още не си решил (например след смяна на правилата).">
        <Button variant="outline" size="sm" onClick={recheck} disabled={rechecking}>
          {rechecking ? <Loader2 className="animate-spin" /> : <RefreshCw />} Провери наново всички отворени
        </Button>
      </Section>

      <Section title="Магазини" hint="Изключените магазини не се проверяват и техните поръчки не се показват. Нищо в Shopify не се променя.">
        <div className="mb-2 flex gap-3 text-[12px]">
          <button type="button" className="text-teal-700 hover:underline" onClick={() => setS((x) => ({ ...x, excludedShops: [] }))}>
            Всички
          </button>
          <button type="button" className="text-zinc-500 hover:underline" onClick={() => setS((x) => ({ ...x, excludedShops: shops.map((sh) => sh.id) }))}>
            Нито един
          </button>
          <span className="ml-auto text-zinc-400">
            {on.length} от {shops.length}
          </span>
        </div>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {shops.map((sh) => {
            const checked = !s.excludedShops.includes(sh.id);
            return (
              <button
                key={sh.id}
                type="button"
                onClick={() => toggleShop(sh.id)}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm ring-1 transition",
                  checked ? "bg-white ring-zinc-200 hover:bg-zinc-50" : "bg-zinc-100/70 text-zinc-400 ring-transparent hover:bg-zinc-100",
                )}
              >
                <span className={cn("flex size-4.5 items-center justify-center rounded-md ring-1", checked ? "bg-teal-600 text-white ring-teal-600" : "bg-white ring-zinc-300")}>
                  {checked && <Check className="size-3" />}
                </span>
                <span className="size-2 rounded-full" style={{ backgroundColor: sh.color ?? "#a1a1aa", opacity: checked ? 1 : 0.4 }} />
                <span className={cn("truncate", !checked && "line-through decoration-zinc-300")}>{sh.name}</span>
                {!checked && <span className="ml-auto shrink-0 text-[11px]">изключен</span>}
              </button>
            );
          })}
        </div>
      </Section>

      <div className="sticky bottom-4 z-10 flex items-center justify-end gap-3">
        {dirty && <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs text-amber-700 ring-1 ring-amber-200">Има незапазени промени</span>}
        <Button onClick={save} disabled={!dirty || saving} className="bg-teal-600 shadow-md hover:bg-teal-700">
          {saving ? <Loader2 className="animate-spin" /> : <Check />} Запази
        </Button>
      </div>

      <Section
        title={
          <span className="inline-flex items-center gap-1.5">
            <GraduationCap className="size-4 text-violet-600" /> Какво е научил
          </span>
        }
        hint={`${lessons.count} ${lessons.count === 1 ? "решение" : "решения"}: всяко „Приложи“ (както е или променено) и „Адресът е наред“ е урок. Бележките ти тежат най-много.`}
      >
        {lessons.notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">Още няма бележки. Като поправяш адрес, можеш да напишеш защо: Мапи ще го следва.</p>
        ) : (
          <ul className="divide-y divide-zinc-100 overflow-hidden rounded-lg bg-white ring-1 ring-zinc-200">
            {lessons.notes.map((l) => (
              <LessonRow key={l.id} l={l} />
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

function LessonRow({ l }: { l: Lessons["notes"][number] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <li className="flex items-start gap-3 px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm text-violet-800">✎ {l.note}</p>
        <p className="mt-0.5 text-[11.5px] text-zinc-400">
          {l.orderName} · {l.shopName} · {l.status === "applied" ? "поправен" : "наред според теб"}
        </p>
      </div>
      <button
        type="button"
        disabled={pending}
        title="Забрави бележката"
        onClick={() =>
          start(async () => {
            const r = await forgetLessonNote(l.id);
            if (!r.ok) toast.error(r.error);
            router.refresh();
          })
        }
        className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
      >
        <X className="size-3.5" />
      </button>
    </li>
  );
}

function Section({ title, hint, children }: { title: React.ReactNode; hint: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl bg-white p-5 ring-1 ring-zinc-200">
      <h2 className="text-[14px] font-semibold">{title}</h2>
      <p className="mt-0.5 mb-3.5 text-[12.5px] text-muted-foreground">{hint}</p>
      {children}
    </section>
  );
}
