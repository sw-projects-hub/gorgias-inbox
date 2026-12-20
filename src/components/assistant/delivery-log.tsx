"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban, CheckCircle2, ChevronDown, ExternalLink, Loader2, RotateCw, ScrollText, XCircle } from "lucide-react";
import type { NoticeKind } from "@/db/schema";
import type { Notice } from "@/lib/notices/service";
import { cn } from "@/lib/utils";
import { approveNotices } from "@/app/(app)/notices/actions";

const KIND_LABEL: Record<NoticeKind, string> = { arriving: "Пристига скоро", at_pickup: "Чака в офис", pickup_reminder: "Напомняне" };
type Filter = "all" | "sent" | "failed" | "skipped";
const FILTERS: { k: Filter; label: string }[] = [
  { k: "all", label: "Всички" },
  { k: "sent", label: "Изпратени" },
  { k: "failed", label: "Грешки" },
  { k: "skipped", label: "Пропуснати" },
];
const SHOWN = 10;

const when = (d: Date | string | null) =>
  d ? new Date(d).toLocaleString("bg-BG", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";

/** What happened to the notices of the last 14 days: sent, failed (with the error, and a retry) or skipped. */
export function DeliveryLog({ log, gorgiasDomain }: { log: Notice[]; gorgiasDomain: string | null }) {
  const router = useRouter();
  const failed = log.filter((n) => n.status === "failed").length;
  const [open, setOpen] = useState(failed > 0);
  const [filter, setFilter] = useState<Filter>(failed > 0 ? "failed" : "all");
  const [all, setAll] = useState(false);
  const [retrying, setRetrying] = useState<string | null>(null);

  const sorted = [...log].sort((a, b) => new Date(b.decidedAt ?? b.createdAt).getTime() - new Date(a.decidedAt ?? a.createdAt).getTime());
  const count = (f: Filter) => (f === "all" ? log.length : log.filter((n) => n.status === f).length);
  // Once every error is fixed, the empty "Грешки" view falls back to everything.
  const shown: Filter = filter === "failed" && !failed ? "all" : filter;
  const list = sorted.filter((n) => shown === "all" || n.status === shown);

  const retry = async (n: Notice) => {
    setRetrying(n.id);
    const r = await approveNotices([n.id]);
    setRetrying(null);
    if (!r.ok) return void toast.error(r.error);
    if (r.sent) toast.success(`🚚 Изпратено до ${n.customerName}`);
    else if (r.skipped) toast.warning(`Пропуснато: ${n.orderName}`, { description: "Пратката вече не е в това състояние." });
    else toast.error(`Пак грешка при ${n.orderName}`, { description: r.errors[0] });
    router.refresh();
  };

  return (
    <div className="rounded-2xl border">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left">
        <ScrollText className="size-4 text-muted-foreground" />
        <span className="text-[13px] font-medium">Лог на изпращанията</span>
        <span className="text-[11.5px] text-muted-foreground">последните 14 дни</span>
        <span className="ml-auto flex items-center gap-1.5 text-[11.5px]">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
            <CheckCircle2 className="size-3" /> {count("sent")}
          </span>
          {failed > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 font-medium text-red-700">
              <XCircle className="size-3" /> {failed}
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 font-medium text-zinc-600">
            <Ban className="size-3" /> {count("skipped")}
          </span>
        </span>
        <ChevronDown className={cn("size-4 text-muted-foreground transition", open && "rotate-180")} />
      </button>

      {open && (
        <div className="animate-in fade-in border-t">
          <div className="flex flex-wrap gap-1.5 px-3 py-2">
            {FILTERS.map(({ k, label }) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setFilter(k);
                  setAll(false);
                }}
                className={cn(
                  "rounded-full px-2.5 py-1 text-[11.5px] font-medium transition",
                  shown === k ? (k === "failed" ? "bg-red-600 text-white" : "bg-zinc-900 text-white") : "bg-muted text-muted-foreground hover:text-foreground",
                )}
              >
                {label} {count(k)}
              </button>
            ))}
          </div>
          {list.length === 0 ? (
            <p className="px-3 pb-3 text-[12px] text-muted-foreground">Няма нищо тук.</p>
          ) : (
            <div className="divide-y border-t">
              {(all ? list : list.slice(0, SHOWN)).map((n) => (
                <div key={n.id} className="flex items-start gap-2.5 px-3 py-2">
                  {n.status === "sent" ? (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                  ) : n.status === "failed" ? (
                    <XCircle className="mt-0.5 size-4 shrink-0 text-red-600" />
                  ) : (
                    <Ban className="mt-0.5 size-4 shrink-0 text-zinc-400" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-1.5 text-[12.5px]">
                      <span className="font-medium">{n.customerName}</span>
                      <span className="font-mono text-[11px] text-muted-foreground">{n.orderName}</span>
                      <span className="text-[11.5px] text-muted-foreground">
                        · {KIND_LABEL[n.kind]} · {n.courier}
                      </span>
                    </div>
                    <div className="text-[11.5px] text-muted-foreground">
                      {n.status === "sent" ? "Изпратено" : n.status === "failed" ? "Грешка" : n.error ? "Пропуснато от Кейси" : "Пропуснато от теб"} {when(n.decidedAt)} · {n.customerEmail}
                    </div>
                    {n.error && (
                      <div className={cn("mt-1 rounded-lg px-2 py-1 text-[11.5px]", n.status === "failed" ? "bg-red-50 text-red-800" : "bg-zinc-50 text-zinc-600")}>
                        {n.error}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {n.status === "sent" && n.gorgiasTicketId && gorgiasDomain && (
                      <a
                        href={`https://${gorgiasDomain}.gorgias.com/app/ticket/${n.gorgiasTicketId}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11.5px] text-indigo-600 hover:underline"
                      >
                        В Gorgias <ExternalLink className="size-3" />
                      </a>
                    )}
                    {n.status === "failed" && (
                      <button
                        type="button"
                        disabled={!!retrying}
                        onClick={() => void retry(n)}
                        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                      >
                        {retrying === n.id ? <Loader2 className="size-3 animate-spin" /> : <RotateCw className="size-3" />} Опитай пак
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          {list.length > SHOWN && (
            <div className="flex justify-center border-t py-1.5">
              <button
                type="button"
                onClick={() => setAll(!all)}
                className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
              >
                {all ? "Покажи по-малко" : `Покажи всички (${list.length})`}
                <ChevronDown className={cn("size-3.5 transition", all && "rotate-180")} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
