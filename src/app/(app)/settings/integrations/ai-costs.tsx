"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Brain, Coins, Loader2, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import type { UsageSummary } from "@/lib/ai/usage";
import type { AiModelOption } from "./claude-ai";
import { setAiFallback, setAiRole } from "./ai-actions";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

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

type RoleState = { accountId: string | null; model: string };

/** What Claude costs, by feature, and which account and model each role uses. */
export function AiCosts({
  usage,
  main,
  fast,
  fallback,
  accounts,
  models,
}: {
  usage: UsageSummary;
  main: RoleState;
  fast: RoleState;
  fallback: boolean;
  accounts: { id: string; label: string; disabled: boolean }[];
  models: AiModelOption[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const on = accounts.filter((a) => !a.disabled);
  const save = (role: "main" | "fast", next: RoleState) =>
    start(async () => {
      setBusy(role);
      const r = await setAiRole({ role, ...next });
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
      value: main,
    },
    {
      role: "fast" as const,
      icon: Zap,
      title: "Прави простите неща",
      jobs: "Анализ на кейсовете (резюме, настроение, спешност, спам), превод на съобщенията на клиента, поздравът на Кейси, Мапи, пратки",
      value: fast,
    },
  ];

  return (
    <section className="mb-10 space-y-4">
      <div className="rounded-xl border bg-background p-4 shadow-xs">
        <div className="text-[12.5px] font-semibold">Кой акаунт и модел какво прави</div>
        <p className="mb-3 text-[11.5px] text-muted-foreground">Двете роли работят едновременно, всяка за своите задачи. Избери акаунт и модел за всяка.</p>
        <div className="divide-y">
          {roles.map((r) => {
            const accountId = on.some((a) => a.id === r.value.accountId) ? r.value.accountId! : (on[0]?.id ?? "");
            const hint = models.find((m) => m.id === r.value.model)?.hint;
            return (
              <div key={r.role} className="grid gap-3 py-3 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
                <div className="flex min-w-0 gap-2.5">
                  <r.icon className={cn("mt-0.5 size-4 shrink-0", r.role === "main" ? "text-indigo-600" : "text-amber-500")} />
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium">{r.title}</div>
                    <div className="text-[11.5px] leading-snug text-muted-foreground">{r.jobs}</div>
                  </div>
                </div>
                <div className="space-y-1 md:w-[22rem]">
                  <div className="flex gap-2">
                    <Select value={accountId} disabled={pending || on.length < 2} onValueChange={(v) => save(r.role, { accountId: v, model: r.value.model })}>
                      <SelectTrigger className="h-8 min-w-0 flex-1 text-[12.5px]" aria-label="Акаунт">
                        <SelectValue placeholder="Акаунт" />
                      </SelectTrigger>
                      <SelectContent>
                        {on.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select value={r.value.model} disabled={pending} onValueChange={(v) => save(r.role, { accountId, model: v })}>
                      <SelectTrigger className="h-8 w-36 text-[12.5px]" aria-label="Модел">
                        {busy === r.role && <Loader2 className="size-3 animate-spin" />}
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {models.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {label(m.id)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {hint && <p className="text-[11px] leading-snug text-muted-foreground">{hint}</p>}
                </div>
              </div>
            );
          })}
        </div>
        <label className="mt-3 flex items-start gap-2.5 border-t pt-3">
          <Switch checked={fallback} disabled={pending} onCheckedChange={(v) => start(async () => (await setAiFallback(v), router.refresh()))} className="mt-0.5" />
          <span className="min-w-0">
            <span className="block text-[13px] font-medium">Резервен акаунт</span>
            <span className="block text-[11.5px] leading-snug text-muted-foreground">
              {on.length < 2
                ? "Свържи втори акаунт: ако на първия му свърши кредитът или ключът спре, Кейси минава на втория, вместо да спре."
                : "Ако акаунтът на ролята няма кредит или ключът му спре, заявката отива към следващия включен акаунт, вместо да спре."}
            </span>
          </span>
        </label>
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
