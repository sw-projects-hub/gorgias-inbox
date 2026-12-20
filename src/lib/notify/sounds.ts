/**
 * Notification sounds, synthesized with the Web Audio API (no files to load or license).
 * Preferences live in this browser (localStorage) and are saved to the database too (see prefs-sync).
 */
import { pushPref } from "@/lib/prefs-sync";

export type SoundId = "chime" | "ping" | "drop" | "double" | "chord" | "pop" | "marimba" | "soft";

type Note = { f: number; at: number; dur: number; type?: OscillatorType; gain?: number; to?: number; attack?: number };

export const SOUNDS: { id: SoundId; label: string; notes: Note[] }[] = [
  {
    id: "chime",
    label: "Камбанка",
    notes: [
      { f: 1318.5, at: 0, dur: 1.1, gain: 0.5 },
      { f: 2637, at: 0, dur: 0.6, gain: 0.12 },
      { f: 1975.5, at: 0.12, dur: 1.2, gain: 0.35 },
    ],
  },
  { id: "ping", label: "Пинг", notes: [{ f: 1760, at: 0, dur: 0.35, gain: 0.45 }] },
  { id: "drop", label: "Капка", notes: [{ f: 1400, to: 420, at: 0, dur: 0.18, gain: 0.55 }] },
  {
    id: "double",
    label: "Двоен тон",
    notes: [
      { f: 784, at: 0, dur: 0.18, type: "triangle", gain: 0.5 },
      { f: 1175, at: 0.16, dur: 0.32, type: "triangle", gain: 0.5 },
    ],
  },
  {
    id: "chord",
    label: "Акорд",
    notes: [
      { f: 523.3, at: 0, dur: 0.9, type: "triangle", gain: 0.3 },
      { f: 659.3, at: 0.07, dur: 0.85, type: "triangle", gain: 0.28 },
      { f: 784, at: 0.14, dur: 0.8, type: "triangle", gain: 0.26 },
      { f: 1046.5, at: 0.21, dur: 0.75, type: "triangle", gain: 0.2 },
    ],
  },
  { id: "pop", label: "Поп", notes: [{ f: 520, to: 180, at: 0, dur: 0.09, type: "square", gain: 0.18 }] },
  {
    id: "marimba",
    label: "Маримба",
    notes: [
      { f: 1046.5, at: 0, dur: 0.28, gain: 0.5 },
      { f: 4186, at: 0, dur: 0.05, gain: 0.08 },
      { f: 1568, at: 0.13, dur: 0.32, gain: 0.45 },
      { f: 6272, at: 0.13, dur: 0.05, gain: 0.06 },
    ],
  },
  {
    id: "soft",
    label: "Мек сигнал",
    notes: [
      { f: 587.3, at: 0, dur: 0.7, gain: 0.4, attack: 0.08 },
      { f: 880, at: 0.18, dur: 0.8, gain: 0.3, attack: 0.08 },
    ],
  },
];

let ctx: AudioContext | null = null;
function audio() {
  if (typeof window === "undefined") return null;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** Plays a sound at volume 0..1. Browsers allow sound only after the user has clicked the page once. */
export function playSound(id: SoundId, volume = 0.7) {
  const ac = audio();
  const sound = SOUNDS.find((s) => s.id === id);
  if (!ac || !sound) return;
  const master = ac.createGain();
  master.gain.value = Math.max(0, Math.min(1, volume));
  master.connect(ac.destination);
  const t0 = ac.currentTime + 0.02;
  for (const n of sound.notes) {
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = n.type ?? "sine";
    osc.frequency.setValueAtTime(n.f, t0 + n.at);
    if (n.to) osc.frequency.exponentialRampToValueAtTime(n.to, t0 + n.at + n.dur);
    const peak = n.gain ?? 0.4;
    const attack = n.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t0 + n.at);
    g.gain.exponentialRampToValueAtTime(peak, t0 + n.at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.dur);
    osc.connect(g).connect(master);
    osc.start(t0 + n.at);
    osc.stop(t0 + n.at + n.dur + 0.05);
  }
}

/* ───────────── Preferences ───────────── */

export type BannerStyle = "macos" | "macos-dark" | "ios" | "island" | "minimal" | "off";

export const BANNER_STYLES: { id: BannerStyle; label: string; hint: string }[] = [
  { id: "macos", label: "macOS", hint: "Матово стъкло горе вдясно" },
  { id: "macos-dark", label: "macOS тъмен", hint: "Тъмно стъкло горе вдясно" },
  { id: "ios", label: "iOS", hint: "Голям банер, спуска се горе в средата" },
  { id: "island", label: "Dynamic Island", hint: "Черна капсула горе в средата" },
  { id: "minimal", label: "Минимален", hint: "Малка карта долу вдясно" },
  { id: "off", label: "Без банер", hint: "Само звук" },
];

export interface NotifyPrefs {
  enabled: boolean;
  sound: SoundId;
  volume: number;
  /** Only ring when the app's tab is in the background. */
  onlyHidden: boolean;
  /** In-app banner look. */
  banner: BannerStyle;
  /** Also a system notification (Notification Center on a Mac) while the tab is in the background. */
  system: boolean;
  /** Play a sound at all (banners can be on with the sound off). */
  soundOn: boolean;
  /** How long an in-app banner stays, in seconds; 0 = until it is closed. */
  bannerSeconds: number;
}

export const BANNER_DURATIONS: { seconds: number; label: string }[] = [
  { seconds: 3, label: "3 сек" },
  { seconds: 6, label: "6 сек" },
  { seconds: 10, label: "10 сек" },
  { seconds: 20, label: "20 сек" },
  { seconds: 60, label: "1 минута" },
  { seconds: 0, label: "Докато го затворя" },
];

export const DEFAULT_PREFS: NotifyPrefs = {
  enabled: true,
  sound: "chime",
  volume: 0.7,
  onlyHidden: false,
  banner: "macos",
  system: false,
  soundOn: true,
  bannerSeconds: 6,
};
const KEY = "notify-prefs";
export const PREFS_EVENT = "notify:prefs";

export function loadPrefs(): NotifyPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<NotifyPrefs>;
    const sound = SOUNDS.some((s) => s.id === p.sound) ? p.sound! : DEFAULT_PREFS.sound;
    const banner = BANNER_STYLES.some((b) => b.id === p.banner) ? p.banner! : DEFAULT_PREFS.banner;
    const bannerSeconds = BANNER_DURATIONS.some((d) => d.seconds === p.bannerSeconds) ? p.bannerSeconds! : DEFAULT_PREFS.bannerSeconds;
    return { ...DEFAULT_PREFS, ...p, sound, banner, bannerSeconds };
  } catch {
    return DEFAULT_PREFS;
  }
}

/** For useSyncExternalStore: re-read the prefs when they change (here or in another tab). */
export function subscribePrefs(cb: () => void) {
  window.addEventListener(PREFS_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(PREFS_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}
export const prefsSnapshot = () => localStorage.getItem(KEY) ?? "";

export function savePrefs(p: NotifyPrefs) {
  localStorage.setItem(KEY, JSON.stringify(p));
  window.dispatchEvent(new Event(PREFS_EVENT));
  pushPref("notify-prefs");
}

/* ───────────── Banners ───────────── */

export interface BannerData {
  conversationId?: string;
  name: string;
  title: string | null;
  preview: string;
  channelType?: string;
  channelLabel?: string;
  at: string;
}

export const BANNER_EVENT = "notify:banner";
/** Show an in-app banner (the host in the app layout draws it). `style` overrides the saved one (for previews). */
export const showBanner = (data: BannerData, style?: BannerStyle) =>
  window.dispatchEvent(new CustomEvent(BANNER_EVENT, { detail: { data, style } }));
