"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUp, Bot, RefreshCw, Sparkles } from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { askCaseyAbout, caseyInsight } from "@/app/(app)/assistant/actions";
import { INTENT_META, MOOD_META } from "@/lib/assistant/labels";
import type { CaseInsight } from "@/lib/ai/assistant";
import { cn } from "@/lib/utils";
import { Robot } from "./robot";
import { CallCaseyButton } from "./casey-mode";
import { askComposerForDraft } from "./casey-events";

/* The side panel only shows on wide screens (2xl); below that Кейси floats over the conversation. */
const WIDE = "(min-width: 1536px)";
function subscribeWide(cb: () => void) {
  const m = window.matchMedia(WIDE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}
export function useWide() {
  return useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => true);
}

type Chat = { role: "user" | "assistant"; content: string };
const SUGGESTIONS = ["Какво иска клиентът?", "Какво е станало с поръчката?", "Напиши ми учтив отговор"];

/** Кейси inside a conversation: what the case is about, what to watch out for, the next step, and a chat. */
export function CaseyCard({
  conversationId,
  aiEnabled,
  compact,
  onDraft,
  onModeOn,
}: {
  conversationId: string;
  aiEnabled: boolean;
  compact?: boolean;
  onDraft?: () => void;
  /** Кейси was called to this case (the sheet closes so her screen shows). */
  onModeOn?: () => void;
}) {
  const [insight, setInsight] = useState<CaseInsight | null>(null);
  const [loading, setLoading] = useState(aiEnabled);
  const [error, setError] = useState<string | null>(null);
  const [chat, setChat] = useState<Chat[]>([]);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aiEnabled) return;
    let alive = true;
    caseyInsight(conversationId).then((r) => {
      if (!alive) return;
      setLoading(false);
      if (!r.ok) return setError(r.error);
      setError(null);
      setInsight(r.insight);
    });
    return () => {
      alive = false;
    };
  }, [conversationId, aiEnabled, attempt]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [chat.length, asking]);

  const ask = async (q: string) => {
    const text = q.trim();
    if (!text || asking) return;
    const next: Chat[] = [...chat, { role: "user", content: text }];
    setChat(next);
    setQuestion("");
    setAsking(true);
    const r = await askCaseyAbout(conversationId, next);
    setAsking(false);
    setChat((c) => [...c, { role: "assistant", content: r.ok ? r.text : `Ох, не стана: ${r.error}` }]);
  };

  const mood = asking || loading ? "thinking" : "idle";

  if (!aiEnabled)
    return (
      <div className={cn("flex items-center gap-3", !compact && "border-b px-4 py-4")}>
        <Robot mood="idle" className="w-10 shrink-0" />
        <p className="text-[12.5px] text-muted-foreground">
          Свържи Claude в{" "}
          <Link href="/settings/integrations" className="font-medium text-indigo-600 hover:underline">
            Интеграции
          </Link>
          , за да ти помагам с кейсовете.
        </p>
      </div>
    );

  return (
    <div className={cn("space-y-3", !compact && "border-b bg-gradient-to-b from-indigo-50/70 to-transparent px-4 py-4")}>
      <div className={cn("flex items-center gap-2", compact && "pr-8")}>
        <Robot mood={mood} className="w-9 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold">Кейси</div>
          <div className="text-[11px] text-muted-foreground">{loading ? "Чета разговора…" : asking ? "Мисля…" : "AI асистент"}</div>
        </div>
        <CallCaseyButton conversationId={conversationId} onCalled={onModeOn} />
        {!loading && (
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setAttempt((a) => a + 1);
            }}
            className="rounded-md p-1 text-muted-foreground hover:bg-white hover:text-foreground"
            aria-label="Прегледай пак"
            title="Прегледай пак"
          >
            <RefreshCw className="size-3.5" />
          </button>
        )}
      </div>

      {loading ? (
        <div className="space-y-2">
          {[85, 100, 60].map((w) => (
            <div
              key={w}
              className="h-3 rounded-full bg-[linear-gradient(90deg,#eef2ff_25%,#e0e7ff_50%,#eef2ff_75%)] bg-[length:200%_100%]"
              style={{ width: `${w}%`, animation: "shimmer 1.4s linear infinite" }}
            />
          ))}
        </div>
      ) : error ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-800">{error}</p>
      ) : insight ? (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium ring-1", INTENT_META[insight.intent].tint)}>
              {INTENT_META[insight.intent].emoji} {INTENT_META[insight.intent].label}
            </span>
            {insight.mood !== "neutral" && (
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", MOOD_META[insight.mood].cls)}>
                {MOOD_META[insight.mood].emoji} {MOOD_META[insight.mood].label}
              </span>
            )}
            <span className="ml-auto flex items-center gap-0.5" title={`Спешност ${insight.urgency} от 5`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <span key={n} className={cn("h-1.5 w-2.5 rounded-full", n <= insight.urgency ? (insight.urgency >= 4 ? "bg-red-500" : "bg-indigo-500") : "bg-zinc-200")} />
              ))}
            </span>
          </div>
          <p className="text-[13px] leading-snug text-zinc-800">{insight.summary}</p>
          {insight.spam && (
            <div className="rounded-lg bg-zinc-900 px-2.5 py-2 text-[12px] text-white">
              🕵️ <b>Май е спам.</b> {insight.spamReason}
            </div>
          )}
          {insight.warning && (
            <div className="flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-2 text-[12px] text-amber-900 ring-1 ring-amber-200">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>{insight.warning}</span>
            </div>
          )}
          <div className="rounded-xl bg-violet-50 p-2.5 ring-1 ring-violet-100">
            <div className="flex items-start gap-1.5 text-[12.5px] text-violet-900">
              <Sparkles className="mt-0.5 size-3.5 shrink-0" />
              <span>{insight.nextStep}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                askComposerForDraft(conversationId, `Следвай тази стъпка: ${insight.nextStep}`);
                onDraft?.();
              }}
              className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-[12px] font-medium text-white shadow-sm transition hover:bg-violet-700"
            >
              <Sparkles className="size-3.5" /> Напиши отговора
            </button>
          </div>
        </div>
      ) : (
        <p className="text-[12px] text-muted-foreground">Няма какво да анализирам тук.</p>
      )}

      {/* Chat */}
      <div className="space-y-2 pt-1">
        {chat.length > 0 && (
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Чат с Кейси</span>
            <button type="button" onClick={() => setChat([])} className="text-[11px] text-muted-foreground hover:text-foreground">
              Изчисти
            </button>
          </div>
        )}
        <div className="space-y-2">
          {chat.map((m, i) => (
            <div
              key={i}
              className={cn(
                "w-fit max-w-[92%] rounded-2xl px-3 py-2 text-[12.5px] leading-relaxed whitespace-pre-wrap",
                m.role === "user" ? "ml-auto rounded-br-sm bg-zinc-900 text-white" : "rounded-bl-sm bg-white text-zinc-800 shadow-xs ring-1 ring-zinc-200",
              )}
              style={{ animation: "card-in 0.3s ease-out both" }}
            >
              {m.content}
            </div>
          ))}
          {asking && (
            <div className="flex w-fit items-center gap-1 rounded-2xl rounded-bl-sm bg-white px-3 py-2.5 shadow-xs ring-1 ring-zinc-200">
              {[0, 1, 2].map((i) => (
                <span key={i} className="size-1.5 rounded-full bg-indigo-400" style={{ animation: `robot-dot 1s ease-in-out ${i * 0.15}s infinite` }} />
              ))}
            </div>
          )}
          <div ref={endRef} />
        </div>
        {chat.length === 0 && (
          <div className="flex flex-wrap gap-1">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void ask(s)}
                className="rounded-full bg-white px-2.5 py-1 text-[11.5px] text-zinc-700 ring-1 ring-zinc-200 transition hover:bg-indigo-50 hover:text-indigo-700 hover:ring-indigo-200"
              >
                {s}
              </button>
            ))}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(question);
          }}
          className="flex items-end gap-1.5 rounded-xl bg-white p-1.5 ring-1 ring-zinc-200 focus-within:ring-indigo-300"
        >
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void ask(question);
              }
            }}
            rows={1}
            placeholder="Питай Кейси за този кейс…"
            className="max-h-28 min-h-7 flex-1 resize-none bg-transparent px-1.5 py-1 text-[12.5px] outline-none placeholder:text-muted-foreground [field-sizing:content]"
          />
          <button
            type="submit"
            disabled={!question.trim() || asking}
            className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-white transition hover:bg-indigo-700 disabled:opacity-40"
            aria-label="Питай"
          >
            <ArrowUp className="size-4" />
          </button>
        </form>
      </div>
    </div>
  );
}

/** In the side panel, only on wide screens. */
export function CaseyPanelSlot({ conversationId, aiEnabled }: { conversationId: string; aiEnabled: boolean }) {
  const wide = useWide();
  if (!wide) return null;
  return <CaseyCard key={conversationId} conversationId={conversationId} aiEnabled={aiEnabled} />;
}

/** Below 2xl there's no side panel: a robot button in the conversation header opens Кейси in a sheet. */
export function CaseyHeaderButton({ conversationId, aiEnabled }: { conversationId: string; aiEnabled: boolean }) {
  const wide = useWide();
  const [open, setOpen] = useState(false);
  if (wide) return null;
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          className="flex size-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/30 transition hover:scale-105"
          aria-label="Кейси"
          title="Кейси – AI асистент"
        >
          <Bot className="size-4" />
        </button>
      </SheetTrigger>
      <SheetContent side="right" className="w-[360px] gap-0 overflow-y-auto bg-gradient-to-b from-indigo-50 to-white p-4 sm:max-w-[360px]">
        <SheetTitle className="sr-only">Кейси</SheetTitle>
        <CaseyCard key={conversationId} conversationId={conversationId} aiEnabled={aiEnabled} compact onDraft={() => setOpen(false)} onModeOn={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
