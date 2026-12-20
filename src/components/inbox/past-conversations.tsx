"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronDown, History, Link2, Loader2 } from "lucide-react";
import type { ChannelType, ConversationStatus } from "@/db/schema";
import { ChannelIcon } from "@/components/channel-icon";
import { STATUS_LABELS } from "@/lib/inbox/filters";
import { cn } from "@/lib/utils";
import { pastThread } from "@/app/(app)/inbox/history-actions";

export type PastConversation = {
  id: string;
  subject: string | null;
  lastMessagePreview: string | null;
  status: ConversationStatus;
  lastMessageAt: Date | string;
  createdAt: Date | string;
  channel: { type: ChannelType; name: string };
  customer: { id: string; name: string };
};

type Msg = Awaited<ReturnType<typeof pastThread>>[number];

const day = (d: Date | string) => new Date(d).toLocaleDateString("bg-BG", { day: "numeric", month: "short", year: "numeric" });
const stamp = (d: Date | string) =>
  new Date(d).toLocaleString("bg-BG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * The customer's earlier conversations (and those of their linked profiles), folded above the current
 * one so the whole story reads top to bottom. Each opens in place; its messages load on demand.
 */
export function PastConversations({ history, customerId, why }: { history: PastConversation[]; customerId: string; why?: string }) {
  const [shown, setShown] = useState(false);
  if (history.length === 0) return null;
  const list = [...history].sort((a, b) => new Date(a.lastMessageAt).getTime() - new Date(b.lastMessageAt).getTime());
  const linked = list.filter((h) => h.customer.id !== customerId).length;
  // Long histories start folded into one line; a few past chats are listed right away.
  const open = shown || list.length <= 3;

  return (
    <div className="rounded-2xl border border-dashed bg-muted/25">
      <button type="button" onClick={() => setShown(!shown)} className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left">
        <History className="size-4 text-muted-foreground" />
        <span className="text-[13px] font-medium">
          Предишни разговори с клиента ({list.length})
        </span>
        {linked > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700" title={why || "Същият човек от друг профил, свързан от Кейси"}>
            <Link2 className="size-3" /> {linked} от свързан профил
          </span>
        )}
        <span className="ml-auto text-[11.5px] text-muted-foreground">от {day(list[0].createdAt)}</span>
        {list.length > 3 && <ChevronDown className={cn("size-4 text-muted-foreground transition", open && "rotate-180")} />}
      </button>
      {open && (
        <div className="space-y-1.5 px-2.5 pb-2.5">
          {list.map((h) => (
            <PastItem key={h.id} h={h} other={h.customer.id !== customerId} />
          ))}
        </div>
      )}
    </div>
  );
}

function PastItem({ h, other }: { h: PastConversation; other: boolean }) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [loading, setLoading] = useState(false);

  const toggle = async () => {
    setOpen(!open);
    if (msgs || loading) return;
    setLoading(true);
    setMsgs(await pastThread(h.id).catch(() => []));
    setLoading(false);
  };

  return (
    <div className={cn("overflow-hidden rounded-xl border bg-background transition", open && "shadow-sm")}>
      <button type="button" onClick={() => void toggle()} className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-muted/40">
        <ChannelIcon type={h.channel.type} className="size-4 shrink-0 text-muted-foreground" />
        <span className="w-[84px] shrink-0 text-[11.5px] text-muted-foreground tabular-nums">{day(h.lastMessageAt)}</span>
        <span className="min-w-0 flex-1 truncate text-[13px]">
          {other && (
            <span className="mr-1.5 rounded bg-indigo-50 px-1.5 py-px text-[10.5px] font-medium text-indigo-700">🔗 {h.customer.name}</span>
          )}
          <span className="font-medium">{h.subject ?? h.channel.name}</span>
          {h.lastMessagePreview && <span className="text-muted-foreground"> · {h.lastMessagePreview}</span>}
        </span>
        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{STATUS_LABELS[h.status]}</span>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="animate-in fade-in border-t bg-muted/20 px-3 py-2.5">
          {loading ? (
            <div className="flex items-center gap-2 py-2 text-[12px] text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Зареждам разговора…
            </div>
          ) : !msgs?.length ? (
            <p className="py-1 text-[12px] text-muted-foreground">Няма съобщения за показване.</p>
          ) : (
            <div className="space-y-2">
              {msgs.map((m) => (
                <PastMessage key={m.id} m={m} />
              ))}
            </div>
          )}
          <Link href={`/inbox?view=all&c=${h.id}`} className="mt-2 inline-flex items-center gap-1 text-[11.5px] font-medium text-indigo-600 hover:underline">
            Отвори целия разговор <ArrowUpRight className="size-3" />
          </Link>
        </div>
      )}
    </div>
  );
}

function PastMessage({ m }: { m: Msg }) {
  const [more, setMore] = useState(false);
  const ours = m.kind === "outbound";
  const note = m.kind === "note";
  // Emails often carry runs of empty lines: keep at most one between paragraphs.
  const text = (m.translation ?? m.body).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const long = text.length > 420;
  return (
    <div className={cn("flex", ours && "justify-end")}>
      <div
        className={cn(
          "max-w-[85%] rounded-xl px-3 py-2 text-[12.5px] leading-relaxed",
          note ? "bg-amber-50 text-amber-900 ring-1 ring-amber-200" : ours ? "bg-indigo-50 text-indigo-950" : "bg-background ring-1 ring-border",
        )}
      >
        <div className="mb-0.5 text-[10.5px] text-muted-foreground">
          {note ? "Вътрешна бележка" : ours ? (m.senderName ?? "Ние") : (m.senderName ?? "Клиентът")} · {stamp(m.createdAt)}
          {m.translation && " · преведено"}
        </div>
        <p className="whitespace-pre-line">{long && !more ? `${text.slice(0, 420)}…` : text}</p>
        {long && (
          <button type="button" onClick={() => setMore(!more)} className="mt-0.5 text-[11px] font-medium text-indigo-600 hover:underline">
            {more ? "По-малко" : "Още"}
          </button>
        )}
      </div>
    </div>
  );
}
