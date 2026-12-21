"use client";

import { useEffect, useRef, useState } from "react";
import { Languages, MessageSquareQuote, MessagesSquare, Quote, ShoppingBag, X } from "lucide-react";
import type { CaseyThreadCase, CaseyThreadMsg, CaseyThreadWho } from "@/lib/assistant/casey-thread";
import type { ChannelType } from "@/db/schema";
import { ChannelIcon } from "@/components/channel-icon";
import { IG_GRADIENT, channelStrip, channelWash, isComment, outboundTone } from "./channel-look";
import { cn } from "@/lib/utils";
import { instagramUrl } from "@/lib/instagram";
import { Attachments } from "@/components/inbox/attachments";
import { translateMessages } from "@/app/(app)/inbox/actions";
import { toast } from "sonner";

const when = (iso: string) =>
  new Date(iso).toLocaleString("bg-BG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The case's conversation, beside Кейси mode: to read it before choosing. */
export function CaseyThreadPanel({
  conversationId,
  closing = false,
  onClose,
  embedded = false,
  channelType,
}: {
  conversationId: string;
  closing?: boolean;
  onClose: () => void;
  embedded?: boolean;
  /** The case's channel: Messenger chats turn blue, Instagram takes its gradient, comments say so. */
  channelType?: string;
}) {
  const [state, setState] = useState<{ id: string; msgs: CaseyThreadMsg[] | null; cases?: CaseyThreadCase[]; who?: CaseyThreadWho; error?: string }>({ id: conversationId, msgs: null });
  if (state.id !== conversationId) setState({ id: conversationId, msgs: null });
  const end = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLDivElement>(null);
  /** Bumped after a translation, to read the thread again (in place). */
  const [version, setVersion] = useState(0);
  const [translating, setTranslating] = useState<string | null>(null);
  const translate = async (caseId: string) => {
    setTranslating(caseId);
    const r = await translateMessages(caseId).catch(() => ({ ok: false as const, error: "Не успях да преведа." }));
    setTranslating(null);
    if (!r.ok) return void toast.error(r.error);
    if (!r.translated) toast("Съобщенията са на български, няма какво да превеждам.", { duration: 2500 });
    setVersion((v) => v + 1);
  };

  useEffect(() => {
    let live = true;
    fetch(`/api/casey/thread/${conversationId}`)
      .then((r) => r.json() as Promise<{ messages?: CaseyThreadMsg[]; cases?: CaseyThreadCase[]; who?: CaseyThreadWho; error?: string }>)
      .then((r) => live && setState({ id: conversationId, msgs: r.messages ?? [], cases: r.cases, who: r.who, error: r.error }))
      .catch(() => live && setState({ id: conversationId, msgs: [], error: "Не успях да заредя разговора." }));
    return () => {
      live = false;
    };
  }, [conversationId, version]);

  const cases = state.cases ?? [];
  const many = cases.length > 1;
  const scrolled = useRef<string | null>(null);
  useEffect(() => {
    // Once per case, not again after a translation.
    if (!state.msgs || scrolled.current === state.id) return;
    scrolled.current = state.id;
    // Open on this case: at the end when it is the newest, else at its divider.
    const last = state.cases?.at(-1);
    if (last && !last.current) current.current?.scrollIntoView({ block: "start" });
    else end.current?.scrollIntoView({ block: "end" });
  }, [state.msgs, state.cases, state.id]);

  return (
    <aside
      className={cn(
        "relative flex h-full shrink-0 flex-col overflow-hidden ring-1",
        embedded ? cn("w-full rounded-2xl bg-white/[0.05] text-white ring-white/10 backdrop-blur-md", channelType && channelWash(channelType)) : "w-[min(380px,26vw)] rounded-[28px] bg-zinc-50 shadow-2xl ring-black/5",
      )}
      style={{
        animation: embedded ? undefined : closing ? "thread-out 0.26s cubic-bezier(.4,0,.2,1) both" : "thread-in 0.36s cubic-bezier(.22,1,.36,1) both",
        transformOrigin: "left center",
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className={cn("flex items-center gap-2 border-b px-4 py-3", embedded ? "border-white/10 bg-white/[0.04]" : "bg-white")}>
        {embedded && channelType ? (
          <ChannelLogo type={channelType} />
        ) : (
          <MessagesSquare className={cn("size-4", embedded ? "text-violet-300" : "text-violet-600")} />
        )}
        {embedded && state.who ? (
          <div className="min-w-0">
            <div className="flex min-w-0 items-baseline gap-2">
              {channelType?.startsWith("instagram") && instagramUrl(state.who.handle ?? state.who.name) ? (
                <a
                  href={instagramUrl(state.who.handle ?? state.who.name)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Отвори профила в Instagram"
                  className="truncate text-[14px] font-semibold underline-offset-2 hover:underline"
                >
                  {username(state.who, channelType)}
                </a>
              ) : (
                <span className="truncate text-[14px] font-semibold">{username(state.who, channelType)}</span>
              )}
              {state.who.handle && <span className="truncate text-[12px] text-white/50">{state.who.name}</span>}
            </div>
            {state.msgs && (
              <div className="text-[11.5px] text-white/50">
                {channelName(channelType)} · {cases.length === 1 ? "1 кейс" : `${cases.length} кейса`}
                {openCount(cases) > 0 && ` · ${openCount(cases) === 1 ? "1 отворен" : `${openCount(cases)} отворени`}`} · {state.msgs.length} съобщения
                {cases[0]?.from && ` · пише от ${fmtDay(cases[0].from)}`}
              </div>
            )}
          </div>
        ) : (
          <>
            <span className="text-[13px] font-semibold">Разговорът</span>
            {state.msgs && (
              <span className={cn("text-[11.5px]", embedded ? "text-white/50" : "text-muted-foreground")}>
                {many ? `${cases.length} кейса · ` : ""}
                {state.msgs.length} съобщения
              </span>
            )}
          </>
        )}
        {!embedded && (
          <button type="button" onClick={onClose} className="ml-auto rounded-full p-1 text-zinc-500 hover:bg-black/5" aria-label="Скрий разговора">
            <X className="size-4" />
          </button>
        )}
      </div>
      {channelType && channelStrip(channelType) && <div className={cn("h-1 shrink-0", channelStrip(channelType))} />}
      {channelType && isComment(channelType) && (
        <div className={cn("flex shrink-0 items-center gap-2 px-4 py-2 text-[12px] font-medium", embedded ? "bg-amber-400/15 text-amber-100" : "bg-amber-50 text-amber-900")}>
          <MessageSquareQuote className="size-4 shrink-0" />
          Коментар под публикация в {channelType === "instagram_comments" ? "Instagram" : "Facebook"} · отговорът ще е публичен.
        </div>
      )}
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {!state.msgs ? (
          <div className="flex items-end gap-2 pt-2" style={{ animation: "bubble-in 0.35s ease-out both" }}>
            <div className={cn("flex items-center gap-1 rounded-2xl rounded-tl-md px-3.5 py-3 ring-1", embedded ? "bg-white/10 ring-white/10" : "bg-white ring-black/5")}>
              {[0, 1, 2].map((i) => (
                <span key={i} className="size-1.5 rounded-full bg-violet-400" style={{ animation: `typing-dot 1s ease-in-out ${i * 0.15}s infinite` }} />
              ))}
            </div>
          </div>
        ) : state.error ? (
          <p className={cn("text-[13px]", embedded ? "text-red-300" : "text-red-600")}>{state.error}</p>
        ) : (
          state.msgs.map((m, i) => {
            const prev = state.msgs![i - 1];
            const c = many && (!prev || prev.caseId !== m.caseId) ? cases.find((x) => x.id === m.caseId) : undefined;
            return (
              <div key={m.id}>
                {c && (
                  <div ref={c.current ? current : undefined} className="scroll-mt-2">
                    <CaseDivider c={c} n={cases.indexOf(c) + 1} total={cases.length} dark={embedded} />
                  </div>
                )}
                {/* The newest messages land last, a beat apart. */}
                <div style={{ animation: `bubble-in 0.26s cubic-bezier(.22,1,.36,1) ${0.06 + Math.max(0, i - (state.msgs!.length - 8)) * 0.035}s both` }}>
                  <Bubble
                    m={m}
                    dark={embedded}
                    channel={cases.find((x) => x.id === m.caseId)?.channelType ?? channelType}
                    translating={translating === m.caseId}
                    onTranslate={() => translate(m.caseId)}
                  />
                </div>
              </div>
            );
          })
        )}
        <div ref={end} />
      </div>
    </aside>
  );
}

/** The customer's Shopify orders, beside Кейси mode on the left. */
export function CaseyShopifyPanel({ closing = false, onClose, children, embedded = false }: { closing?: boolean; onClose: () => void; children: React.ReactNode; embedded?: boolean }) {
  return (
    <aside
      className={cn(
        "relative flex h-full shrink-0 flex-col overflow-hidden ring-1",
        embedded ? "w-full rounded-2xl bg-white/[0.05] text-white ring-white/10 backdrop-blur-md" : "w-[min(380px,26vw)] rounded-[28px] bg-zinc-50 shadow-2xl ring-black/5",
      )}
      style={{
        animation: embedded ? undefined : closing ? "shop-out 0.26s cubic-bezier(.4,0,.2,1) both" : "shop-in 0.36s cubic-bezier(.22,1,.36,1) both",
        transformOrigin: "right center",
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className={cn("flex items-center gap-2 border-b px-4 py-3", embedded ? "border-white/10 bg-white/[0.04]" : "bg-white")}>
        <ShoppingBag className={cn("size-4", embedded ? "text-emerald-300" : "text-emerald-600")} />
        <span className="text-[13px] font-semibold">Поръчки в Shopify</span>
        {!embedded && (
          <button type="button" onClick={onClose} className="ml-auto rounded-full p-1 text-zinc-500 hover:bg-black/5" aria-label="Скрий Shopify">
            <X className="size-4" />
          </button>
        )}
      </div>
      <div className={cn("flex-1 overflow-y-auto p-4", embedded && "dark")} style={{ animation: "bubble-in 0.3s cubic-bezier(.22,1,.36,1) 0.08s both" }}>
        {children}
      </div>
    </aside>
  );
}

const STATUS: Record<string, string> = { open: "отворен", closed: "затворен", snoozed: "отложен" };

/** Where one of the customer's cases begins. */
/** Instagram names are usernames: shown as @name. */
function username(who: CaseyThreadWho, t?: string) {
  const n = (who.handle ?? who.name).replace(/^@/, "");
  return t?.startsWith("instagram") && !/\s/.test(n) ? `@${n}` : n;
}
const openCount = (cases: CaseyThreadCase[]) => cases.filter((c) => c.status === "open" || c.status === "pending").length;
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString("bg-BG", { day: "2-digit", month: "2-digit", year: "2-digit" });

function channelName(t?: string) {
  switch (t) {
    case "instagram_dm":
      return "Instagram";
    case "instagram_comments":
      return "Коментар в Instagram";
    case "facebook_messenger":
      return "Messenger";
    case "facebook_comments":
      return "Коментар във Facebook";
    case "email":
      return "Имейл";
    default:
      return "Разговор";
  }
}

/** The channel's logo as a coloured tile: the Instagram gradient, Facebook blue, violet for the rest. */
function ChannelLogo({ type }: { type: string }) {
  const bg = type.startsWith("instagram") ? IG_GRADIENT : type.startsWith("facebook") ? "bg-[#0866ff]" : "bg-violet-500/80";
  return (
    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-[10px] text-white shadow-md shadow-black/20", bg)}>
      <ChannelIcon type={type as ChannelType} className="size-4" />
    </span>
  );
}

function CaseDivider({ c, n, total, dark }: { c: CaseyThreadCase; n: number; total: number; dark: boolean }) {
  return (
    <div className="flex items-center gap-2 pt-3 pb-1">
      <span className={cn("h-px flex-1", dark ? "bg-white/15" : "bg-zinc-200")} />
      <span
        className={cn(
          "inline-flex max-w-[85%] items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] ring-1",
          c.current
            ? "bg-violet-500 font-semibold text-white ring-violet-400"
            : dark
              ? "bg-white/[0.07] text-white/70 ring-white/10"
              : "bg-white text-zinc-600 ring-zinc-200",
        )}
        title={c.subject ?? undefined}
      >
        <ChannelIcon type={c.channelType as ChannelType} className="size-3 shrink-0" />
        <span className="shrink-0 tabular-nums">
          Кейс {n}/{total}
        </span>
        {c.current ? <span className="shrink-0">· този</span> : <span className="shrink-0 opacity-75">· {STATUS[c.status] ?? c.status}</span>}
        {c.subject && <span className="truncate opacity-80">· {c.subject}</span>}
        {c.store && <span className="hidden shrink-0 opacity-60 xl:inline">· {c.store}</span>}
      </span>
      <span className={cn("h-px flex-1", dark ? "bg-white/15" : "bg-zinc-200")} />
    </div>
  );
}

function Bubble({
  m,
  dark = false,
  channel,
  translating = false,
  onTranslate,
}: {
  m: CaseyThreadMsg;
  dark?: boolean;
  channel?: string;
  translating?: boolean;
  /** Translates this message's case (all its customer messages at once). */
  onTranslate?: () => void;
}) {
  const comment = !!channel && isComment(channel);
  const [original, setOriginal] = useState(false);
  const [full, setFull] = useState(false);
  const inbound = m.kind === "inbound";
  const text = original && m.original ? m.original : m.text;
  return (
    <div className={cn("flex flex-col", inbound ? "items-start" : "items-end")}>
      <div className={cn("mb-0.5 px-1 text-[10.5px]", dark ? "text-white/45" : "text-muted-foreground")}>
        <b className={cn("font-semibold", dark ? "text-white/75" : "text-zinc-600")}>{m.kind === "note" ? `Бележка · ${m.who}` : m.who}</b>
        {comment && m.kind !== "note" && (
          <span className={cn("ml-1 rounded px-1 py-px text-[9.5px] font-semibold uppercase", dark ? "bg-amber-400/20 text-amber-200" : "bg-amber-100 text-amber-800")}>
            {m.kind === "inbound" ? "коментар" : "отговор на коментар"}
          </span>
        )} · {when(m.at)}
      </div>
      <div
        className={cn(
          "max-w-[92%] rounded-2xl px-3 py-2 text-[12.5px] leading-relaxed whitespace-pre-wrap break-words",
          inbound ? (dark ? "rounded-tl-md bg-white/10 text-white ring-1 ring-white/10" : "rounded-tl-md bg-white ring-1 ring-black/5") : m.kind === "note" ? (dark ? "bg-amber-400/15 text-amber-50 ring-1 ring-amber-400/30" : "bg-amber-50 ring-1 ring-amber-200") : cn("rounded-tr-md", outboundTone(channel ?? "")),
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
        {m.untranslated && onTranslate && (
          <button
            type="button"
            disabled={translating}
            onClick={onTranslate}
            className={cn("inline-flex items-center gap-1 text-[10.5px] hover:underline disabled:opacity-60 disabled:no-underline", dark ? "text-violet-300" : "text-violet-600")}
          >
            <Languages className={cn("size-3", translating && "animate-pulse")} /> {translating ? "Превеждам…" : "Преведи"}
          </button>
        )}
        {m.original && (
          <button type="button" onClick={() => setOriginal((v) => !v)} className={cn("inline-flex items-center gap-1 text-[10.5px] hover:underline", dark ? "text-violet-300" : "text-violet-600")}>
            <Languages className="size-3" /> {original ? "Превод" : "Оригинал"}
          </button>
        )}
        {m.fullText && (
          <button type="button" onClick={() => setFull((v) => !v)} className={cn("inline-flex items-center gap-1 text-[10.5px] hover:underline", dark ? "text-violet-300" : "text-violet-600")}>
            <Quote className="size-3" /> {full ? "Скрий цитата" : "Цялото писмо"}
          </button>
        )}
      </div>
    </div>
  );
}
