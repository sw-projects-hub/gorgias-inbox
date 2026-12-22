import Link from "next/link";
import { count, isNotNull, isNull } from "drizzle-orm";
import { CircleAlert, Inbox, ShoppingBag, Sparkles, type LucideIcon } from "lucide-react";
import { db } from "@/db";
import { conversations } from "@/db/schema";
import { listAccountsPublic } from "@/lib/gorgias/accounts";
import { listShopsPublic, listStoreOptions } from "@/lib/shopify/shops";
import { AI_MODELS, getAiSettings } from "@/lib/ai/client";
import { aiAccounts } from "@/db/schema";
import { asc } from "drizzle-orm";
import { usageSummary } from "@/lib/ai/usage";
import { decrypt } from "@/lib/crypto";
import { cn } from "@/lib/utils";
import { GorgiasAccounts } from "./gorgias-accounts";
import { ShopifyShops } from "./shopify-shops";
import { ClaudeAi, type AiAccountPublic } from "./claude-ai";
import { AiCosts } from "./ai-costs";

type Tab = "gorgias" | "shopify" | "claude";
const TABS: Tab[] = ["gorgias", "shopify", "claude"];

const short = (id: string) => AI_MODELS.find((m) => m.id === id)?.label.replace("Claude ", "") ?? id;
const usd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const asked = (await searchParams).tab as Tab | undefined;
  const tab: Tab = asked && TABS.includes(asked) ? asked : "gorgias";

  const [accounts, [demo], perAccount, shops, storeOptions, ai] = await Promise.all([
    listAccountsPublic(),
    db.select({ n: count() }).from(conversations).where(isNull(conversations.accountId)),
    db
      .select({ accountId: conversations.accountId, n: count(), withMessages: count(conversations.messagesSyncedAt) })
      .from(conversations)
      .where(isNotNull(conversations.accountId))
      .groupBy(conversations.accountId),
    listShopsPublic(),
    listStoreOptions(),
    getAiSettings(),
  ]);
  const aiRows = await db.select().from(aiAccounts).orderBy(asc(aiAccounts.position), asc(aiAccounts.createdAt));
  const usage = aiRows.length ? await usageSummary() : null;
  const enabled = aiRows.filter((a) => !a.disabled);
  // A role whose account is gone or off uses the first account that is on (as getAi does).
  const roleAccount = (id: string | null | undefined) => (enabled.find((a) => a.id === id) ?? enabled[0])?.id ?? null;
  const mainAccount = roleAccount(ai?.mainAccountId);
  const fastAccount = roleAccount(ai?.fastAccountId);
  const mainModel = ai?.model ?? AI_MODELS[0].id;
  const fastModel = ai?.fastModel ?? "claude-haiku-5-5";
  // Only the last 4 characters of a key reach the browser.
  const aiPublic: AiAccountPublic[] = aiRows.map((a) => ({
    id: a.id,
    label: a.label,
    keyHint: `sk-ant-…${decrypt(a.apiKeyEnc).slice(-4)}`,
    disabled: a.disabled,
    lastError: a.lastError,
    verifiedAt: a.verifiedAt?.toISOString() ?? null,
    lastUsedAt: a.lastUsedAt?.toISOString() ?? null,
    roles: [...(mainAccount === a.id ? (["main"] as const) : []), ...(fastAccount === a.id ? (["fast"] as const) : [])],
    cost30: usage?.byAccount[a.id] ?? 0,
  }));
  const aiErrors = enabled.filter((a) => a.lastError).length;
  const counts = Object.fromEntries(perAccount.map((r) => [r.accountId!, { total: r.n, withMessages: r.withMessages }]));
  // Alphabetical, so a store is easy to find in a long list.
  const sortedShops = [...shops].sort((a, b) => a.name.localeCompare(b.name, "bg"));

  const accountErrors = accounts.filter((a) => a.lastError).length;
  const shopErrors = shops.filter((s) => s.lastError).length;
  const cards: { id: Tab; icon: LucideIcon; tint: string; name: string; status: string; error: boolean }[] = [
    {
      id: "gorgias",
      icon: Inbox,
      tint: "bg-zinc-900 text-white",
      name: "Gorgias",
      status: accounts.length ? `${accounts.length} ${accounts.length === 1 ? "акаунт" : "акаунта"}${accountErrors ? ` · ${accountErrors} с грешка` : " · свързан"}` : "Не е свързан",
      error: accountErrors > 0 || !accounts.length,
    },
    {
      id: "shopify",
      icon: ShoppingBag,
      tint: "bg-[#95bf47]/15 text-[#5e8e3e]",
      name: "Shopify",
      status: shops.length ? `${shops.length} ${shops.length === 1 ? "магазин" : "магазина"}${shopErrors ? ` · ${shopErrors} с грешка` : " · всички работят"}` : "Няма магазини",
      error: shopErrors > 0,
    },
    {
      id: "claude",
      icon: Sparkles,
      tint: "bg-[#d97757]/15 text-[#c2410c]",
      name: "Claude AI",
      status: enabled.length
        ? `${short(mainModel)} + ${short(fastModel)}${enabled.length > 1 ? ` · ${enabled.length} акаунта` : ""}${aiErrors ? ` · ${aiErrors} с грешка` : usage ? ` · днес ${usd(usage.today)}` : ""}`
        : aiRows.length
          ? "Всички акаунти са изключени"
          : "Не е свързан",
      error: aiErrors > 0 || !enabled.length,
    },
  ];

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <div className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Интеграции</h1>
        <p className="mt-1 text-sm text-muted-foreground">Свържи приложението с услугите, от които идват разговорите и данните за поръчките.</p>
      </div>

      <nav className="mb-8 grid grid-cols-3 gap-3" aria-label="Интеграции">
        {cards.map((c) => {
          const on = c.id === tab;
          return (
            <Link
              key={c.id}
              href={`?tab=${c.id}`}
              scroll={false}
              aria-current={on ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-xl border bg-background p-3 text-left shadow-xs transition",
                on ? "border-indigo-300 ring-2 ring-indigo-100" : "hover:border-zinc-300 hover:shadow-sm",
              )}
            >
              <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", c.tint)}>
                <c.icon className="size-4.5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[13.5px] font-semibold">{c.name}</span>
                <span className={cn("flex items-center gap-1 truncate text-[11.5px]", c.error ? "text-amber-700" : "text-muted-foreground")}>
                  {c.error && <CircleAlert className="size-3 shrink-0" />}
                  {c.status}
                </span>
              </span>
            </Link>
          );
        })}
      </nav>

      {tab === "gorgias" && <GorgiasAccounts accounts={accounts} counts={counts} demoCount={demo.n} />}

      {tab === "shopify" && <ShopifyShops shops={sortedShops} stores={storeOptions} />}

      {tab === "claude" && (
        <>
          <ClaudeAi accounts={aiPublic} />
          {usage && (
            <AiCosts
              usage={usage}
              main={{ accountId: mainAccount, model: mainModel }}
              fast={{ accountId: fastAccount, model: fastModel }}
              fallback={ai?.fallback ?? true}
              accounts={aiRows.map((a) => ({ id: a.id, label: a.label, disabled: a.disabled }))}
              models={AI_MODELS.map((m) => ({ ...m }))}
            />
          )}
        </>
      )}
    </div>
  );
}
