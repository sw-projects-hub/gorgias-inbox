"use client";

import { useState } from "react";
import { Bot, ChevronDown, Wand2 } from "lucide-react";
import { fillComposer } from "@/components/assistant/casey-events";
import { shortTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { BotNote } from "@/lib/inbox/bot-note";

const TONE: Record<string, string> = {
  triage: "border-red-200 bg-red-50/60",
  agent: "border-amber-200 bg-amber-50/60",
  kb: "border-zinc-200 bg-zinc-50",
};

/** The n8n bot's "AI SUGGESTED REPLY" note, as a ready draft: one click puts the reply in the composer. */
export function BotNoteCard({ conversationId, note, at }: { conversationId: string; note: BotNote; at: Date }) {
  const [open, setOpen] = useState(false);
  const extra = note.sections.filter((s) => s.text !== note.reply && s.text !== note.english);
  return (
    <div className="ml-auto w-full max-w-[85%] rounded-xl border border-violet-200 bg-violet-50/70 px-4 py-3">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-violet-800">
        <Bot className="size-3.5" />
        Готов отговор от бота (n8n) · вътрешна бележка
        <span className="ml-auto font-normal text-violet-700/70">{shortTime(at)}</span>
      </div>
      {note.reply && <p className="text-[13.5px] whitespace-pre-wrap text-violet-950">{note.reply}</p>}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {note.reply && (
          <button
            type="button"
            onClick={() => fillComposer(conversationId, note.reply!)}
            className="inline-flex items-center gap-1.5 rounded-md bg-violet-600 px-2.5 py-1 text-[12px] font-medium text-white hover:bg-violet-700"
          >
            <Wand2 className="size-3.5" /> Използвай отговора
          </button>
        )}
        {note.english && (
          <button type="button" onClick={() => fillComposer(conversationId, note.english!)} className="text-[12px] font-medium text-violet-700 hover:underline">
            Използвай английския
          </button>
        )}
        {(extra.length > 0 || note.english) && (
          <button type="button" onClick={() => setOpen(!open)} className="ml-auto inline-flex items-center gap-1 text-[12px] text-violet-700 hover:underline">
            {open ? "Скрий" : "Анализ на бота"}
            <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
          </button>
        )}
      </div>
      {open && (
        <div className="mt-2.5 space-y-2">
          {note.english && (
            <div className="rounded-lg border border-violet-200 bg-white/70 p-2.5">
              <div className="mb-0.5 text-[10.5px] font-semibold tracking-wide text-violet-700 uppercase">English</div>
              <p className="text-[12.5px] whitespace-pre-wrap">{note.english}</p>
            </div>
          )}
          {extra.map((s, k) => (
            <div key={k} className={cn("rounded-lg border p-2.5", TONE[s.kind] ?? "border-zinc-200 bg-white/70")}>
              {s.title && <div className="mb-0.5 text-[10.5px] font-semibold tracking-wide uppercase opacity-80">{s.title}</div>}
              <p className="text-[12.5px] whitespace-pre-wrap">{s.text}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
