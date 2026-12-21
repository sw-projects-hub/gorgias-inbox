"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  HelpCircle,
  Home,
  Hourglass,
  Mail,
  MailWarning,
  ShieldAlert,
  History,
  ExternalLink,
  MessagesSquare,
  Forward,
  AlarmClock,
  MapPin,
  MessageCircle,
  Package,
  Repeat,
  Shirt,
  Sparkles,
  Truck,
  Undo2,
  Wand2,
  X, ShoppingBag, Link2 } from "lucide-react";
import { toast } from "sonner";
import { caseyChose, caseyMode } from "@/app/(app)/assistant/actions";
import { ChannelIcon } from "@/components/channel-icon";
import { INTENT_META, MOOD_META, type Intent, type Mood } from "@/lib/assistant/labels";
import type { CaseInsight } from "@/lib/ai/assistant";
import type { PastCase, Relay } from "@/lib/ai/history";
import type { CaseyOption, ChannelType } from "@/db/schema";
import type { LinkedIdentity } from "@/lib/links/service";
import { cn } from "@/lib/utils";
import { Robot } from "./robot";
import { CaseyShopifyPanel, CaseyThreadPanel } from "./casey-thread";
import { useOrdersFound } from "@/lib/assistant/orders-found";
import { fillComposer } from "./casey-events";
import { CaseyReply } from "./casey-reply";
import { ChannelBadge } from "./channel-look";
import { callCasey } from "@/lib/assistant/casey-mode-pref";
import { ago, clockTime, useNow, waitFor } from "@/lib/assistant/casey-session";

/* ───────────── Looks per mood ───────────── */

const THEME: Record<Mood, { aura: string; ring: string; chip: string; line: string; particle: string }> = {
  furious: { aura: "from-red-700/50 via-orange-500/25", ring: "ring-red-400", chip: "bg-gradient-to-r from-red-700 to-orange-600 animate-pulse", line: "Клиентът е много бесен", particle: "🔥" },
  angry: { aura: "from-red-500/35 via-rose-500/15", ring: "ring-red-200", chip: "bg-red-600", line: "Клиентът е ядосан", particle: "💢" },
  upset: { aura: "from-amber-400/35 via-orange-400/15", ring: "ring-amber-200", chip: "bg-amber-500", line: "Клиентът е разстроен", particle: "💧" },
  neutral: { aura: "from-indigo-500/30 via-violet-500/15", ring: "ring-indigo-200", chip: "bg-indigo-600", line: "Клиентът е спокоен", particle: "✦" },
  happy: { aura: "from-emerald-400/35 via-teal-400/15", ring: "ring-emerald-200", chip: "bg-emerald-600", line: "Клиентът е доволен", particle: "💚" },
};

/** The whole Кейси mode screen takes the customer's mood. */
const MOOD_BG: Record<Mood | "spam", string> = {
  furious: "radial-gradient(ellipse at top left, #8a1c1c 0%, #3d0d0d 45%, #160606 100%)",
  angry: "radial-gradient(ellipse at top left, #7a1f35 0%, #2e0e18 45%, #13070b 100%)",
  upset: "radial-gradient(ellipse at top left, #7a4a12 0%, #2e1c08 45%, #140c05 100%)",
  neutral: "radial-gradient(ellipse at top left, #3b1d6e 0%, #1b1233 45%, #0f0b1f 100%)",
  happy: "radial-gradient(ellipse at top left, #0f6150 0%, #0b2b26 45%, #06120f 100%)",
  spam: "radial-gradient(ellipse at top left, #3f3f46 0%, #18181b 45%, #09090b 100%)",
};

const SPAM_THEME = { aura: "from-zinc-500/35 via-slate-400/15", ring: "ring-zinc-300", chip: "bg-zinc-800", line: "Подозрително · май е спам", particle: "❔" };

/** Spam: a letter that gets stamped. */
function SpamScene() {
  return (
    <div className="relative flex size-16 items-center justify-center rounded-2xl bg-white shadow-lg ring-1 ring-black/5">
      <MailWarning className="size-7 text-zinc-700" style={{ animation: "scene-shake 1.8s ease-in-out infinite" }} />
      <span
        className="absolute -right-3 -bottom-2 rotate-[-14deg] rounded-md border-2 border-red-500 bg-white px-1 text-[10px] font-black tracking-wider text-red-600"
        style={{ animation: "spam-stamp 2.4s ease-out infinite" }}
      >
        SPAM?
      </span>
    </div>
  );
}

/** "Linked with …": the same customer under another profile, with where to open it and why. */
function LinkedChip({ linked, onNavigate }: { linked: LinkedIdentity; onNavigate: (id: string) => void }) {
  const first = linked.profiles[0]?.name ?? linked.ties[0]?.name ?? linked.ties[0]?.email ?? `поръчка ${linked.ties[0]?.order}`;
  const more = linked.profiles.length > 1 ? ` +${linked.profiles.length - 1}` : "";
  return (
    <span className="group/linked relative inline-flex shrink-0 cursor-default items-center gap-1 rounded-full bg-indigo-400/15 px-2 py-0.5 text-[11.5px] font-medium text-indigo-200 ring-1 ring-indigo-400/30">
      <Link2 className="size-3" /> Свързан с {first}
      {more}
      <span className="absolute top-full left-0 z-30 hidden pt-1.5 group-hover/linked:block">
        <span className="block w-80 space-y-1.5 rounded-xl bg-white p-2.5 text-[11.5px] font-normal text-zinc-700 shadow-xl ring-1 ring-zinc-200">
          <span className="block font-semibold text-zinc-900">Кейси смята, че това е същият клиент:</span>
          {linked.profiles.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={!p.conversationId}
              onClick={() => p.conversationId && onNavigate(p.conversationId)}
              className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-indigo-50"
            >
              {p.channelType ? <ChannelIcon type={p.channelType as ChannelType} className="size-3.5 shrink-0 text-indigo-600" /> : <Link2 className="size-3.5 shrink-0" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-zinc-900">{p.name}</span>
                {p.contact && <span className="block truncate text-zinc-500">{p.contact}</span>}
              </span>
              {p.conversationId && <span className="shrink-0 text-indigo-600">Отвори →</span>}
            </button>
          ))}
          {linked.ties.map((t, i) => (
            <span key={i} className="block rounded-lg bg-zinc-50 px-1.5 py-1">
              <span className="block font-medium text-zinc-900">
                {t.order ? `Поръчка ${t.order}` : "Имейл"}
                {t.name && <> · {t.name}</>}
              </span>
              {t.email && <span className="block truncate text-zinc-500">{t.email}</span>}
              {t.reason && <span className="block text-indigo-900/70">{t.reason}</span>}
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}

/** "3 earlier cases": the customer has written before. */
function PastChip({ past, nowMs }: { past: PastCase[]; nowMs: number }) {
  return (
    <span className="group/past relative inline-flex cursor-default items-center gap-1 rounded-full bg-sky-400/15 px-2 py-0.5 text-[11.5px] text-sky-200 ring-1 ring-sky-400/30">
      <History className="size-3" /> {past.length} {past.length === 1 ? "друг кейс" : "други кейса"}
      <span className="pointer-events-none absolute top-full left-0 z-20 mt-1.5 hidden w-72 space-y-1 rounded-xl bg-white p-2.5 text-[11.5px] text-zinc-700 shadow-xl ring-1 ring-zinc-200 group-hover/past:block">
        <span className="block font-semibold text-zinc-900">Кейси вижда и тези разговори:</span>
        {past.map((p) => (
          <span key={p.id} className="block truncate">
            <span className="text-zinc-400">{clockTime(p.lastMessageAt, nowMs)}</span> · {p.subject || p.channelType}{" "}
            <span className="text-zinc-400">({p.status === "closed" ? "затворен" : p.status === "open" ? "отворен" : p.status})</span>
          </span>
        ))}
      </span>
    </span>
  );
}

/** A small animated picture of what the customer wants, next to Кейси's head. */
function Scene({ intent }: { intent: Intent }) {
  const box = "relative flex size-16 items-center justify-center rounded-2xl bg-white shadow-lg ring-1 ring-black/5";
  const icon = "size-7";
  switch (intent) {
    case "where_is_order":
      return (
        <div className={cn(box, "overflow-hidden")}>
          <Truck className={cn(icon, "text-sky-600")} style={{ animation: "scene-drive 2.4s ease-in-out infinite" }} />
          <span className="absolute bottom-2 left-2 h-0.5 w-12 rounded bg-sky-100" />
        </div>
      );
    case "return":
      return (
        <div className={box}>
          <Package className={cn(icon, "text-amber-600")} />
          <Undo2 className="absolute -top-1 -right-1 size-5 rounded-full bg-amber-500 p-0.5 text-white" style={{ animation: "scene-spin-back 3s linear infinite" }} />
        </div>
      );
    case "exchange":
      return (
        <div className={box}>
          <Shirt className={cn(icon, "text-violet-600")} />
          <Repeat className="absolute -top-1 -right-1 size-5 rounded-full bg-violet-500 p-0.5 text-white" style={{ animation: "scene-spin 2.5s linear infinite" }} />
        </div>
      );
    case "cancel":
      return (
        <div className={box}>
          <Ban className={cn(icon, "text-rose-600")} style={{ animation: "scene-pulse 1.4s ease-in-out infinite" }} />
        </div>
      );
    case "complaint":
      return (
        <div className={box}>
          <AlertTriangle className={cn(icon, "text-red-600")} style={{ animation: "scene-shake 1.8s ease-in-out infinite" }} />
        </div>
      );
    case "product_question":
      return (
        <div className={box}>
          <Shirt className={cn(icon, "text-emerald-600")} />
          <HelpCircle className="absolute -top-2 -right-2 size-6 rounded-full bg-emerald-500 p-0.5 text-white" style={{ animation: "scene-bob 1.6s ease-in-out infinite" }} />
        </div>
      );
    case "payment":
      return (
        <div className={box} style={{ perspective: 200 }}>
          <CreditCard className={cn(icon, "text-indigo-600")} style={{ animation: "scene-flip 2.6s ease-in-out infinite" }} />
        </div>
      );
    case "address_change":
      return (
        <div className={box}>
          <Home className={cn(icon, "text-teal-600")} />
          <MapPin className="absolute -top-2 right-1 size-5 text-rose-500" style={{ animation: "scene-drop 2s ease-out infinite" }} />
        </div>
      );
    default:
      return (
        <div className={box}>
          <MessageCircle className={cn(icon, "text-zinc-600")} style={{ animation: "scene-bob 2s ease-in-out infinite" }} />
        </div>
      );
  }
}

/** Mood particles drifting up behind Кейси. */
function Particles({ mood, particle }: { mood: Mood; particle?: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {[12, 30, 52, 70, 86].map((left, i) => (
        <span
          key={left}
          className="absolute bottom-4 text-sm"
          style={{ left: `${left}%`, animation: `float-up ${2.6 + (i % 3) * 0.5}s ease-out ${i * 0.55}s infinite` }}
        >
          {particle ?? THEME[mood].particle}
        </span>
      ))}
    </div>
  );
}

function useTypewriter(text: string) {
  const [n, setN] = useState(0);
  useEffect(() => {
    let i = 0;
    const t = setInterval(() => {
      i += 2;
      setN(Math.min(i, text.length));
      if (i >= text.length) clearInterval(t);
    }, 22);
    return () => clearInterval(t);
  }, [text]);
  return { shown: text.slice(0, n), done: n >= text.length };
}

function Summary({ text }: { text: string }) {
  const { shown, done } = useTypewriter(text);
  return (
    <p className="relative text-[15.5px] leading-relaxed text-white/90">
      <span className="invisible">{text}</span>
      <span className="absolute inset-0">
        {shown}
        {!done && <span className="ml-0.5 inline-block h-[1em] w-[2px] translate-y-[2px] bg-violet-300" style={{ animation: "caret-blink 0.9s step-end infinite" }} />}
      </span>
    </p>
  );
}

/* ───────────── The popup ───────────── */

type Data = { insight: CaseInsight; options: CaseyOption[]; past: PastCase[]; relay: Relay | null };

export function CaseyModePopup({
  conversationId,
  customer,
  store,
  storeColor,
  channelType,
  subject,
  lastMessageAt,
  waitingSince,
  run,
  prevId,
  nextId,
  onNavigate,
  onClose,
  onHide,
  onSnooze,
  onChosen,
  gorgiasUrl,
  onCloseCase,
  onSpam,
  onRelayDraft,
  shopify,
  linked,
  to,
  customerLang,
  onSent,
}: {
  conversationId: string;
  customer: string;
  store: string | null;
  storeColor: string | null;
  channelType: ChannelType;
  subject: string | null;
  lastMessageAt: string;
  waitingSince: string | null;
  /** Where this case is in the Кейси mode run. */
  run?: RunInfo | null;
  prevId?: string;
  nextId?: string;
  onNavigate: (id: string) => void;
  /** X / Esc: turns Кейси mode off. */
  onClose: () => void;
  /** An answer was chosen (or a click outside): hide for this case, stay on for the next. */
  onHide: () => void;
  /** Put the case off until `at`; Кейси reminds the agent then. */
  onSnooze?: (at: Date, label: string) => void;
  /** An answer was picked (counts the case as dealt with). */
  onChosen?: () => void;
  /** Opens the ticket in Gorgias (click on the customer's name). */
  gorgiasUrl?: string | null;
  /** Close the case without a reply. */
  onCloseCase?: () => void;
  /** Mark it as spam (in Gorgias too). */
  onSpam?: () => void;
  /** A notice about a customer who has their own case: write the reply there. */
  onRelayDraft?: (targetId: string, instructions: string) => void;
  /** The customer's Shopify orders (rendered on the server), for the left panel. */
  shopify?: React.ReactNode;
  /** The same person under another profile, or an order under another email (linked by Кейси). */
  linked?: LinkedIdentity;
  /** Who the reply goes to, and the customer's language (the reply is translated into it). */
  to: string;
  customerLang: string | null;
  /** The reply was sent from Кейси mode: on to the next case. */
  onSent: () => void;
}) {
  const [notSpam, setNotSpam] = useState(false);
  const nowMs = useNow();
  const ordersFound = useOrdersFound(conversationId);
  /** The left column: the conversation, or the customer's orders. */
  const [leftPick, setLeftPick] = useState<"thread" | "shop" | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  const [attempt, setAttempt] = useState(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /** The answer being written in Кейси mode (the options make way for the reply). */
  const [writing, setWriting] = useState<{ label: string; instructions: string } | null>(null);

  useEffect(() => {
    let alive = true;
    caseyMode(conversationId).then((r) => {
      if (!alive) return;
      if (r.ok) setData({ insight: r.insight, options: r.options, past: r.past, relay: r.relay });
      else setError(r.error);
    });
    return () => {
      alive = false;
    };
  }, [conversationId, attempt]);

  const choose = useCallback(
    (instructions: string, label: string, isCustom: boolean, action: CaseyOption["action"] = "reply") => {
      void caseyChose(conversationId, label, isCustom);
      // Some answers are actions, not replies.
      if (action === "close" && onCloseCase) return onCloseCase();
      if (action === "spam" && onSpam) return onSpam();
      // A platform notice: the reply goes to the customer, in their own case.
      if (data?.relay?.targetId && onRelayDraft) {
        toast(`Пиша на клиента в неговия кейс: ${label}`, { duration: 2200 });
        onChosen?.();
        return onRelayDraft(
          data.relay.targetId,
          `Контекст: клиентът се е оплакал и чрез Shopify (известие): „${data.insight.summary}“. Отговори му тук, в неговия разговор, и вземи предвид оплакването.\n${instructions}`,
        );
      }
      // The reply is written right here, in Кейси mode.
      if (isCustom) toast("Кейси запомни как искаш да стане ✍️", { duration: 2000 });
      setWriting({ label, instructions });
    },
    [conversationId, onChosen, onCloseCase, onSpam, onRelayDraft, data],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A photo opened over Кейси handles its own keys (Esc closes the photo, ← → flip through).
      if (e.target instanceof Element && e.target.closest('[data-slot="dialog-content"]')) return;
      const typing = e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement;
      // While Кейси is up, the inbox's own shortcuts (e = close, s = star, j/k…) must not fire behind it.
      e.stopImmediatePropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        // While writing, Esc goes back to the options; otherwise it leaves Кейси mode.
        if (writing) return setWriting(null);
        return onClose();
      }
      if (typing || writing) return;
      if (e.key === "ArrowLeft" && prevId) onNavigate(prevId);
      else if (e.key === "ArrowRight" && nextId) onNavigate(nextId);
      else if (data && ["1", "2", "3"].includes(e.key)) {
        const o = data.options[Number(e.key) - 1];
        if (o) choose(o.instructions, o.title, false, o.action);
      } else if (e.key === "4" || e.key.toLowerCase() === "n") {
        e.preventDefault();
        inputRef.current?.focus();
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [prevId, nextId, onNavigate, onClose, data, choose, writing]);

  const mood: Mood = data?.insight.mood ?? "neutral";
  const spam = !!data?.insight.spam && !notSpam;
  const theme = spam ? SPAM_THEME : THEME[mood];
  const intent = data?.insight.intent ?? "other";

  const left: "thread" | "shop" = leftPick ?? "thread";
  const pct = run ? Math.round((run.done / Math.max(1, run.total)) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#0f0b1f] text-white"
      role="dialog"
      aria-modal
      aria-label="Кейси мод"
      style={{ animation: "casey-fade 0.25s ease-out both" }}
    >
      {/* The background fades into the customer's mood */}
      {(Object.keys(MOOD_BG) as (keyof typeof MOOD_BG)[]).map((k) => (
        <div
          key={k}
          aria-hidden
          className="pointer-events-none absolute inset-0 transition-opacity duration-1000 ease-out"
          style={{ background: MOOD_BG[k], opacity: (spam ? "spam" : mood) === k ? 1 : 0 }}
        />
      ))}
      {/* Top bar: who, where in the run, and the way out */}
      <div className="relative flex shrink-0 items-center gap-3 px-6 pt-4 pb-3">
        <span className="text-[15px] font-semibold tracking-tight">Кейси мод</span>
        <span className="flex min-w-0 items-center gap-2 text-[13px] text-white/70">
          <ChannelBadge type={channelType} />
          {gorgiasUrl ? (
            <a href={gorgiasUrl} target="_blank" rel="noreferrer" title="Отвори кейса в Gorgias" className="group/name inline-flex min-w-0 items-center gap-1 font-semibold text-white hover:text-violet-200">
              <span className="truncate">{customer}</span>
              <ExternalLink className="size-3 shrink-0 opacity-60 group-hover/name:opacity-100" />
            </a>
          ) : (
            <span className="truncate font-semibold text-white">{customer}</span>
          )}
          {store && (
            <>
              <span className="size-1.5 shrink-0 rounded-full" style={{ background: storeColor ?? "#a1a1aa" }} />
              <span className="truncate">{store}</span>
            </>
          )}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {run && <RunCounter run={run} />}
          <button type="button" onClick={onClose} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] text-white/75 hover:bg-white/10 hover:text-white" title="Изключи Кейси мод (Esc)">
            <X className="size-4" /> Изход <kbd className="rounded bg-white/10 px-1 text-[10.5px]">Esc</kbd>
          </button>
        </div>
      </div>
      {run && (
        <div className="relative mx-6 h-1 shrink-0 overflow-hidden rounded-full bg-white/10" title={`${run.done} от ${run.total} готови`}>
          <div className="h-full rounded-full bg-gradient-to-r from-violet-400 via-fuchsia-400 to-amber-300 transition-[width] duration-700" style={{ width: `${Math.max(2, pct)}%` }} />
        </div>
      )}

      {/* Кейси says what the case is about */}
      <div key={`say-${conversationId}`} className="relative flex shrink-0 items-center gap-4 px-6 pt-4 pb-3" style={{ animation: "casey-pop 0.45s cubic-bezier(.2,.9,.25,1.1) both" }}>
        <div className="relative h-[120px] w-[110px] shrink-0">
          {data && <Particles mood={mood} particle={spam ? SPAM_THEME.particle : undefined} />}
          <Robot mood={data || error ? "idle" : "thinking"} emotion={spam ? "suspicious" : mood} className="absolute inset-x-0 bottom-0 mx-auto w-24" />
          {data && (
            <div key={spam ? "spam" : intent} className="absolute -top-1 -right-6 origin-bottom-left scale-[0.6]" style={{ animation: "casey-pop 0.5s ease-out 0.35s both" }}>
              {spam ? <SpamScene /> : <Scene intent={intent} />}
            </div>
          )}
        </div>
        <div className="relative min-w-0 flex-1 rounded-2xl bg-white/[0.07] px-5 py-4 text-white shadow-xl ring-1 ring-white/15 backdrop-blur-md">
          <div className="relative space-y-2.5">
            {nowMs > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[11.5px] text-white/75" title={`Писа ${ago(lastMessageAt, nowMs)}`}>
                  <Mail className="size-3" /> {clockTime(lastMessageAt, nowMs)}
                </span>
                {waitingSince && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[11.5px] text-white/75",
                      nowMs - new Date(waitingSince).getTime() > 24 * 3_600_000
                        ? "bg-red-500/25! font-semibold text-red-200!"
                        : nowMs - new Date(waitingSince).getTime() > 6 * 3_600_000
                          ? "bg-amber-400/20! font-medium text-amber-200!"
                          : "",
                    )}
                  >
                    <Hourglass className="size-3" /> чака {waitFor(waitingSince, nowMs)}
                  </span>
                )}
                {data && data.insight.unanswered >= 2 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-0.5 text-[11.5px] font-semibold text-white" title="Съобщения от клиента след последния ни отговор">
                    <MessagesSquare className="size-3" /> писа {data.insight.unanswered} пъти без отговор
                  </span>
                )}
                {data && data.past.length > 0 && <PastChip past={data.past} nowMs={nowMs} />}
                {linked && (linked.profiles.length > 0 || linked.ties.length > 0) && <LinkedChip linked={linked} onNavigate={onNavigate} />}
              </div>
            )}
            {data ? (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={cn("rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-white", theme.chip)}>
                    {spam ? "🕵️" : MOOD_META[mood].emoji} {theme.line}
                  </span>
                  <span className="text-[12px] text-white/60">
                    · {INTENT_META[intent].emoji} {INTENT_META[intent].label}
                  </span>
                  {data.insight.urgency >= 4 && (
                    <span className="text-[12px] font-semibold text-red-300" title={`Спешност ${data.insight.urgency} от 5`}>
                      · спешно
                    </span>
                  )}
                </div>
                <div title={subject ? `Тема: „${subject}“` : undefined}>
                  <Summary text={data.insight.summary} />
                </div>
                {data.relay && (
                  <div className="flex items-start gap-2 rounded-xl bg-sky-400/10 px-3 py-2 text-[12.5px] text-sky-100 ring-1 ring-sky-400/25">
                    <Forward className="mt-0.5 size-4 shrink-0 text-sky-300" />
                    <span>
                      Това е известие от платформа{data.relay.emails.length ? <> за <b>{data.relay.emails.join(", ")}</b></> : null}.{" "}
                      {data.relay.targetId ? (
                        <>
                          Ще пиша на клиента в <b>неговия кейс</b>
                          {data.relay.targetSubject ? <> „{data.relay.targetSubject}“</> : null}, не на Shopify.{" "}
                          <button type="button" onClick={() => onNavigate(data.relay!.targetId!)} className="font-semibold text-sky-200 underline-offset-2 hover:underline">
                            Отвори го →
                          </button>
                        </>
                      ) : (
                        <>Клиентът няма кейс при нас, а отговор тук отива към Shopify, не към него. Трябва нов имейл до клиента.</>
                      )}
                    </span>
                  </div>
                )}
                {spam && (
                  <div className="space-y-2 rounded-xl bg-black/40 px-3 py-2.5 ring-1 ring-white/10 text-[12.5px] text-white shadow-md" style={{ animation: "card-in 0.4s ease-out both" }}>
                    <div className="flex items-start gap-1.5">
                      <ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-300" />
                      <span>
                        <b>Мисля, че е спам.</b> {data.insight.spamReason}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pl-5">
                      {onSpam && (
                        <button type="button" onClick={onSpam} className="rounded-full bg-amber-400 px-2.5 py-1 text-[11.5px] font-semibold text-zinc-900 hover:bg-amber-300">
                          🚫 Маркирай като спам
                        </button>
                      )}
                      {onCloseCase && (
                        <button type="button" onClick={onCloseCase} className="rounded-full bg-white/10 px-2.5 py-1 text-[11.5px] font-medium hover:bg-white/20">
                          Само затвори
                        </button>
                      )}
                      <button type="button" onClick={() => setNotSpam(true)} className="rounded-full px-2.5 py-1 text-[11.5px] font-medium text-white/70 hover:bg-white/10 hover:text-white">
                        Не е спам
                      </button>
                    </div>
                  </div>
                )}
                {data.insight.warning && (
                  <div className="flex items-start gap-1.5 rounded-xl bg-amber-400/10 px-3 py-2 text-[12.5px] text-amber-100 ring-1 ring-amber-400/25">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    <span>{data.insight.warning}</span>
                  </div>
                )}
              </>
            ) : error ? (
              <div className="space-y-2">
                <p className="rounded-xl bg-red-500/15 px-3 py-2 text-[13px] text-red-200">{error}</p>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setAttempt((a) => a + 1);
                  }}
                  className="text-[12.5px] font-medium text-violet-300 hover:underline"
                >
                  Опитай пак
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-[15px] text-white/70">Чета имейла и мисля как да отговорим…</p>
                {[90, 100, 70].map((w) => (
                  <div
                    key={w}
                    className="h-3.5 rounded-full bg-[linear-gradient(90deg,rgba(255,255,255,.06)_25%,rgba(167,139,250,.28)_50%,rgba(255,255,255,.06)_75%)] bg-[length:200%_100%]"
                    style={{ width: `${w}%`, animation: "shimmer 1.4s linear infinite" }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* The conversation (or the orders) on the left, the answer on the right */}
      <div className="relative grid min-h-0 flex-1 gap-4 px-6 pb-3 lg:grid-cols-[minmax(340px,1fr)_minmax(0,1.4fr)]">
        <div className="hidden min-h-0 flex-col gap-2 lg:flex">
          <div className="flex shrink-0 gap-1 text-[12.5px]">
            {(["thread", "shop"] as const)
              .filter((t) => t === "thread" || shopify)
              .map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setLeftPick(t)}
                  className={cn("inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 transition", left === t ? "bg-white/15 font-medium text-white" : "text-white/60 hover:bg-white/10 hover:text-white")}
                >
                  {t === "thread" ? <MessagesSquare className="size-3.5" /> : <ShoppingBag className="size-3.5" />}
                  {t === "thread" ? "Разговорът" : "Поръчки в Shopify"}
                  {t === "shop" && (ordersFound ?? 0) > 0 && <span className="rounded-full bg-emerald-400/20 px-1.5 text-[10.5px] text-emerald-200 tabular-nums">{ordersFound}</span>}
                </button>
              ))}
          </div>
          <div className="min-h-0 flex-1">
            {left === "shop" && shopify ? (
              <CaseyShopifyPanel embedded onClose={() => setLeftPick("thread")}>
                {shopify}
              </CaseyShopifyPanel>
            ) : (
              <CaseyThreadPanel embedded conversationId={conversationId} channelType={channelType} onClose={() => undefined} />
            )}
          </div>
        </div>

        <div key={conversationId} className="relative min-h-0 overflow-y-auto rounded-2xl bg-white/[0.05] text-white shadow-2xl ring-1 ring-white/10 backdrop-blur-md" style={{ animation: "casey-pop 0.5s cubic-bezier(.2,.9,.25,1.1) both" }}>
        {/* options, or the reply being written */}
        {writing ? (
          <div className="relative px-6 py-5">
            <CaseyReply
              conversationId={conversationId}
              label={writing.label}
              instructions={writing.instructions}
              to={to}
              customerLang={customerLang}
              onBack={() => setWriting(null)}
              onSent={() => {
                onChosen?.();
                onSent();
              }}
              onOpenInComposer={(text) => {
                onChosen?.();
                fillComposer(conversationId, text);
                onHide();
              }}
            />
          </div>
        ) : (
        <div className="relative space-y-3 px-6 py-5">
          <h3 className="text-[13px] font-semibold text-white">Как да отговорим?</h3>
          <div className="grid gap-2.5 md:grid-cols-3">
            {data
              ? data.options.map((o, i) => (
                  <button
                    key={o.title}
                    type="button"
                    onClick={() => choose(o.instructions, o.title, false, o.action)}
                    className={cn(
                      "group relative flex flex-col gap-1.5 rounded-2xl bg-white/[0.06] p-3.5 text-left ring-1 transition hover:-translate-y-0.5 hover:bg-white/[0.1] hover:shadow-lg",
                      o.recommended ? "bg-violet-500/[0.16] outline-2 outline-violet-400/90" : "ring-white/10 hover:ring-white/25",
                    )}
                    style={{
                      animation: `card-in 0.4s cubic-bezier(.2,.8,.2,1) ${0.15 + i * 0.08}s both${o.recommended ? ", rec-glow 2.2s ease-in-out 0.8s infinite" : ""}`,
                    }}
                  >
                    {o.recommended && (
                      <span className="absolute -top-2.5 left-3 inline-flex items-center gap-1 rounded-full bg-violet-600 px-2 py-0.5 text-[10.5px] font-semibold text-white shadow-sm">
                        <Check className="size-3" /> Препоръчано
                      </span>
                    )}
                    <div className="flex items-start gap-2">
                      <span className="mt-px text-[12px] font-semibold text-white/40 tabular-nums">{i + 1}</span>
                      <span className="text-[13.5px] leading-snug font-semibold text-white">{o.title}</span>
                    </div>
                    <div className="line-clamp-3 pl-[1.1rem] text-[12px] leading-snug text-white/60">{o.detail}</div>
                    <span className="mt-auto inline-flex items-center gap-1 pt-1 pl-[1.1rem] text-[11.5px] font-medium text-violet-300 opacity-0 transition group-hover:opacity-100">
                      {o.action === "close" ? (
                        <>
                          <Check className="size-3" /> Затвори кейса
                        </>
                      ) : o.action === "spam" ? (
                        <>🚫 Маркирай като спам</>
                      ) : (
                        <>
                          <Wand2 className="size-3" /> Напиши отговора
                        </>
                      )}
                    </span>
                  </button>
                ))
              : [0, 1, 2].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-white/[0.06] ring-1 ring-white/10" />)}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (custom.trim()) choose(custom.trim(), custom.trim(), true);
            }}
            className="flex items-end gap-2 rounded-2xl bg-white/[0.06] p-2 ring-1 ring-white/10 focus-within:ring-2 focus-within:ring-violet-400/60"
          >
            <textarea
              ref={inputRef}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (custom.trim()) choose(custom.trim(), custom.trim(), true);
                }
              }}
              rows={1}
              placeholder="Или напиши какво трябва да стане… (4)"
              className="max-h-28 min-h-8 flex-1 resize-none bg-transparent px-2 py-1.5 text-[13px] text-white outline-none placeholder:text-white/40 [field-sizing:content]"
            />
            <button
              type="submit"
              disabled={!custom.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-violet-600 px-3 py-2 text-[12.5px] font-medium text-white transition hover:bg-violet-500 disabled:opacity-40"
            >
              <Wand2 className="size-3.5" /> Напиши
            </button>
          </form>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {onSnooze && <SnoozeRow nowMs={nowMs} onSnooze={onSnooze} />}
            {onCloseCase && (
              <button
                type="button"
                onClick={onCloseCase}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium text-white/70 transition hover:bg-emerald-400/15 hover:text-emerald-200"
                title="Затваря кейса в Gorgias, без да пише на клиента"
              >
                <Check className="size-3.5" /> Затвори без отговор
              </button>
            )}
          </div>
        </div>
        )}
        </div>
      </div>

      {/* Bottom bar: back, where we are, skip */}
      <div className="relative mx-6 mb-4 flex shrink-0 items-center gap-3 rounded-2xl bg-white/[0.06] px-4 py-2.5 text-[13px] ring-1 ring-white/10">
        <button type="button" disabled={!prevId} onClick={() => prevId && onNavigate(prevId)} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-white/80 hover:bg-white/10 disabled:opacity-30">
          <ChevronLeft className="size-4" /> Назад <kbd className="rounded bg-white/10 px-1 text-[10.5px]">←</kbd>
        </button>
        <span className="mx-auto text-center text-white/70">
          {run ? (
            <>
              Кейс <b className="text-white tabular-nums">{run.index + 1}</b> от {run.total} · готови {run.done}
            </>
          ) : null}
          <span className="ml-3 hidden text-[11.5px] text-white/45 md:inline">
            {writing ? "⌘↵ изпрати · Esc обратно към вариантите" : "1–4 избор · Esc изход · Кейси се учи от изборите ти"}
          </span>
        </span>
        <button type="button" disabled={!nextId} onClick={() => nextId && onNavigate(nextId)} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-white/80 hover:bg-white/10 disabled:opacity-30">
          Пропусни <ChevronRight className="size-4" /> <kbd className="rounded bg-white/10 px-1 text-[10.5px]">→</kbd>
        </button>
      </div>
    </div>
  );
}

export function NavArrow({ side, disabled, onClick, inline = false }: { side: "left" | "right"; disabled: boolean; onClick: () => void; inline?: boolean }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={side === "left" ? "Предишен кейс (←)" : "Следващ кейс (→)"}
      className={cn(
        "z-10 flex size-12 items-center justify-center rounded-full bg-white/90 text-zinc-800 shadow-xl ring-1 ring-black/5 backdrop-blur transition hover:scale-110 disabled:pointer-events-none disabled:opacity-30",
        !inline && "absolute top-1/2 -translate-y-1/2",
        !inline && (side === "left" ? "left-3 md:left-6" : "right-3 md:right-6"),
      )}
    >
      <Icon className="size-6" />
    </button>
  );
}

/* ───────────── Switch + host ───────────── */

/** "Повикай Кейси", in Кейси's card: her dark screen, for this case only. Runs over many cases start from the home page. */
export function CallCaseyButton({ conversationId, onCalled }: { conversationId: string; onCalled?: () => void }) {
  return (
    <button
      type="button"
      onClick={() => {
        callCasey(conversationId);
        onCalled?.();
      }}
      title="Кейси отваря този кейс на цял екран: резюме и 3 опции за отговор"
      className="group inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 px-2.5 text-[11px] font-semibold text-white shadow-sm shadow-violet-500/30 transition hover:shadow-md hover:shadow-violet-500/40"
    >
      <Sparkles className="size-3 transition-transform duration-500 group-hover:rotate-12" />
      Повикай Кейси
    </button>
  );
}

export type RunInfo = {
  index: number;
  total: number;
  done: number;
  /** This store's place in the run (store order only). */
  store?: { name: string; color: string | null; index: number; total: number } | null;
  /** The plan step the case belongs to (plan runs only). */
  step?: { emoji: string; title: string; n: number; steps: number; index: number; total: number } | null;
};

function RunCounter({ run }: { run: RunInfo }) {
  return (
    <div className="flex items-center gap-1.5 text-[11.5px]">
      {run.step && (
        <span
          className="hidden items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 font-medium text-violet-800 ring-1 ring-violet-200 md:inline-flex"
          title={`Стъпка ${run.step.n} от ${run.step.steps}: ${run.step.title}`}
        >
          {run.step.emoji} {run.step.n}/{run.step.steps} · {run.step.title} <span className="text-violet-500 tabular-nums">{run.step.index}/{run.step.total}</span>
        </span>
      )}
      {run.store && (
        <span className="hidden items-center gap-1 rounded-full bg-white/80 px-2 py-0.5 text-zinc-600 ring-1 ring-black/5 md:inline-flex" title="Кейс от този магазин">
          <span className="size-1.5 rounded-full" style={{ background: run.store.color ?? "#a1a1aa" }} />
          {run.store.index}/{run.store.total}
        </span>
      )}
      <span className="rounded-full bg-zinc-900 px-2 py-0.5 font-semibold text-white tabular-nums">
        {run.index + 1}
        <span className="font-normal text-white/60">/{run.total}</span>
      </span>
      <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500 px-2 py-0.5 font-semibold text-white tabular-nums" title="Готови в тази игра">
        <Check className="size-3" /> {run.done}
      </span>
    </div>
  );
}

/** Snooze choices, relative to now. */
export function snoozeChoices(nowMs: number) {
  const now = new Date(nowMs);
  const at = (d: number, h: number) => {
    const x = new Date(now);
    x.setDate(x.getDate() + d);
    x.setHours(h, 0, 0, 0);
    return x;
  };
  const list = [
    { label: "След 1 ч", at: new Date(nowMs + 3_600_000) },
    { label: "След 3 ч", at: new Date(nowMs + 3 * 3_600_000) },
  ];
  if (now.getHours() < 17) list.push({ label: "Довечера 18:00", at: at(0, 18) });
  list.push({ label: "Утре 9:00", at: at(1, 9) });
  return list;
}

function SnoozeRow({ nowMs, onSnooze }: { nowMs: number; onSnooze: (at: Date, label: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="inline-flex items-center gap-1 text-[11.5px] text-white/55" title="Отложи кейса и ми напомни">
        <AlarmClock className="size-3.5" /> Отложи:
      </span>
      {snoozeChoices(nowMs).map((c) => (
        <button
          key={c.label}
          type="button"
          onClick={() => onSnooze(c.at, c.label)}
          className="rounded-full px-2 py-1 text-[11.5px] font-medium text-white/70 transition hover:bg-amber-400/15 hover:text-amber-200"
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}
