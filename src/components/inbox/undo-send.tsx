"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Send, Undo2 } from "lucide-react";
import { sendMessage } from "@/app/(app)/inbox/actions";

import { getUndoSeconds } from "@/lib/inbox/send-prefs";

interface Pending {
  id: string;
  conversationId: string;
  body: string;
  close: boolean;
  to: string;
  timer: ReturnType<typeof setTimeout>;
  until: number;
  /** The undo window this reply got, in seconds. */
  seconds: number;
  /** True once the countdown is over and the request is on its way. */
  sending?: boolean;
}

export type PendingSend = Omit<Pending, "timer">;

/**
 * Replies waiting to be sent. Kept outside React so they still go out when you move to another
 * conversation; only closing or reloading the tab cancels them (the browser warns first).
 */
const pending = new Map<string, Pending>();
/** Drafts given back by Undo, picked up by the conversation's reply box. */
const restored = new Map<string, string>();

// A snapshot list for useSyncExternalStore (a new array only when something changes).
let snapshot: PendingSend[] = [];
const listeners = new Set<() => void>();
function changed() {
  snapshot = [...pending.values()].map((p) => ({ id: p.id, conversationId: p.conversationId, body: p.body, close: p.close, to: p.to, until: p.until, seconds: p.seconds, sending: p.sending }));
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const EMPTY: PendingSend[] = [];

/** Replies waiting to go out in this conversation, oldest first. */
export function usePendingSends(conversationId: string) {
  const all = useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);
  return all.filter((p) => p.conversationId === conversationId);
}

/** Seconds left for a pending reply, ticking. */
export function useSecondsLeft(until: number, seconds: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  return { left: Math.max(0, Math.ceil((until - now) / 1000)), progress: seconds ? Math.max(0, Math.min(1, (until - now) / (seconds * 1000))) : 0 };
}
const RESTORE_EVENT = "undo-send:restore";

const warnOnLeave = (e: BeforeUnloadEvent) => {
  e.preventDefault();
};
function syncLeaveWarning() {
  if (pending.size) window.addEventListener("beforeunload", warnOnLeave);
  else window.removeEventListener("beforeunload", warnOnLeave);
}

export function hasPendingSend(conversationId: string) {
  return [...pending.values()].some((p) => p.conversationId === conversationId);
}

/** The draft Undo gave back for this conversation, once. */
export function takeRestoredDraft(conversationId: string) {
  const d = restored.get(conversationId);
  restored.delete(conversationId);
  return d ?? null;
}

/** Calls back when Undo gives a draft back to this conversation while its reply box is open. */
export function onDraftRestored(conversationId: string, fn: (body: string) => void) {
  const h = (e: Event) => {
    const d = (e as CustomEvent<{ conversationId: string }>).detail;
    if (d.conversationId !== conversationId) return;
    const body = takeRestoredDraft(conversationId);
    if (body != null) fn(body);
  };
  window.addEventListener(RESTORE_EVENT, h);
  return () => window.removeEventListener(RESTORE_EVENT, h);
}

function giveBack(p: Pending) {
  restored.set(p.conversationId, p.body);
  window.dispatchEvent(new CustomEvent(RESTORE_EVENT, { detail: { conversationId: p.conversationId } }));
}

export function undoSend(id: string) {
  const p = pending.get(id);
  if (!p || p.sending) return;
  clearTimeout(p.timer);
  pending.delete(id);
  changed();
  syncLeaveWarning();
  toast.dismiss(id);
  giveBack(p);
  toast("Изпращането е отменено", { description: "Текстът е върнат в полето за отговор." });
}

export async function sendNow(id: string) {
  const p = pending.get(id);
  if (!p || p.sending) return;
  clearTimeout(p.timer);
  p.sending = true;
  changed();
  toast.dismiss(id);
  try {
    await sendMessage({ conversationId: p.conversationId, body: p.body, note: false, close: p.close });
    toast.success(p.close ? "Изпратено и затворено" : "Изпратено");
  } catch (e) {
    console.error(e);
    giveBack(p);
    toast.error("Съобщението не се изпрати. Текстът е върнат в полето – опитай пак.");
  } finally {
    pending.delete(id);
    syncLeaveWarning();
    changed();
  }
}

/** Queues a reply: it goes out after the undo window from settings (0 = at once) unless Undo is pressed. */
export function queueSend(input: { conversationId: string; body: string; close: boolean; to: string }) {
  const id = `send-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const seconds = getUndoSeconds();
  const until = Date.now() + seconds * 1000;
  const timer = setTimeout(() => void sendNow(id), seconds * 1000);
  pending.set(id, { id, ...input, timer, until, seconds });
  syncLeaveWarning();
  changed();
  if (!seconds) return;
  toast.custom(() => <UndoToast id={id} until={until} seconds={seconds} to={input.to} close={input.close} />, {
    id,
    duration: Infinity,
    position: "bottom-left",
  });
}

function UndoToast({ id, until, seconds, to, close }: { id: string; until: number; seconds: number; to: string; close: boolean }) {
  const { left, progress } = useSecondsLeft(until, seconds);
  return (
    <div className="relative w-[360px] overflow-hidden rounded-xl bg-zinc-900 text-white shadow-2xl ring-1 ring-black/10">
      <div className="flex items-center gap-3 px-4 py-3">
        <Send className="size-4 shrink-0 text-indigo-300" />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-[13px] font-medium">Изпраща се след {left} сек</div>
          <div className="truncate text-[11.5px] text-zinc-400">
            до {to}
            {close ? " · после се затваря" : ""}
          </div>
        </div>
        <button
          type="button"
          onClick={() => undoSend(id)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[13px] font-semibold text-zinc-900 hover:bg-zinc-200"
        >
          <Undo2 className="size-3.5" /> Undo
        </button>
        <button
          type="button"
          onClick={() => void sendNow(id)}
          className="shrink-0 text-[11.5px] text-zinc-400 hover:text-white hover:underline"
          title="Изпрати веднага"
        >
          Сега
        </button>
      </div>
      <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/10">
        <div className="h-full bg-indigo-400 transition-[width] duration-250 ease-linear" style={{ width: `${progress * 100}%` }} />
      </div>
    </div>
  );
}
