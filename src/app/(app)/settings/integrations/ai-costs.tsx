"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Brain, Coins, Loader2, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import type { UsageSummary } from "@/lib/ai/usage";
import type { AiModelOption } from "./claude-ai";
import { saveAiSettings, setFastModel } from "./ai-actions";

const FEATURES: Record<string, string> = {
  analysis: "Анализ на кейсовете",
  translate: "Превод на съобщенията",
  reply_translate: "Превод на отговора",
  draft: "AI чернова",
  options: "Опции на Кейси",
  ask: "Чат с Кейси",
  briefing: "Поздрав на Кейси",
  address: "Мапи · адреси",
  shipments: "Статистика · пратки",
};

const usd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);

/** What Claude costs, by feature, and the model for routine work. */
export function AiCosts({ usage, mainModel, fastModel, models }: { usage: UsageSummary; mainModel: string; fastModel: string; models: AiModelOption[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const pick = (role: "main" | "fast", id: string) =>
    start(async () => {
      setBusy(`${role}:${id}`);
      // An empty key keeps the saved one.
      const r = role === "main" ? await saveAiSettings({ apiKey: "", model: id }) : await setFastModel(id);
      setBusy(null);
      if (!r.ok) return void toast.error(r.error);
      toast.success(`${role === "main" ? "Отговори и решения" : "Прости задачи"}: ${r.name}`);
      router.refresh();
    });
  const label = (id: string) => models.find((m) => m.id === id)?.label.replace("Claude ", "") ?? id;
  const max = Math.max(...usage.byFeature.map((r) => r.cost), 0.000001);

  const roles = [
    {
      role: "main" as const,
      icon: Brain,
      title: "Пише отговорите и взима решенията",
      jobs: "AI чернова, трите опции на Кейси, чатът с Кейси, преводът на твоя отговор към клиента",
      value: mainModel,
    },
    {
      role: "fast" as const,
      icon: Zap,
      title: "Прави простите неща",
      jobs: "Анализ на кейсовете (резюме, настроение, спешност, спам), превод на съобщенията на клиента, поздравът на Кейси",
      value: fastModel,
    },
  ];

  return (
    <section className="mb-10 space-y-4">
      <div className="rounded-xl border bg-background p-4 shadow-xs">
        <div className="text-[12.5px] font-semibold">Кой модел какво прави</div>
        <p className="mb-3 text-[11.5px] text-muted-foreground">Двата работят едновременно, всеки за своите задачи. Избери модел за всяка роля.</p>
        <div className="divide-y">
          {roles.map((r) => (
            <div key={r.role} className="grid gap-3 py-3 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
              <div className="flex min-w-0 gap-2.5">
                <r.icon className={cn("mt-0.5 size-4 shrink-0", r.role === "main" ? "text-indigo-600" : "text-amber-500")} />
                <div className="min-w-0">
                  <div className="text-[13px] font-medium">{r.title}</div>
                  <div className="text-[11.5px] leading-snug text-muted-foreground">{r.jobs}</div>
                </div>
              </div>
              <div className="flex gap-1 rounded-lg bg-muted p-1">
                {models.map((m) => {
                  const on = r.value === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      title={m.hint}
                      disabled={pending}
                      onClick={() => !on && pick(r.role, m.id)}
                      className={cn(
                        "flex items-center gap-1 rounded-md px-3 py-1.5 text-[12.5px] font-medium transition",
                        on ? "bg-background text-foreground shadow-sm ring-1 ring-black/5" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {busy === `${r.role}:${m.id}` && <Loader2 className="size-3 animate-spin" />}
                      {label(m.id)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-700">
          <Coins className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">Разходи за Claude</h2>
          <p className="text-xs text-muted-foreground">
            Сметнати от токените на всяко извикване по цените на Anthropic
            {usage.since ? ` · броят се от ${new Date(usage.since).toLocaleDateString("bg-BG", { day: "numeric", month: "long" })}` : ""}. Точната сметка е в
            console.anthropic.com.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {(
          [
            ["Днес", usage.today],
            ["7 дни", usage.week],
            ["30 дни", usage.month],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="rounded-xl border bg-background p-3.5 shadow-xs">
            <div className="text-[11.5px] text-muted-foreground">{k}</div>
            <div className="text-xl font-semibold tabular-nums">{usd(v)}</div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border bg-background p-4 shadow-xs">
        <div className="mb-2.5 text-[12.5px] font-semibold">За какво отиват (30 дни)</div>
        {usage.byFeature.length ? (
          <ul className="space-y-2">
            {usage.byFeature.map((r) => (
              <li key={`${r.feature}:${r.model}`} className="grid grid-cols-[minmax(0,13rem)_1fr_auto] items-center gap-3 text-[12.5px]">
                <span className="truncate">
                  {FEATURES[r.feature] ?? r.feature}
                  <span className="ml-1.5 text-[11px] text-muted-foreground">{label(r.model)}</span>
                </span>
                <span className="h-1.5 rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${Math.max(2, (r.cost / max) * 100)}%` }} />
                </span>
                <span className="text-right tabular-nums">
                  {usd(r.cost)} <span className="text-[11px] text-muted-foreground">· {r.calls} пъти</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[12.5px] text-muted-foreground">Още няма извиквания, откакто се броят.</p>
        )}
      </div>

    </section>
  );
}
