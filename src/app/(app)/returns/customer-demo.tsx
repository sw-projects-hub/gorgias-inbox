"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ExternalLink, Loader2, RotateCcw, Smartphone, X } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { DemoCase } from "@/lib/test-mode";
import { demoReturnLink } from "./actions";

const FLAGS: Record<string, string> = { sk: "🇸🇰", hr: "🇭🇷", hu: "🇭🇺", pl: "🇵🇱", el: "🇬🇷", bg: "🇧🇬", cs: "🇨🇿", lt: "🇱🇹", it: "🇮🇹" };

/** Test mode: pick a test customer and fill in the form as them, on a phone. */
export function CustomerDemo({ cases }: { cases: DemoCase[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [phone, setPhone] = useState<{ url: string; name: string; key: number } | null>(null);

  const open = async (c: DemoCase) => {
    setBusy(c.conversationId);
    const r = await demoReturnLink(c.conversationId);
    setBusy(null);
    if (!r.ok) return void toast.error(r.error);
    setPhone({ url: r.url, name: c.name, key: 0 });
  };

  return (
    <section className="mb-8 overflow-hidden rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50/40">
      <div className="flex items-center gap-3 px-5 pt-4">
        <span className="flex size-9 items-center justify-center rounded-xl bg-amber-400 text-amber-950">
          <Smartphone className="size-4.5" />
        </span>
        <div>
          <div className="text-[15px] font-semibold">Пробвай формата като клиент</div>
          <p className="text-xs text-amber-900/70">Избери тест клиент: формата се отваря на телефон, точно както я вижда той. Каквото изпратиш, идва в списъка отдолу.</p>
        </div>
      </div>
      <div className="grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3">
        {cases.map((c) => (
          <button
            key={c.conversationId}
            type="button"
            disabled={!!busy}
            onClick={() => void open(c)}
            className="group flex items-start gap-3 rounded-xl border border-amber-200/70 bg-white/80 p-3 text-left shadow-xs transition hover:-translate-y-0.5 hover:border-amber-300 hover:shadow-md disabled:opacity-60"
          >
            <span className="text-xl leading-none">{FLAGS[c.lang] ?? "🌍"}</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 text-sm font-medium">
                <span className="truncate">{c.name}</span>
                <span className="shrink-0 font-mono text-[11px] font-normal text-muted-foreground">{c.order}</span>
              </span>
              <span className="block text-xs leading-snug text-muted-foreground">{c.tryIt}</span>
            </span>
            {busy === c.conversationId ? <Loader2 className="size-4 shrink-0 animate-spin text-amber-600" /> : <Smartphone className="size-4 shrink-0 text-amber-500 opacity-0 transition group-hover:opacity-100" />}
          </button>
        ))}
      </div>

      <Dialog
        open={!!phone}
        onOpenChange={(o) => {
          if (o) return;
          setPhone(null);
          router.refresh();
        }}
      >
        <DialogContent showCloseButton={false} className="w-auto max-w-none gap-0 border-0 bg-transparent p-0 shadow-none ring-0">
          <DialogTitle className="sr-only">Формата като клиент</DialogTitle>
          {phone && (
            <div className="flex items-start gap-4">
              {/* the phone */}
              <div className="relative rounded-[3rem] bg-zinc-900 p-3 shadow-2xl ring-1 ring-white/10">
                <div className="absolute top-5 left-1/2 z-10 h-6 w-24 -translate-x-1/2 rounded-full bg-black" />
                <iframe key={phone.key} src={phone.url} title="Формата като клиент" className="block h-[min(780px,86vh)] w-[380px] rounded-[2.3rem] bg-white" />
              </div>
              <div className="flex flex-col gap-2 pt-2">
                <button type="button" onClick={() => setPhone(null)} className="flex size-10 items-center justify-center rounded-full bg-white text-zinc-700 shadow-lg hover:bg-zinc-50" aria-label="Затвори" title="Затвори">
                  <X className="size-4" />
                </button>
                <button type="button" onClick={() => setPhone((p) => p && { ...p, key: p.key + 1 })} className="flex size-10 items-center justify-center rounded-full bg-white text-zinc-700 shadow-lg hover:bg-zinc-50" aria-label="Презареди" title="Презареди">
                  <RotateCcw className="size-4" />
                </button>
                <a href={phone.url} target="_blank" rel="noreferrer" className="flex size-10 items-center justify-center rounded-full bg-white text-zinc-700 shadow-lg hover:bg-zinc-50" aria-label="Отвори в нов таб" title="Отвори в нов таб">
                  <ExternalLink className="size-4" />
                </a>
                <div className="mt-1 w-44 rounded-xl bg-white/90 p-2.5 text-[11.5px] leading-snug text-zinc-600 shadow-lg">
                  Ти си <b className="text-zinc-900">{phone.name}</b>. Попълни и изпрати, после затвори, за да видиш заявката.
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
