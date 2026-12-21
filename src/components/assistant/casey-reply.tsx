"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Languages, PenLine, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";
import { aiDraft, translateDraft } from "@/app/(app)/inbox/actions";
import { queueSend } from "@/components/inbox/undo-send";
import { cn } from "@/lib/utils";

const langName = (() => {
  let names: Intl.DisplayNames | null = null;
  return (code: string) => {
    names ??= new Intl.DisplayNames(["bg"], { type: "language" });
    try {
      return names.of(code) ?? code;
    } catch {
      return code;
    }
  };
})();

type Stage = "writing" | "ready" | "sending" | "sent";

/**
 * The reply, written and sent without leaving Кейси mode: Кейси writes the draft (in Bulgarian), translates
 * it into the customer's language, the agent edits either and sends. Sending waits the undo window as usual.
 */
export function CaseyReply({
  conversationId,
  label,
  instructions,
  to,
  customerLang,
  onBack,
  onSent,
  onOpenInComposer,
}: {
  conversationId: string;
  /** The option the agent picked (or their own words). */
  label: string;
  instructions: string;
  to: string;
  customerLang: string | null;
  onBack: () => void;
  /** After sending: on to the next case. */
  onSent: () => void;
  /** Edit in the full composer instead (hides Кейси for this case). */
  onOpenInComposer: (text: string) => void;
}) {
  const target = customerLang && customerLang !== "bg" ? customerLang : null;
  const [stage, setStage] = useState<Stage>("writing");
  const [bg, setBg] = useState("");
  /** The translation and the Bulgarian text it was made from (stale once the Bulgarian changes). */
  const [tr, setTr] = useState<{ text: string; from: string } | null>(null);
  const [translating, setTranslating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const bgRef = useRef<HTMLTextAreaElement>(null);
  const trRef = useRef<HTMLTextAreaElement>(null);

  const translate = async (text: string) => {
    if (!target || !text.trim()) return null;
    setTranslating(true);
    const r = await translateDraft(text, target);
    setTranslating(false);
    if (!r.ok) {
      toast.error(`Преводът не стана: ${r.error}`);
      return null;
    }
    const t = { text: r.text, from: text };
    setTr(t);
    return t;
  };

  useEffect(() => {
    let alive = true;
    aiDraft(conversationId, instructions).then(async (r) => {
      if (!alive) return;
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setBg(r.text);
      setStage("ready");
      setTimeout(() => bgRef.current?.focus(), 50);
      if (target) {
        setTranslating(true);
        const t = await translateDraft(r.text, target);
        if (!alive) return;
        setTranslating(false);
        if (t.ok) setTr({ text: t.text, from: r.text });
      }
    });
    return () => {
      alive = false;
    };
  }, [conversationId, instructions, target, attempt]);

  // Both boxes grow with their text.
  useLayoutEffect(() => {
    for (const el of [bgRef.current, trRef.current]) {
      if (!el) continue;
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight + 2}px`;
    }
  }, [bg, tr, stage]);

  const stale = !!target && !!tr && tr.from !== bg;

  const send = async (close: boolean) => {
    if (stage !== "ready" || !bg.trim()) return;
    let body = bg;
    if (target) {
      // The customer gets their language: translate first if the Bulgarian changed since.
      const t = tr && tr.from === bg ? tr : await translate(bg);
      if (!t) return;
      body = t.text;
    }
    setStage("sending");
    queueSend({ conversationId, body, close, to });
    // A moment for the paper plane, then the next case.
    setTimeout(() => setStage("sent"), 450);
    setTimeout(onSent, 1100);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void send(!e.shiftKey);
    }
  };

  if (stage === "sending" || stage === "sent") {
    return (
      <div className="relative flex h-56 flex-col items-center justify-center gap-2 overflow-hidden" style={{ animation: "card-in 0.3s ease-out both" }}>
        <Send className="size-10 text-violet-300" style={{ animation: "reply-fly 0.9s cubic-bezier(.5,0,.75,0) both" }} />
        <div className="text-[15px] font-semibold text-white" style={{ animation: "casey-fade 0.3s ease-out 0.35s both" }}>
          <Check className="mr-1 inline size-4 text-emerald-300" />
          Изпраща се до {to}
        </div>
        <div className="text-[12px] text-white/60" style={{ animation: "casey-fade 0.3s ease-out 0.5s both" }}>
          Можеш да го върнеш от бутона долу вляво. Следващият кейс идва…
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3" style={{ animation: "card-in 0.35s cubic-bezier(.2,.8,.2,1) both" }}>
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] font-medium text-white/60 hover:bg-white/10 hover:text-white">
          <ArrowLeft className="size-3.5" /> Вариантите
        </button>
        <h3 className="min-w-0 truncate text-[13px] font-semibold text-white">
          <PenLine className="mr-1 inline size-3.5 text-violet-300" />
          {label}
        </h3>
        <span className="ml-auto shrink-0 truncate text-[11.5px] text-white/45">до {to}</span>
      </div>

      {error ? (
        <div className="space-y-2 rounded-2xl bg-red-500/15 p-3 text-[13px] text-red-200 ring-1 ring-red-400/30">
          <p>Не успях да напиша отговора: {error}</p>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setAttempt((a) => a + 1);
            }}
            className="text-[12.5px] font-semibold text-red-300 hover:underline"
          >
            Опитай пак
          </button>
        </div>
      ) : stage === "writing" ? (
        <div className="space-y-2.5 rounded-2xl bg-white/[0.06] p-4 ring-1 ring-violet-400/30">
          <div className="flex items-center gap-2 text-[13px] font-medium text-violet-300">
            <span className="flex gap-1">
              {[0, 1, 2].map((i) => (
                <span key={i} className="size-1.5 rounded-full bg-violet-500" style={{ animation: `reply-dot 1s ease-in-out ${i * 0.15}s infinite` }} />
              ))}
            </span>
            Кейси пише отговора{target ? `, после го превежда на ${langName(target)}` : ""}…
          </div>
          {[95, 100, 88, 60].map((w, i) => (
            <div
              key={i}
              className="h-3 rounded-full bg-[linear-gradient(90deg,rgba(255,255,255,.06)_25%,rgba(167,139,250,.28)_50%,rgba(255,255,255,.06)_75%)] bg-[length:200%_100%]"
              style={{ width: `${w}%`, animation: "shimmer 1.4s linear infinite" }}
            />
          ))}
        </div>
      ) : (
        <div className={cn("grid gap-2.5", target && "md:grid-cols-2")}>
          <label className="block rounded-2xl bg-white/[0.06] p-3 ring-1 ring-white/10 focus-within:ring-2 focus-within:ring-violet-400/60" style={{ animation: "card-in 0.35s ease-out both" }}>
            <span className="mb-1 flex items-center gap-1 text-[11px] font-semibold tracking-wide text-white/45 uppercase">
              🇧🇬 На български{target ? " · за теб" : ""}
            </span>
            <textarea
              ref={bgRef}
              value={bg}
              onChange={(e) => setBg(e.target.value)}
              onKeyDown={onKey}
              className="max-h-72 w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-white outline-none"
            />
          </label>
          {target && (
            <label
              className={cn("block rounded-2xl p-3 ring-1 focus-within:ring-2 focus-within:ring-violet-400/60", stale ? "bg-amber-400/10 ring-amber-400/30" : "bg-violet-500/10 ring-violet-400/30")}
              style={{ animation: "card-in 0.35s ease-out 0.08s both" }}
            >
              <span className="mb-1 flex items-center gap-1 text-[11px] font-semibold tracking-wide text-violet-300 uppercase">
                <Languages className="size-3" /> На {langName(target)} · това получава клиентът
              </span>
              {tr ? (
                <textarea
                  ref={trRef}
                  value={tr.text}
                  onChange={(e) => setTr({ text: e.target.value, from: tr.from })}
                  onKeyDown={onKey}
                  className="max-h-72 w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-white outline-none"
                />
              ) : (
                <div className="space-y-2 py-1">
                  {[90, 100, 70].map((w, i) => (
                    <div
                      key={i}
                      className="h-3 rounded-full bg-[linear-gradient(90deg,rgba(255,255,255,.06)_25%,rgba(167,139,250,.28)_50%,rgba(255,255,255,.06)_75%)] bg-[length:200%_100%]"
                      style={{ width: `${w}%`, animation: "shimmer 1.4s linear infinite" }}
                    />
                  ))}
                </div>
              )}
              {stale && (
                <button type="button" onClick={() => void translate(bg)} disabled={translating} className="mt-1.5 text-[11.5px] font-semibold text-amber-200 hover:underline">
                  {translating ? "Превеждам…" : "Промени българския текст · обнови превода"}
                </button>
              )}
            </label>
          )}
        </div>
      )}

      {stage === "ready" && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setTr(null);
              setStage("writing");
              setAttempt((a) => a + 1);
            }}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[12px] font-medium text-white/70 hover:bg-white/10"
            title="Кейси пише нов вариант по същия избор"
          >
            <RefreshCw className="size-3.5" /> Друг вариант
          </button>
          <button
            type="button"
            onClick={() => onOpenInComposer(target && tr && !stale ? tr.text : bg)}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[12px] font-medium text-white/70 hover:bg-white/10"
            title="Продължи в обикновения редактор (бележка, файлове…)"
          >
            <PenLine className="size-3.5" /> В пълния редактор
          </button>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => void send(false)}
              disabled={translating || !bg.trim()}
              className="rounded-xl px-3 py-2 text-[12.5px] font-medium text-white/80 ring-1 ring-white/15 hover:bg-white/10 disabled:opacity-50"
            >
              Само изпрати
            </button>
            <button
              type="button"
              onClick={() => void send(true)}
              disabled={translating || !bg.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-500 px-4 py-2 text-[13px] font-semibold text-white shadow-md shadow-violet-500/25 transition hover:-translate-y-0.5 disabled:opacity-50"
              title="⌘↵"
            >
              <Send className="size-3.5" /> {translating ? "Превеждам…" : "Изпрати и затвори"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
