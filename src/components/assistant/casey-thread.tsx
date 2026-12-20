"use client";

import { useEffect, useRef, useState } from "react";
import { Languages, MessagesSquare, Quote, ShoppingBag, X } from "lucide-react";
import type { CaseyThreadMsg } from "@/lib/assistant/casey-thread";
import { cn } from "@/lib/utils";
import { Attachments } from "@/components/inbox/attachments";

const when = (iso: string) =>
  new Date(iso).toLocaleString("bg-BG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The case's conversation, beside Кейси mode: to read it before choosing. */
export function CaseyThreadPanel({ conversationId, closing = false, onClose }: { conversationId: string; closing?: boolean; onClose: () => void }) {
  const [state, setState] = useState<{ id: string; msgs: CaseyThreadMsg[] | null; error?: string }>({ id: conversationId, msgs: null });
  if (state.id !== conversationId) setState({ id: conversationId, msgs: null });
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    fetch(`/api/casey/thread/${conversationId}`)
      .then((r) => r.json() as Promise<{ messages?: CaseyThreadMsg[]; error?: string }>)
      .then((r) => live && setState({ id: conversationId, msgs: r.messages ?? [], error: r.error }))
      .catch(() => live && setState({ id: conversationId, msgs: [], error: "Не успях да заредя разговора." }));
    return () => {
      live = false;
    };
  }, [conversationId]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [state.msgs]);

  return (
    <aside
      className="relative flex h-full w-[min(380px,26vw)] shrink-0 flex-col overflow-hidden rounded-[28px] bg-zinc-50 shadow-2xl ring-1 ring-black/5"
      style={{
        animation: closing ? "thread-out 0.26s cubic-bezier(.4,0,.2,1) both" : "thread-in 0.36s cubic-bezier(.22,1,.36,1) both",
        transformOrigin: "left center",
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2 border-b bg-white px-4 py-3">
        <MessagesSquare className="size-4 text-violet-600" />
        <span className="text-[13px] font-semibold">Разговорът</span>
        {state.msgs && <span className="text-[11.5px] text-muted-foreground">{state.msgs.length} съобщения</span>}
        <button type="button" onClick={onClose} className="ml-auto rounded-full p-1 text-zinc-500 hover:bg-black/5" aria-label="Скрий разговора">
          <X className="size-4" />
        </button>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {!state.msgs ? (
          <div className="flex items-end gap-2 pt-2" style={{ animation: "bubble-in 0.35s ease-out both" }}>
            <div className="flex items-center gap-1 rounded-2xl rounded-tl-md bg-white px-3.5 py-3 ring-1 ring-black/5">
              {[0, 1, 2].map((i) => (
                <span key={i} className="size-1.5 rounded-full bg-violet-400" style={{ animation: `typing-dot 1s ease-in-out ${i * 0.15}s infinite` }} />
              ))}
            </div>
          </div>
        ) : state.error ? (
          <p className="text-[13px] text-red-600">{state.error}</p>
        ) : (
          state.msgs.map((m, i) => (
            // The newest messages land last, a beat apart.
            <div key={m.id} style={{ animation: `bubble-in 0.26s cubic-bezier(.22,1,.36,1) ${0.06 + Math.max(0, i - (state.msgs!.length - 8)) * 0.035}s both` }}>
              <Bubble m={m} />
            </div>
          ))
        )}
        <div ref={end} />
      </div>
    </aside>
  );
}

/** The customer's Shopify orders, beside Кейси mode on the left. */
export function CaseyShopifyPanel({ closing = false, onClose, children }: { closing?: boolean; onClose: () => void; children: React.ReactNode }) {
  return (
    <aside
      className="relative flex h-full w-[min(380px,26vw)] shrink-0 flex-col overflow-hidden rounded-[28px] bg-zinc-50 shadow-2xl ring-1 ring-black/5"
      style={{
        animation: closing ? "shop-out 0.26s cubic-bezier(.4,0,.2,1) both" : "shop-in 0.36s cubic-bezier(.22,1,.36,1) both",
        transformOrigin: "right center",
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2 border-b bg-white px-4 py-3">
        <ShoppingBag className="size-4 text-emerald-600" />
        <span className="text-[13px] font-semibold">Поръчки в Shopify</span>
        <button type="button" onClick={onClose} className="ml-auto rounded-full p-1 text-zinc-500 hover:bg-black/5" aria-label="Скрий Shopify">
          <X className="size-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4" style={{ animation: "bubble-in 0.3s cubic-bezier(.22,1,.36,1) 0.08s both" }}>
        {children}
      </div>
    </aside>
  );
}

function Bubble({ m }: { m: CaseyThreadMsg }) {
  const [original, setOriginal] = useState(false);
  const [full, setFull] = useState(false);
  const inbound = m.kind === "inbound";
  const text = original && m.original ? m.original : m.text;
  return (
    <div className={cn("flex flex-col", inbound ? "items-start" : "items-end")}>
      <div className="mb-0.5 px-1 text-[10.5px] text-muted-foreground">
        <b className="font-semibold text-zinc-600">{m.kind === "note" ? `Бележка · ${m.who}` : m.who}</b> · {when(m.at)}
      </div>
      <div
        className={cn(
          "max-w-[92%] rounded-2xl px-3 py-2 text-[12.5px] leading-relaxed whitespace-pre-wrap break-words",
          inbound ? "rounded-tl-md bg-white ring-1 ring-black/5" : m.kind === "note" ? "bg-amber-50 ring-1 ring-amber-200" : "rounded-tr-md bg-violet-600 text-white",
        )}
      >
        {text !== "(празно съобщение)" && text}
        {m.files.length > 0 && (
          <div className="mt-1.5">
            {/* Same gallery as the inbox: photos open in a lightbox, not a new tab. */}
            <Attachments compact align={inbound ? "start" : "end"} items={m.files.map((f) => ({ name: f.name, url: f.url, type: f.image ? "image/*" : undefined }))} />
          </div>
        )}
        {full && m.fullText && (
          <div className={cn("mt-2 border-l-2 pl-2 text-[11.5px] opacity-80", inbound ? "border-zinc-300" : "border-white/40")}>{m.fullText}</div>
        )}
      </div>
      <div className="mt-0.5 flex gap-2 px-1">
        {m.original && (
          <button type="button" onClick={() => setOriginal((v) => !v)} className="inline-flex items-center gap-1 text-[10.5px] text-violet-600 hover:underline">
            <Languages className="size-3" /> {original ? "Превод" : "Оригинал"}
          </button>
        )}
        {m.fullText && (
          <button type="button" onClick={() => setFull((v) => !v)} className="inline-flex items-center gap-1 text-[10.5px] text-violet-600 hover:underline">
            <Quote className="size-3" /> {full ? "Скрий цитата" : "Цялото писмо"}
          </button>
        )}
      </div>
    </div>
  );
}
