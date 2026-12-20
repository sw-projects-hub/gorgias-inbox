"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Link2, Loader2, Plus, X } from "lucide-react";
import { answerLink, linkOrder } from "@/app/(app)/inbox/link-actions";

export type Suggestion = { id: string; order: string; customer: string | null; email: string | null; reason: string | null };

/** Кейси's suggestions ("this order may be the customer's") and linking an order by hand. */
export function OrderLinks({ conversationId, suggestions }: { conversationId: string; suggestions: Suggestion[] }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const [num, setNum] = useState("");

  const answer = (id: string, status: "linked" | "rejected") =>
    start(async () => {
      const r = await answerLink(id, status);
      if (!r.ok) return void toast.error(r.error);
      toast.success(status === "linked" ? "Свързана с клиента" : "Добре, няма да я предлагам");
      router.refresh();
    });
  const add = () =>
    start(async () => {
      const r = await linkOrder(conversationId, num);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`Поръчка ${r.order} е свързана с клиента`);
      setNum("");
      setAdding(false);
      router.refresh();
    });

  return (
    <div className="space-y-2">
      {suggestions.map((s) => (
        <div key={s.id} className="rounded-lg border border-violet-200 bg-violet-50/60 p-2.5">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-violet-800">
            <Link2 className="size-3.5" /> Кейси предлага: {s.order}
          </div>
          <div className="mt-0.5 text-[11.5px] leading-snug text-violet-900/80">
            {s.customer && <b className="font-medium">{s.customer}</b>}
            {s.email && <> · {s.email}</>}
            {s.reason && <div className="mt-0.5">{s.reason}. Свържи я, ако е на този клиент.</div>}
          </div>
          <div className="mt-2 flex gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => answer(s.id, "linked")}
              className="inline-flex items-center gap-1 rounded-md bg-violet-600 px-2 py-1 text-[11.5px] font-medium text-white hover:bg-violet-700 disabled:opacity-50"
            >
              <Check className="size-3" /> Свържи
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => answer(s.id, "rejected")}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium text-violet-800 hover:bg-violet-100 disabled:opacity-50"
            >
              <X className="size-3" /> Не е
            </button>
          </div>
        </div>
      ))}
      {adding ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
          className="flex gap-1.5"
        >
          <input
            autoFocus
            value={num}
            onChange={(e) => setNum(e.target.value)}
            placeholder="Номер, напр. 1-BG8379"
            className="h-7 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs outline-none focus:border-indigo-400"
          />
          <button type="submit" disabled={busy || num.trim().length < 3} className="rounded-md bg-zinc-900 px-2 text-[11.5px] font-medium text-white disabled:opacity-40">
            {busy ? <Loader2 className="size-3 animate-spin" /> : "Свържи"}
          </button>
          <button type="button" onClick={() => setAdding(false)} className="px-1 text-muted-foreground" aria-label="Затвори">
            <X className="size-3.5" />
          </button>
        </form>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1 text-[11.5px] font-medium text-muted-foreground hover:text-foreground">
          <Plus className="size-3" /> Свържи поръчка по номер
        </button>
      )}
    </div>
  );
}

/** On an order linked by Кейси or by hand: why, and a way to take it back. */
export function LinkChip({ id, reason }: { id: string; reason: string | null }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-0.5 rounded bg-indigo-50 py-px pr-0.5 pl-1.5 text-[10.5px] font-medium text-indigo-700" title={reason ?? undefined}>
      🔗 свързана
      <button
        type="button"
        aria-label="Разкачи"
        title="Разкачи от клиента"
        disabled={busy}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          start(async () => {
            const r = await answerLink(id, "rejected");
            if (!r.ok) return void toast.error(r.error);
            toast.success("Разкачена");
            router.refresh();
          });
        }}
        className="rounded p-px hover:bg-indigo-100"
      >
        <X className="size-2.5" />
      </button>
    </span>
  );
}
