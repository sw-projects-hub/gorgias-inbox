"use client";

import { useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { BellRing, Check, Monitor, Play, Volume1, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BannerView } from "@/components/layout/notification-banner";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  BANNER_DURATIONS,
  BANNER_STYLES,
  loadPrefs,
  playSound,
  prefsSnapshot,
  savePrefs,
  showBanner,
  SOUNDS,
  subscribePrefs,
  type BannerData,
  type BannerStyle,
  type NotifyPrefs,
} from "@/lib/notify/sounds";

const SAMPLE: BannerData = {
  name: "Мария Петрова",
  title: "Re: Поръчка #CW10234",
  preview: "Здравейте, кога ще пристигне пратката ми? Поръчах преди 5 дни и още нищо…",
  channelType: "email",
  channelLabel: "Имейл · support@cavowear.com",
  at: new Date(0).toISOString(),
};

const noSubscribe = () => () => {};

function permissionNow() {
  return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}

export function NotificationSettings() {
  // Prefs live in localStorage; null on the server, so the page fades in once the browser has them.
  const raw = useSyncExternalStore(subscribePrefs, prefsSnapshot, () => null);
  const ready = raw !== null;
  const [dragVolume, setDragVolume] = useState<number | null>(null);
  const p: NotifyPrefs = { ...loadPrefs(), ...(dragVolume !== null ? { volume: dragVolume } : {}) };
  const update = (patch: Partial<NotifyPrefs>) => {
    savePrefs({ ...p, ...patch });
  };

  return (
    <div className={cn("space-y-4 transition-opacity", !ready && "opacity-0")}>
      <section className="rounded-xl border bg-background p-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">Известия при ново съобщение</div>
            <p className="text-xs text-muted-foreground">Когато клиент пише в отворен разговор, на която и да е страница в приложението.</p>
          </div>
          <Switch checked={p.enabled} onCheckedChange={(v) => update({ enabled: v })} aria-label="Известия при ново съобщение" />
        </div>
      </section>

      <section className={cn("space-y-3 rounded-xl border bg-background p-4 shadow-xs transition-opacity", !p.enabled && "pointer-events-none opacity-50")}>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">Банер</div>
            <p className="text-xs text-muted-foreground">Изскача в приложението; цъкни го, за да отвориш разговора.</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => showBanner({ ...SAMPLE, at: new Date().toISOString() }, p.banner)} disabled={p.banner === "off"}>
            <BellRing /> Покажи пример
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {BANNER_STYLES.map((b) => (
            <StyleCard
              key={b.id}
              style={b.id}
              label={b.label}
              hint={b.hint}
              active={p.banner === b.id}
              onPick={() => {
                update({ banner: b.id });
                if (b.id !== "off") showBanner({ ...SAMPLE, at: new Date().toISOString() }, b.id);
              }}
            />
          ))}
        </div>
        <div className={cn("space-y-2 border-t pt-3 transition-opacity", p.banner === "off" && "pointer-events-none opacity-50")}>
          <div>
            <div className="text-[13px] font-medium">Колко време да стои</div>
            <p className="text-xs text-muted-foreground">Докато държиш мишката върху банера, той не изчезва.</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {BANNER_DURATIONS.map((d) => (
              <button
                key={d.seconds}
                type="button"
                onClick={() => update({ bannerSeconds: d.seconds })}
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-[12.5px] transition-colors",
                  p.bannerSeconds === d.seconds
                    ? "border-indigo-500 bg-indigo-50 font-medium text-indigo-700 ring-1 ring-indigo-500"
                    : "bg-background text-foreground hover:bg-muted",
                )}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <SystemSection enabled={p.system} disabled={!p.enabled} onChange={(v) => update({ system: v })} />

      <section className={cn("space-y-4 rounded-xl border bg-background p-4 shadow-xs transition-opacity", !p.enabled && "pointer-events-none opacity-50")}>
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1 text-sm font-semibold">Звук</div>
          <Switch checked={p.soundOn} onCheckedChange={(v) => update({ soundOn: v })} aria-label="Звук" />
        </div>
        <div className={cn("space-y-4 transition-opacity", !p.soundOn && "pointer-events-none opacity-50")}>
        <div>
          <div className="grid gap-2 sm:grid-cols-2">
            {SOUNDS.map((s) => {
              const active = p.sound === s.id;
              return (
                <div
                  key={s.id}
                  className={cn(
                    "flex items-center gap-2 rounded-lg border p-1.5 pl-3 transition-colors",
                    active ? "border-indigo-300 bg-indigo-50/60 ring-1 ring-indigo-200" : "hover:bg-black/[0.02]",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      update({ sound: s.id });
                      playSound(s.id, p.volume);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left text-[13px]"
                  >
                    <span
                      className={cn(
                        "flex size-4 shrink-0 items-center justify-center rounded-full border",
                        active ? "border-indigo-600 bg-indigo-600 text-white" : "border-zinc-300",
                      )}
                    >
                      {active && <Check className="size-3" />}
                    </span>
                    <span className={cn("truncate", active && "font-medium")}>{s.label}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => playSound(s.id, p.volume)}
                    className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-black/5 hover:text-foreground"
                    aria-label={`Пусни „${s.label}“`}
                    title="Пусни"
                  >
                    <Play className="size-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between text-sm font-semibold">
            Сила
            <span className="text-xs font-normal text-muted-foreground tabular-nums">{Math.round(p.volume * 100)}%</span>
          </div>
          <div className="flex items-center gap-3">
            {p.volume === 0 ? (
              <VolumeX className="size-4 text-muted-foreground" />
            ) : p.volume < 0.5 ? (
              <Volume1 className="size-4 text-muted-foreground" />
            ) : (
              <Volume2 className="size-4 text-muted-foreground" />
            )}
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={p.volume}
              onChange={(e) => setDragVolume(Number(e.target.value))}
              onPointerUp={() => {
                savePrefs(p);
                setDragVolume(null);
                playSound(p.sound, p.volume);
              }}
              onKeyUp={() => {
                savePrefs(p);
                setDragVolume(null);
              }}
              className="h-1.5 flex-1 cursor-pointer accent-indigo-600"
              aria-label="Сила на звука"
            />
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium">Звук само когато приложението е във фонов таб</div>
            <p className="text-xs text-muted-foreground">Докато гледаш приложението, излиза само банерът, без звук.</p>
          </div>
          <Switch checked={p.onlyHidden} onCheckedChange={(v) => update({ onlyHidden: v })} />
        </label>
        </div>
      </section>

      <p className="text-xs text-muted-foreground">
        Браузърът пуска звук едва след като си цъкнал веднъж някъде в приложението. Новите съобщения идват при синхронизацията с Gorgias
        (всяка минута, докато е отворена кутията, началото или интеграциите).
      </p>
    </div>
  );
}

/** A small stage with the style's real banner on it, scaled down. */
function StyleCard({ style, label, hint, active, onPick }: { style: BannerStyle; label: string; hint: string; active: boolean; onPick: () => void }) {
  const stage =
    style === "macos-dark" || style === "island"
      ? "bg-gradient-to-br from-zinc-700 via-zinc-800 to-zinc-900"
      : "bg-gradient-to-br from-sky-200 via-indigo-200 to-violet-300";
  const place =
    style === "minimal" ? "items-end justify-end" : style === "ios" || style === "island" ? "items-start justify-center" : "items-start justify-end";
  return (
    // A div, not a button: the preview inside it has buttons of its own.
    <div
      role="button"
      tabIndex={0}
      onClick={onPick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onPick();
        }
      }}
      className={cn(
        "group cursor-pointer overflow-hidden rounded-xl border text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-indigo-300",
        active ? "border-indigo-400 ring-2 ring-indigo-200" : "hover:border-zinc-300 hover:shadow-sm",
      )}
    >
      <div className={cn("relative flex h-[104px] overflow-hidden p-2", stage, place)}>
        {style === "off" ? (
          <div className="flex size-full items-center justify-center text-xs text-zinc-600">Само звук, без банер</div>
        ) : (
          <div className="pointer-events-none origin-top-right scale-[0.62]" style={{ transformOrigin: style === "minimal" ? "bottom right" : style === "ios" || style === "island" ? "top center" : "top right" }}>
            <BannerView style={style} data={SAMPLE} />
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 border-t bg-background px-3 py-2">
        <span
          className={cn(
            "flex size-4 shrink-0 items-center justify-center rounded-full border",
            active ? "border-indigo-600 bg-indigo-600 text-white" : "border-zinc-300",
          )}
        >
          {active && <Check className="size-3" />}
        </span>
        <div className="min-w-0 leading-tight">
          <div className={cn("text-[13px]", active && "font-medium")}>{label}</div>
          <div className="truncate text-[11px] text-muted-foreground">{hint}</div>
        </div>
      </div>
    </div>
  );
}

/** Notification Center banners (Apple's own on a Mac) while the app's tab is in the background. */
function SystemSection({ enabled, disabled, onChange }: { enabled: boolean; disabled: boolean; onChange: (v: boolean) => void }) {
  // Read after hydration (the server can't know it); bump `rev` to re-read after asking.
  const [rev, setRev] = useState(0);
  const perm = useSyncExternalStore(
    noSubscribe,
    () => `${permissionNow()}#${rev}`,
    () => "unsupported#0",
  ).split("#")[0] as NotificationPermission | "unsupported";
  const toggle = async (v: boolean) => {
    if (!v) return onChange(false);
    if (perm === "unsupported") return toast.error("Този браузър не поддържа системни известия.");
    let next = Notification.permission;
    if (next === "default") next = await Notification.requestPermission();
    setRev((r) => r + 1);
    if (next === "granted") {
      onChange(true);
      new Notification("Мария Петрова", { body: "Така ще изглеждат известията, докато приложението е във фонов таб.", icon: "/notify-icon.svg" });
    } else toast.error("Браузърът отказа известията. Разреши ги от настройките на сайта (иконката вляво от адреса).");
  };
  return (
    <section className={cn("rounded-xl border bg-background p-4 shadow-xs transition-opacity", disabled && "pointer-events-none opacity-50")}>
      <div className="flex items-center gap-3">
        <Monitor className="size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">Системни известия (Mac)</div>
          <p className="text-xs text-muted-foreground">
            Докато приложението е във фонов таб, известието идва в Центъра за известия на macOS, с истинския Apple банер, вместо в приложението.
            {perm === "denied" && <span className="text-red-700"> Браузърът ги е блокирал: разреши ги от иконката вляво от адреса.</span>}
          </p>
        </div>
        <Switch checked={enabled && perm === "granted"} onCheckedChange={toggle} aria-label="Системни известия" />
      </div>
    </section>
  );
}
