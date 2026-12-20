"use client";

import { PastConversations } from "./past-conversations";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { CASEY_DRAFT_EVENT, CASEY_FILL_EVENT, takeQueuedDraft } from "@/components/assistant/casey-events";
import { CaseyHeaderButton } from "@/components/assistant/casey-card";
import { CaseyModeHost } from "@/components/assistant/casey-run";
import { caseyAfter } from "@/lib/assistant/casey-session";
import { onDraftRestored, queueSend, sendNow, takeRestoredDraft, undoSend, usePendingSends, useSecondsLeft, type PendingSend } from "./undo-send";
import { useRouter } from "next/navigation";
import {
  Link2,
  Paperclip,
  ArrowLeft,
  Check,
  ChevronDown,
  CornerUpLeft,
  ExternalLink,
  Languages,
  Loader2,
  Lock,
  MailOpen,
  RotateCcw,
  Send,
  Undo2,
  Sparkles,
  Star,
  StickyNote,
  X,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { dayLabel, fullTime, shortTime } from "@/lib/format";
import { inboxHref, PRIORITY_LABELS, STATUS_LABELS, type InboxFilters } from "@/lib/inbox/filters";
import type { ConversationDetail, SidebarData } from "@/lib/inbox/queries";
import { commentLink } from "@/lib/inbox/comments";
import { CHANNEL_META, ChannelIcon, isChat, isComment } from "@/components/channel-icon";
import { ReturnLinkButton } from "./return-link";
import { aiDraft, removeTag, sendMessage, setStarred, setStatus, setUnread, translateDraft, translateMessages } from "@/app/(app)/inbox/actions";
import { AgentDot, PersonAvatar, PriorityIcon, TagPill, UnreadIcon } from "./bits";
import { getKeptUnread, setKeptUnread, subscribeKeptUnread } from "@/lib/inbox/kept-unread";
import { Attachments } from "./attachments";
import { BotNoteCard } from "./bot-note-card";
import { parseBotNote } from "@/lib/inbox/bot-note";
import { CommentControls } from "./comment-visibility";
import { AssignMenu, PriorityMenu, SnoozeMenu, TagMenu, useRun } from "./action-menus";

const QUICK_REPLIES = [
  { label: "Поздрав", text: "Здравейте, {име}!\n\nБлагодарим, че се свързахте с нас. " },
  { label: "Проверяваме", text: "Здравейте, {име}! Проверяваме и ще ви отговорим до няколко минути 🙏" },
  { label: "Връщане – инструкции", text: "Здравейте, {име}!\n\nМожете да върнете продукта в 14-дневен срок. Ще ви изпратим линк към формата за връщане, а куриерът ще го вземе от адреса ви." },
  { label: "Номер за проследяване", text: "Здравейте, {име}! Пратката ви е изпратена, ето номера за проследяване: " },
];

export function ConversationView({
  conv,
  filters,
  sidebar,
  nextId,
  aiEnabled = false,
  shopify,
}: {
  conv: ConversationDetail;
  filters: InboxFilters;
  sidebar: SidebarData;
  nextId?: string;
  aiEnabled?: boolean;
  /** The Shopify orders card (a server part), shown beside Кейси mode. */
  shopify?: React.ReactNode;
}) {
  const router = useRouter();
  const [run, pending] = useRun();
  const type = conv.channel.type;
  const firstName = conv.customer.name.split(" ")[0].replace(/^@/, "");
  const scrollRef = useRef<HTMLDivElement>(null);
  const waiting = usePendingSends(conv.id);
  /** After a case is dealt with: the next one in the Кейси mode run, else the next in the list. */
  const goNext = () => {
    const to = caseyAfter(conv.id);
    if (to === null) return;
    router.push(inboxHref(filters, { c: to ?? nextId }), { scroll: false });
  };

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [conv.id, conv.messages.length, waiting.length]);

  const gorgiasUrl =
    conv.account?.domain && conv.gorgiasId ? `https://${conv.account.domain}.gorgias.com/app/ticket/${conv.gorgiasId}` : null;
  const title = conv.subject ?? (isComment(type) ? `Коментар от ${conv.customer.name}` : conv.customer.name);
  const tagIds = conv.conversationTags.map((ct) => ct.tagId);
  // Opening a case marks it read, once per open. "Mark as unread" then sticks while you stay here
  // (later refreshes don't re-run this); the button flips back to "mark as read".
  const keptUnread = useSyncExternalStore(subscribeKeptUnread, getKeptUnread, () => null);
  const isUnread = keptUnread === conv.id;
  const wasUnread = conv.unread;
  useEffect(() => {
    setKeptUnread(null);
    if (wasUnread) void setUnread([conv.id], false);
    // Only on opening a case, not on every refresh of it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conv.id]);
  const markUnread = () =>
    run(
      async () => {
        // Flip the list's dot first, then save; undo if saving fails.
        setKeptUnread(isUnread ? null : conv.id);
        try {
          await setUnread([conv.id], !isUnread);
        } catch (e) {
          setKeptUnread(isUnread ? conv.id : null);
          throw e;
        }
      },
      isUnread ? "Маркиран като прочетен" : "Маркиран като непрочетен",
    );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key !== "u" || e.metaKey || e.ctrlKey || e.altKey || el.closest("input, textarea, [contenteditable=true], [role=menu]")) return;
      e.preventDefault();
      markUnread();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const closeAndNext = () =>
    run(async () => {
      await setStatus([conv.id], "closed");
      goNext();
    }, "Разговорът е затворен");

  return (
    <section className="flex min-w-0 flex-1 flex-col bg-zinc-50/50">
      {/* Header */}
      <header className="shrink-0 border-b bg-background pt-3 pr-16 pb-2.5 pl-5">
        <div className="flex items-start gap-3">
          <Button
            variant="ghost"
            size="icon-sm"
            className="-ml-2 md:hidden"
            onClick={() => router.push(inboxHref(filters, { c: undefined }))}
            aria-label="Назад"
          >
            <ArrowLeft />
          </Button>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[15px] font-semibold tracking-tight">
              {gorgiasUrl ? (
                <a
                  href={gorgiasUrl}
                  target="_blank"
                  rel="noreferrer"
                  title="Отвори тикета в Gorgias"
                  className="group/title decoration-indigo-300 underline-offset-4 hover:text-indigo-700 hover:underline"
                >
                  {title}
                  <ExternalLink className="ml-1.5 inline size-3.5 align-[-1px] text-muted-foreground opacity-0 transition-opacity group-hover/title:opacity-100" />
                </a>
              ) : (
                title
              )}
            </h2>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
              <ChannelIcon type={type} className="size-3.5" />
              <span>{CHANNEL_META[type].label}</span>
              <span>·</span>
              <span className="truncate">{conv.channel.name}</span>
              {conv.channel.store && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 font-medium" style={{ color: conv.channel.store.color }}>
                    <span className="size-1.5 rounded-full" style={{ backgroundColor: conv.channel.store.color }} />
                    {conv.channel.store.name}
                  </span>
                </>
              )}
              {(() => {
                // Same person under another profile, or an order under another email: say so up front.
                const p = conv.linked.profiles[0];
                const t = conv.linked.ties[0];
                if (!p && !t) return null;
                const who = p ? p.name : (t.name ?? t.email ?? `поръчка ${t.order}`);
                const more = conv.linked.profiles.length + (p ? 0 : conv.linked.ties.length) - 1;
                return (
                  <>
                    <span>·</span>
                    <span
                      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-50 px-2 py-px text-[11px] font-medium text-indigo-700 ring-1 ring-indigo-200"
                      title={[...conv.linked.profiles.map((x) => `${x.name}${x.contact ? ` (${x.contact})` : ""}`), ...conv.linked.ties.map((x) => x.reason ?? "")].filter(Boolean).join("\n")}
                    >
                      <Link2 className="size-3" /> Свързан с {who}
                      {more > 0 && ` +${more}`}
                    </span>
                  </>
                );
              })()}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <CaseyHeaderButton conversationId={conv.id} aiEnabled={aiEnabled} />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" onClick={() => run(() => setStarred([conv.id], !conv.starred))} aria-label="Звезда">
                  <Star className={cn(conv.starred && "fill-amber-400 text-amber-400")} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Звезда (s)</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={isUnread ? "Маркирай като прочетен" : "Маркирай като непрочетен"}
                  aria-pressed={isUnread}
                  onClick={markUnread}
                  disabled={pending}
                  className={cn(isUnread && "bg-red-50 text-red-600 hover:bg-red-100 hover:text-red-700")}
                >
                  {isUnread ? <MailOpen /> : <UnreadIcon />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{isUnread ? "Непрочетен · цъкни за прочетен (u)" : "Маркирай като непрочетен (u)"}</TooltipContent>
            </Tooltip>
            <SnoozeMenu ids={[conv.id]} onDone={() => goNext()} />
            {conv.status === "closed" ? (
              <Button size="sm" variant="outline" className="ml-1" onClick={() => run(() => setStatus([conv.id], "open"), "Отворен отново")}>
                <RotateCcw />
                Отвори отново
              </Button>
            ) : (
              <Button size="sm" className="ml-1 bg-emerald-600 hover:bg-emerald-700" onClick={closeAndNext} disabled={pending}>
                <Check />
                Затвори
                <kbd className="ml-1 rounded bg-white/20 px-1 font-mono text-[10px]">E</kbd>
              </Button>
            )}
          </div>
        </div>

        {/* Properties row */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <StatusMenu id={conv.id} status={conv.status} snoozedUntil={conv.snoozedUntil} />
          <PriorityMenu
            ids={[conv.id]}
            current={conv.priority}
            trigger={
              <DropdownMenuTrigger asChild>
                <PropButton>
                  <PriorityIcon value={conv.priority} />
                  {PRIORITY_LABELS[conv.priority]}
                </PropButton>
              </DropdownMenuTrigger>
            }
          />
          <AssignMenu
            ids={[conv.id]}
            agents={sidebar.agents}
            current={conv.assigneeId}
            trigger={
              <DropdownMenuTrigger asChild>
                <PropButton>
                  {conv.assignee ? (
                    <>
                      <AgentDot name={conv.assignee.name} color={conv.assignee.color} className="size-4 text-[7px]" />
                      {conv.assignee.name}
                    </>
                  ) : (
                    <>
                      <span className="size-4 rounded-full border border-dashed border-muted-foreground/50" />
                      <span className="text-muted-foreground">Възложи</span>
                    </>
                  )}
                </PropButton>
              </DropdownMenuTrigger>
            }
          />
          <span className="mx-1 h-4 w-px bg-border" />
          {conv.conversationTags.map(({ tag }) => (
            <TagPill key={tag.id} tag={tag} className="h-6 pr-1">
              <button
                className="rounded opacity-50 hover:opacity-100"
                onClick={() => run(() => removeTag([conv.id], tag.id))}
                aria-label={`Махни ${tag.name}`}
              >
                <X className="size-3" />
              </button>
            </TagPill>
          ))}
          <TagMenu
            ids={[conv.id]}
            tags={sidebar.tags}
            applied={tagIds}
            trigger={
              <DropdownMenuTrigger asChild>
                <PropButton className="border-dashed text-muted-foreground">+ Таг</PropButton>
              </DropdownMenuTrigger>
            }
          />
        </div>
      </header>

      {/* Messages */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-5">
        <div className="mx-auto max-w-3xl space-y-4">
          {aiEnabled && (
            <TranslateBar
              key={conv.id}
              conversationId={conv.id}
              pending={conv.messages.filter((m) => m.kind === "inbound" && !m.lang && mayBeForeign(m.body)).length}
            />
          )}
          <PastConversations
            history={conv.history}
            customerId={conv.customer.id}
            why={conv.linked.ties.map((t) => [t.order ? `Поръчка ${t.order}` : t.email, t.reason].filter(Boolean).join(": ")).join("\n")}
          />
          {conv.post && <PostCard post={conv.post} type={type} />}
          {conv.messages.map((m, i) => {
            const prev = conv.messages[i - 1];
            const showDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
            return (
              <div key={m.id}>
                {showDay && (
                  <div className="my-2 flex items-center gap-3 text-[11px] font-medium text-muted-foreground">
                    <span className="h-px flex-1 bg-border" />
                    {dayLabel(m.createdAt)}
                    <span className="h-px flex-1 bg-border" />
                  </div>
                )}
                {isChat(type) || isComment(type) ? (
                  <ChatBubble
                    m={m}
                    customerName={conv.customer.name}
                    comment={isComment(type) ? (type.startsWith("instagram") ? "Instagram" : "Facebook") : undefined}
                  />
                ) : (
                  <EmailCard m={m} customer={conv.customer} channelAddress={conv.channel.address} />
                )}
              </div>
            );
          })}
          {waiting.map((p) => (
            <PendingMessage key={p.id} p={p} chat={isChat(type) || isComment(type)} channelAddress={conv.channel.address} />
          ))}
        </div>
      </div>

      {aiEnabled && (
        <CaseyModeHost
          conversationId={conv.id}
          customer={conv.customer.name}
          store={conv.channel.store?.name ?? null}
          storeColor={conv.channel.store?.color ?? null}
          channelType={type}
          subject={conv.subject}
          lastMessageAt={conv.lastMessageAt.toISOString()}
          waitingSince={conv.waitingSince?.toISOString() ?? null}
          gorgiasUrl={gorgiasUrl}
          shopify={shopify}
          linked={conv.linked}
          to={conv.customer.email ?? conv.customer.instagramHandle ?? conv.customer.facebookName ?? conv.customer.name}
          customerLang={[...conv.messages].reverse().find((m) => m.kind === "inbound" && m.lang && m.lang !== "und")?.lang ?? null}
          onNavigate={(id) => router.push(inboxHref(filters, { c: id }), { scroll: false })}
        />
      )}
      <Composer
        key={conv.id}
        conversationId={conv.id}
        type={type}
        firstName={firstName}
        to={conv.customer.email ?? conv.customer.instagramHandle ?? conv.customer.facebookName ?? conv.customer.name}
        onSentClose={() => goNext()}
        aiEnabled={aiEnabled}
        customerLang={[...conv.messages].reverse().find((m) => m.kind === "inbound" && m.lang && m.lang !== "und")?.lang ?? null}
      />
    </section>
  );
}

function PropButton({ className, children, ...props }: React.ComponentProps<"button">) {
  return (
    <button
      {...props}
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-md border bg-background px-2 text-xs font-medium transition-colors hover:bg-muted",
        className,
      )}
    >
      {children}
    </button>
  );
}

function StatusMenu({ id, status, snoozedUntil }: { id: string; status: ConversationDetail["status"]; snoozedUntil: Date | null }) {
  const [run] = useRun();
  const dot = { open: "bg-indigo-500", pending: "bg-amber-500", snoozed: "bg-sky-500", closed: "bg-emerald-500" }[status];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <PropButton>
          <span className={cn("size-2 rounded-full", dot)} />
          {STATUS_LABELS[status]}
          {status === "snoozed" && snoozedUntil && <span className="text-muted-foreground">до {shortTime(snoozedUntil)}</span>}
          <ChevronDown className="size-3 opacity-50" />
        </PropButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-44">
        {(["open", "pending", "closed"] as const).map((s) => (
          <DropdownMenuItem key={s} onSelect={() => run(() => setStatus([id], s))}>
            <span
              className={cn("size-2 rounded-full", { open: "bg-indigo-500", pending: "bg-amber-500", closed: "bg-emerald-500" }[s])}
            />
            {STATUS_LABELS[s]}
            {status === s && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function PostCard({ post, type }: { post: NonNullable<ConversationDetail["post"]>; type: ConversationDetail["channel"]["type"] }) {
  const network = type.startsWith("instagram") ? "Instagram" : "Facebook";
  const thumb = post.imageUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- remote post picture from Gorgias
    <img src={post.imageUrl} alt="" className="size-16 shrink-0 rounded-lg border object-cover" />
  ) : (
    <div className="flex size-16 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-zinc-100 to-zinc-200">
      <ChannelIcon type={type} className="size-5 text-zinc-500" />
    </div>
  );
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-background p-3 shadow-xs">
      {post.url ? (
        <a href={post.url} target="_blank" rel="noreferrer" className="transition hover:brightness-90" title={`Отвори поста в ${network}`}>
          {thumb}
        </a>
      ) : (
        thumb
      )}
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">Публикация в {network}</div>
        <p className="line-clamp-2 text-[13px]">{post.caption || <span className="text-muted-foreground">Без текст</span>}</p>
      </div>
      {post.url && (
        <a
          href={post.url}
          target="_blank"
          rel="noreferrer"
          className="flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors hover:border-indigo-200 hover:bg-indigo-50/50 hover:text-indigo-700"
        >
          Отвори поста
          <ExternalLink className="size-3.5" />
        </a>
      )}
    </div>
  );
}

type Msg = ConversationDetail["messages"][number];

/** Text worth showing: Gorgias sends photo-only messages with no text, which sync stores as a placeholder. */
const langName = (() => {
  let names: Intl.DisplayNames | null = null;
  return (code: string | null) => {
    if (!code) return "чужд език";
    names ??= new Intl.DisplayNames(["bg"], { type: "language" });
    try {
      return names.of(code) ?? code;
    } catch {
      return code;
    }
  };
})();

/** "Преведено от словашки · Виж оригинала" under a translated message. */
function TranslationTag({ lang, original, onToggle, className }: { lang: string | null; original: boolean; onToggle: () => void; className?: string }) {
  return (
    <div className={cn("flex items-center gap-1.5 text-[11px] text-muted-foreground", className)}>
      <Languages className="size-3 text-indigo-500" />
      <span>{original ? `Оригинал на ${langName(lang)}` : `Преведено от ${langName(lang)}`}</span>
      <span>·</span>
      <button type="button" onClick={onToggle} className="font-medium text-indigo-600 hover:underline">
        {original ? "Виж превода" : "Виж оригинала"}
      </button>
    </div>
  );
}

/** Bulgarian (Cyrillic) text and text without letters needs no translation: no button for those. */
function mayBeForeign(text: string) {
  const letters = text.replace(/[^\p{L}]/gu, "");
  if (!letters) return false;
  const cyr = (letters.match(/\p{Script=Cyrillic}/gu) ?? []).length;
  return !(cyr / letters.length > 0.6 && !/[ыэёїєґђћџљњј]/i.test(text));
}

/** Offers to translate the customer's untranslated messages; Claude runs only when the agent clicks. */
function TranslateBar({ conversationId, pending }: { conversationId: string; pending: number }) {
  const router = useRouter();
  const [state, setState] = useState<{ status: "idle" | "working" | "error"; error?: string }>({ status: "idle" });

  const run = () => {
    setState({ status: "working" });
    translateMessages(conversationId).then((r) => {
      if (!r.ok) return setState({ status: "error", error: r.error });
      setState({ status: "idle" });
      router.refresh();
    });
  };

  if (!pending && state.status === "idle") return null;
  if (state.status === "working")
    return (
      <div className="flex items-center justify-center gap-2 text-[11.5px] text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin text-indigo-500" /> Превеждам съобщенията…
      </div>
    );
  if (state.status === "error")
    return (
      <div className="flex items-center justify-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-800">
        <Languages className="size-3.5 shrink-0" />
        <span>Преводът не стана: {state.error}</span>
        <button type="button" className="shrink-0 font-medium underline" onClick={run}>
          Опитай пак
        </button>
      </div>
    );
  return (
    <div className="flex justify-center">
      <button
        type="button"
        onClick={run}
        className="flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-[12px] font-medium text-indigo-700 transition-colors hover:bg-indigo-100"
      >
        <Languages className="size-3.5" />
        Преведи на български
        <span className="font-normal text-indigo-500">
          · {pending} {pending === 1 ? "съобщение" : "съобщения"}
        </span>
      </button>
    </div>
  );
}

const textOf = (m: Msg) => (m.body === "(празно съобщение)" && m.attachments.length ? "" : m.body);

function NoteCard({ m }: { m: Msg }) {
  const bot = parseBotNote(m.body);
  if (bot?.reply) return <BotNoteCard conversationId={m.conversationId} note={bot} at={m.createdAt} />;
  return (
    <div className="ml-auto max-w-[85%] rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
      <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-amber-800">
        <Lock className="size-3" />
        Вътрешна бележка · {m.agent?.name ?? "Екип"}
        <span className="ml-auto font-normal text-amber-700/70">{shortTime(m.createdAt)}</span>
      </div>
      {textOf(m) && <p className="text-[13.5px] whitespace-pre-wrap text-amber-950">{textOf(m)}</p>}
      {m.attachments.length > 0 && (
        <div className="mt-2">
          <Attachments items={m.attachments} compact />
        </div>
      )}
    </div>
  );
}

function ChatBubble({ m, customerName, comment }: { m: Msg; customerName: string; comment?: "Facebook" | "Instagram" }) {
  const [original, setOriginal] = useState(false);
  if (m.kind === "note") return <NoteCard m={m} />;
  const out = m.kind === "outbound";
  const hidden = !!m.hiddenAt && !m.deletedAt;
  const text = m.translation && !original ? m.translation : textOf(m);
  return (
    <div className={cn("flex items-end gap-2", out && "flex-row-reverse")}>
      {out ? (
        m.agent ? <AgentDot name={m.agent.name} color={m.agent.color} className="size-7 text-[10px]" /> : null
      ) : (
        <PersonAvatar name={customerName} className="size-7 text-[10px]" />
      )}
      <div className={cn("flex max-w-[75%] flex-col gap-1", out ? "items-end text-right" : "items-start")}>
        {text && (
          <div
            className={cn(
              "inline-block rounded-2xl px-3.5 py-2 text-left text-[13.5px] whitespace-pre-wrap shadow-xs",
              out ? "rounded-br-md bg-indigo-600 text-white" : "rounded-bl-md border bg-background",
              (hidden || m.deletedAt) && "border-dashed opacity-60",
            )}
          >
            {text}
          </div>
        )}
        {m.translation && <TranslationTag lang={m.lang} original={original} onToggle={() => setOriginal(!original)} className="px-1" />}
        {m.attachments.length > 0 && <Attachments items={m.attachments} align={out ? "end" : "start"} />}
        <div className="mt-1 flex items-center gap-2 px-1 text-[11px] text-muted-foreground">
          <span title={fullTime(m.createdAt)}>
            {out && m.agent ? `${m.agent.name} · ` : ""}
            {shortTime(m.createdAt)}
          </span>
          {comment && !out && m.gorgiasId && (
            <CommentControls
              messageId={m.id}
              hidden={hidden}
              deleted={!!m.deletedAt}
              link={commentLink(m.source)}
              network={comment}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function EmailCard({ m, customer, channelAddress }: { m: Msg; customer: ConversationDetail["customer"]; channelAddress: string }) {
  const [original, setOriginal] = useState(false);
  const [quoted, setQuoted] = useState(false);
  if (m.kind === "note") return <NoteCard m={m} />;
  const out = m.kind === "outbound";
  const name = out ? (m.agent?.name ?? "Екип") : customer.name;
  const text = m.translation && !original ? m.translation : textOf(m);
  return (
    <article className={cn("rounded-xl border bg-background shadow-xs", out && "border-indigo-200/70 bg-indigo-50/30")}>
      <header className="flex items-center gap-3 border-b border-border/60 px-4 py-2.5">
        {out && m.agent ? (
          <AgentDot name={m.agent.name} color={m.agent.color} className="size-8 text-[10px]" />
        ) : (
          <PersonAvatar name={name} className="size-8 text-[11px]" />
        )}
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-[13px] font-semibold">
            {name}
            {out && <CornerUpLeft className="ml-1.5 inline size-3 text-indigo-500" />}
          </div>
          <div className="truncate text-[11.5px] text-muted-foreground">
            {out ? `от ${channelAddress} до ${customer.email}` : `${customer.email} до ${channelAddress}`}
          </div>
        </div>
        <time className="shrink-0 text-[11.5px] text-muted-foreground" title={fullTime(m.createdAt)}>
          {fullTime(m.createdAt)}
        </time>
      </header>
      {m.translation && <TranslationTag lang={m.lang} original={original} onToggle={() => setOriginal(!original)} className="px-4 pt-2.5" />}
      {text && <div className={cn("px-4 py-3.5 text-[13.5px] leading-relaxed whitespace-pre-wrap", m.translation && "pt-1.5", m.fullText && "pb-2")}>{text}</div>}
      {m.fullText && (
        <div className="px-4 pb-3">
          <button
            type="button"
            onClick={() => setQuoted(!quoted)}
            className={cn(
              "inline-flex h-5 items-center rounded-md px-1.5 text-[13px] leading-none font-bold tracking-widest text-muted-foreground transition hover:bg-muted hover:text-foreground",
              quoted ? "bg-muted" : "bg-muted/60",
            )}
            title={quoted ? "Скрий цитирания текст" : "Покажи цялото писмо (цитирания текст)"}
            aria-expanded={quoted}
          >
            •••
          </button>
          {quoted && (
            <div className="mt-2 border-l-2 border-border pl-3 text-[12.5px] leading-relaxed whitespace-pre-wrap text-muted-foreground">{m.fullText}</div>
          )}
        </div>
      )}
      {m.attachments.length > 0 && (
        <div className={cn("px-4 pb-3.5", !textOf(m) && "pt-3.5")}>
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
            <Paperclip className="size-3" />
            {m.attachments.length} {m.attachments.length === 1 ? "прикачен файл" : "прикачени файла"}
          </div>
          <Attachments items={m.attachments} />
        </div>
      )}
    </article>
  );
}

/** A reply in its undo window, shown in the thread where it will land. */
function PendingMessage({ p, chat, channelAddress }: { p: PendingSend; chat: boolean; channelAddress: string }) {
  const { left, progress } = useSecondsLeft(p.until, p.seconds);
  const status = (
    <div className={cn("mt-1.5 flex items-center gap-2 text-[11.5px]", chat && "justify-end")}>
      {p.sending ? (
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <Loader2 className="size-3 animate-spin" /> Изпраща се…
        </span>
      ) : (
        <>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="relative size-3.5">
              <svg viewBox="0 0 16 16" className="size-3.5 -rotate-90">
                <circle cx="8" cy="8" r="6.5" fill="none" className="stroke-zinc-200" strokeWidth="2" />
                <circle
                  cx="8"
                  cy="8"
                  r="6.5"
                  fill="none"
                  className="stroke-indigo-500 transition-[stroke-dashoffset] duration-250 ease-linear"
                  strokeWidth="2"
                  strokeDasharray={40.8}
                  strokeDashoffset={40.8 * (1 - progress)}
                />
              </svg>
            </span>
            Изпраща се след {left} сек{p.close ? " · после се затваря" : ""}
          </span>
          <button
            type="button"
            onClick={() => undoSend(p.id)}
            className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-2 py-0.5 font-semibold text-white hover:bg-zinc-700"
          >
            <Undo2 className="size-3" /> Undo
          </button>
          <button type="button" onClick={() => void sendNow(p.id)} className="text-muted-foreground hover:text-foreground hover:underline">
            Изпрати сега
          </button>
        </>
      )}
    </div>
  );
  if (chat)
    return (
      <div className="flex flex-col items-end">
        <div className="max-w-[75%] rounded-2xl rounded-br-md bg-indigo-600/70 px-3.5 py-2 text-left text-[13.5px] whitespace-pre-wrap text-white shadow-xs ring-2 ring-indigo-300/60 ring-offset-2">
          {p.body}
        </div>
        {status}
      </div>
    );
  return (
    <div>
      <article className="rounded-xl border border-dashed border-indigo-300 bg-indigo-50/40 shadow-xs">
        <header className="flex items-center gap-3 border-b border-indigo-200/60 px-4 py-2.5">
          <div className="flex size-8 items-center justify-center rounded-full bg-indigo-100 text-indigo-600">
            <Send className="size-3.5" />
          </div>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-[13px] font-semibold">Твоят отговор</div>
            <div className="truncate text-[11.5px] text-muted-foreground">
              от {channelAddress} до {p.to}
            </div>
          </div>
        </header>
        <div className="px-4 py-3.5 text-[13.5px] leading-relaxed whitespace-pre-wrap text-foreground/80">{p.body}</div>
      </article>
      {status}
    </div>
  );
}

const REPLY_LANGS = ["it", "sk", "cs", "hr", "hu", "pl", "ro", "sl", "el", "de", "en", "bg"];

/** "Преведи на италиански" plus a menu of other languages. */
function TranslateButton({
  target,
  current,
  busy,
  disabled,
  onPick,
}: {
  target: string | null;
  current: string | null;
  busy: boolean;
  disabled: boolean;
  onPick: (lang: string) => void;
}) {
  const icon = busy ? <Loader2 className="size-3.5 animate-spin" /> : <Languages className="size-3.5" />;
  const menu = (
    <DropdownMenuContent align="start" side="top" className="max-h-80 w-56 overflow-y-auto">
      {REPLY_LANGS.map((l) => (
        <DropdownMenuItem key={l} onSelect={() => onPick(l)}>
          <span className="flex-1 capitalize">{langName(l)}</span>
          {l === target && <span className="text-[10.5px] text-muted-foreground">език на клиента</span>}
          {l === current && <Check className="size-3.5 text-indigo-600" />}
        </DropdownMenuItem>
      ))}
    </DropdownMenuContent>
  );
  if (!target)
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="text-xs text-muted-foreground" disabled={disabled || busy}>
            {icon} Преведи
          </Button>
        </DropdownMenuTrigger>
        {menu}
      </DropdownMenu>
    );
  return (
    <div className="flex items-center">
      <Button
        variant="ghost"
        size="sm"
        className="rounded-r-none pr-1.5 text-xs text-muted-foreground"
        disabled={disabled || busy || current === target}
        onClick={() => onPick(target)}
        title="Превежда текста в полето на езика на клиента (⌘⇧T)"
      >
        {icon} {busy ? "Превеждам…" : current === target ? `На ${langName(target)}` : `Преведи на ${langName(target)}`}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="rounded-l-none px-1 text-muted-foreground" disabled={disabled || busy} aria-label="Друг език">
            <ChevronDown className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        {menu}
      </DropdownMenu>
    </div>
  );
}

function Composer({
  conversationId,
  type,
  firstName,
  to,
  onSentClose,
  aiEnabled,
  customerLang,
}: {
  conversationId: string;
  type: ConversationDetail["channel"]["type"];
  firstName: string;
  to: string;
  onSentClose: () => void;
  aiEnabled: boolean;
  customerLang: string | null;
}) {
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [body, setBody] = useState("");
  const [run, pending] = useRun();
  const ref = useRef<HTMLTextAreaElement>(null);
  // Grow the box with its text (up to the CSS max-height, then it scrolls).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [body]);
  const note = mode === "note";
  /** The Bulgarian draft kept while the box holds its translation. */
  const [translated, setTranslated] = useState<{ original: string; lang: string } | null>(null);
  const [translating, setTranslating] = useState(false);
  const target = customerLang && customerLang !== "bg" ? customerLang : null;

  const translate = async (lang: string) => {
    const source = translated?.original ?? body;
    if (!source.trim() || translating) return;
    setTranslating(true);
    const r = await translateDraft(source, lang);
    setTranslating(false);
    if (!r.ok) return void toast.error(`Преводът не стана: ${r.error}`);
    setTranslated({ original: source, lang });
    setBody(r.text);
    setTimeout(() => ref.current?.focus(), 0);
  };
  /** The box content before the AI draft replaced it, for "Върни". */
  const [beforeDraft, setBeforeDraft] = useState<string | null>(null);
  /** What the draft was asked to follow: the agent's own text, or Кейси's next step. */
  const [draftGuide, setDraftGuide] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);
  const draft = async (override?: string) => {
    if (drafting || !aiEnabled) return;
    // "Нова" re-uses the original guidance, not the previous draft. Кейси passes its own.
    const prior = beforeDraft ?? translated?.original ?? body;
    const guide = override ?? (beforeDraft != null ? draftGuide : null) ?? prior;
    setDrafting(true);
    const r = await aiDraft(conversationId, guide);
    setDrafting(false);
    if (!r.ok) return void toast.error(`AI отговорът не стана: ${r.error}`);
    setBeforeDraft(prior);
    setDraftGuide(guide);
    setTranslated(null);
    setBody(r.text);
    setTimeout(() => ref.current?.focus(), 0);
  };

  // Кейси's "Напиши отговора" asks for a draft that follows its next step.
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  });
  useEffect(() => {
    const onCasey = (e: Event) => {
      const d = (e as CustomEvent<{ conversationId: string; instructions: string }>).detail;
      if (d.conversationId !== conversationId) return;
      setMode("reply");
      void draftRef.current(d.instructions);
    };
    window.addEventListener(CASEY_DRAFT_EVENT, onCasey);
    // Кейси mode's "В пълния редактор": its reply lands here to finish.
    const onFill = (e: Event) => {
      const d = (e as CustomEvent<{ conversationId: string; text: string }>).detail;
      if (d.conversationId !== conversationId) return;
      setMode("reply");
      setBody(d.text);
      setTranslated(null);
      setTimeout(() => ref.current?.focus(), 0);
    };
    window.addEventListener(CASEY_FILL_EVENT, onFill);
    // Кейси may have opened this case to write in it (e.g. from a Shopify notice about this customer).
    const pickUp = setTimeout(() => {
      const queued = takeQueuedDraft(conversationId);
      if (!queued) return;
      setMode("reply");
      void draftRef.current(queued);
    }, 0);
    return () => {
      clearTimeout(pickUp);
      window.removeEventListener(CASEY_DRAFT_EVENT, onCasey);
      window.removeEventListener(CASEY_FILL_EVENT, onFill);
    };
  }, [conversationId]);

  const revert = () => {
    if (!translated) return;
    setBody(translated.original);
    setTranslated(null);
  };

  // A reply given back by Undo lands here, even after switching conversations.
  useEffect(() => {
    const d = takeRestoredDraft(conversationId);
    if (d != null) setTimeout(() => setBody(d), 0);
    return onDraftRestored(conversationId, (d) => {
      setMode("reply");
      setBody(d);
      setTranslated(null);
      setTimeout(() => ref.current?.focus(), 0);
    });
  }, [conversationId]);

  const send = (close: boolean) => {
    if (!body.trim()) return;
    const text = body;
    if (!note) {
      // Replies wait the undo window from settings so a mistake can still be taken back.
      queueSend({ conversationId, body: text, close, to });
      setBody("");
      setTranslated(null);
      setBeforeDraft(null);
      if (close) onSentClose();
      return;
    }
    run(
      async () => {
        await sendMessage({ conversationId, body: text, note, close });
        setBody("");
        setTranslated(null);
        if (close) onSentClose();
      },
      note ? "Бележката е добавена" : close ? "Изпратено и затворено" : "Изпратено",
    );
  };

  return (
    <div className="shrink-0 border-t bg-background px-5 pt-2 pb-4">
      <div className="mx-auto max-w-3xl">
        <div className="mb-2 flex items-center gap-1">
          <button
            onClick={() => setMode("reply")}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium",
              !note ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <CornerUpLeft className="size-3.5" />
            {isComment(type) ? "Публичен отговор" : "Отговор"}
          </button>
          <button
            onClick={() => setMode("note")}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium",
              note ? "bg-amber-100 text-amber-900" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <StickyNote className="size-3.5" />
            Вътрешна бележка
          </button>
          {!note && <span className="ml-2 min-w-0 truncate text-xs text-muted-foreground">до {to}</span>}
        </div>
        <div
          className={cn(
            "rounded-xl border shadow-xs transition focus-within:ring-2",
            note ? "border-amber-200 bg-amber-50/50 focus-within:ring-amber-300/40" : "bg-background focus-within:ring-indigo-500/20",
          )}
        >
          <textarea
            ref={ref}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                send(e.shiftKey);
              }
              if (aiEnabled && !note && e.key.toLowerCase() === "j" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void draft();
              }
              if (aiEnabled && !note && target && e.key.toLowerCase() === "t" && e.shiftKey && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void translate(target);
              }
            }}
            rows={4}
            readOnly={translating || drafting}
            placeholder={
              note
                ? "Бележка, видима само за екипа…"
                : aiEnabled && target
                  ? `Напиши на български – ще го преведа на ${langName(target)}…`
                  : `Напиши отговор на ${firstName}…`
            }
            className={cn(
              "block max-h-[55vh] min-h-24 w-full resize-none overflow-y-auto bg-transparent px-3.5 pt-3 text-[13.5px] outline-none placeholder:text-muted-foreground",
              (translating || drafting) && "opacity-50",
            )}
          />
          {beforeDraft != null && !translated && !note && (
            <div className="mx-2 mb-1 flex items-center gap-1.5 rounded-md bg-violet-50 px-2.5 py-1.5 text-[11.5px] text-violet-900">
              <Sparkles className="size-3.5 shrink-0 text-violet-500" />
              <span className="min-w-0 flex-1 truncate">
                Чернова от Claude · провери я преди да изпратиш{draftGuide ? ` · насока: „${draftGuide}“` : ""}
              </span>
              <button type="button" onClick={() => void draft()} disabled={drafting} className="shrink-0 font-medium text-violet-700 hover:underline">
                Нова
              </button>
              <span>·</span>
              <button
                type="button"
                onClick={() => {
                  setBody(beforeDraft);
                  setBeforeDraft(null);
                }}
                className="shrink-0 font-medium text-violet-700 hover:underline"
              >
                Върни
              </button>
            </div>
          )}
          {translated && !note && (
            <div className="mx-2 mb-1 flex items-center gap-1.5 rounded-md bg-indigo-50 px-2.5 py-1.5 text-[11.5px] text-indigo-900">
              <Languages className="size-3.5 shrink-0 text-indigo-500" />
              <span className="min-w-0 flex-1 truncate" title={translated.original}>
                Преведено на <b>{langName(translated.lang)}</b> · ще се изпрати така · оригинал: „{translated.original}“
              </span>
              <button type="button" onClick={revert} className="shrink-0 font-medium text-indigo-600 hover:underline">
                Върни българския
              </button>
            </div>
          )}
          <div className="flex items-center gap-1 px-2 pb-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="text-muted-foreground" title="Шаблони" aria-label="Шаблони">
                  <Zap className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="top" className="w-60">
                {QUICK_REPLIES.map((q) => (
                  <DropdownMenuItem
                    key={q.label}
                    onSelect={() => {
                      setBody((b) => (b ? b + "\n" : "") + q.text.replaceAll("{име}", firstName));
                      setTimeout(() => ref.current?.focus(), 0);
                    }}
                  >
                    {q.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {!note && (
              <ReturnLinkButton
                conversationId={conversationId}
                onInsert={(text) => {
                  setBody((b) => (b.trim() ? `${b.trimEnd()}\n\n` : "") + text);
                  setTimeout(() => ref.current?.focus(), 0);
                }}
              />
            )}
            {aiEnabled && !note && (
              <TranslateButton
                target={target}
                current={translated?.lang ?? null}
                busy={translating}
                disabled={!body.trim() || pending}
                onPick={translate}
              />
            )}
            {!note && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={cn("text-xs", aiEnabled ? "text-violet-700 hover:bg-violet-50 hover:text-violet-800" : "text-muted-foreground")}
                    disabled={!aiEnabled || drafting || translating || pending}
                    onClick={() => void draft()}
                  >
                    {drafting ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                    {drafting ? "Пиша…" : "AI отговор"}
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-64">
                  {aiEnabled
                    ? body.trim()
                      ? "Claude пише отговор по твоята насока в полето, с данните от разговора и Shopify (⌘J)"
                      : "Claude пише отговор от разговора и поръчките в Shopify. Можеш първо да напишеш насока, напр. „откажи поръчката, няма я в размер M“ (⌘J)"
                    : "Свържи Claude в Настройки → Интеграции"}
                </TooltipContent>
              </Tooltip>
            )}
            <div className="ml-auto flex items-center gap-1.5">
              <div data-casey-hud-slot className="flex shrink-0 empty:hidden" />
              {!note && (
                <Button size="sm" variant="outline" disabled={!body.trim() || pending} onClick={() => send(true)}>
                  Изпрати и затвори
                </Button>
              )}
              <Button
                size="sm"
                disabled={!body.trim() || pending}
                onClick={() => send(false)}
                title="⌘↵"
                className={note ? "bg-amber-500 text-amber-950 hover:bg-amber-400" : "bg-indigo-600 hover:bg-indigo-700"}
              >
                {note ? <StickyNote /> : <Send />}
                {note ? "Добави бележка" : "Изпрати"}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
