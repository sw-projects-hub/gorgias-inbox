import { Suspense } from "react";
import { cookies } from "next/headers";
import { Command, MousePointerClick } from "lucide-react";
import { getCurrentAgent } from "@/lib/current-agent";
import { getAiSettings } from "@/lib/ai/client";
import { getProfileScope } from "@/lib/profiles";
import { COLLAPSED_COOKIE, OPEN_SECTIONS_COOKIE, parseFilters, VIEW_LABELS } from "@/lib/inbox/filters";
import { getConversation, getSidebarData, listConversations } from "@/lib/inbox/queries";
import { syncConversationMessages } from "@/lib/gorgias/sync";
import { listAccounts } from "@/lib/gorgias/accounts";
import { historyStart } from "@/lib/gorgias/sync";
import { CHANNEL_META } from "@/components/channel-icon";
import { InboxSidebar } from "@/components/inbox/inbox-sidebar";
import { ConversationList } from "@/components/inbox/conversation-list";
import { ConversationView } from "@/components/inbox/conversation-view";
import { CustomerPanel } from "@/components/inbox/customer-panel";
import { OrdersSkeleton, ShopifyOrders } from "@/components/inbox/shopify-orders";
import { cn } from "@/lib/utils";
import type { ChannelType } from "@/db/schema";

export default async function InboxPage({ searchParams }: PageProps<"/inbox">) {
  const filters = parseFilters(await searchParams);
  const accounts = await listAccounts();
  const history = accounts.length
    ? {
        from: new Date(Math.min(...accounts.map((a) => historyStart(a).getTime()))).toISOString(),
        loading: accounts.some((a) => !a.historyDone),
        end: accounts.every((a) => a.historyEnd),
      }
    : null;
  const collapsedRaw = (await cookies()).get(COLLAPSED_COOKIE)?.value;
  const collapsed = collapsedRaw === undefined ? null : collapsedRaw.split(",").filter(Boolean);
  const openSections = ((await cookies()).get(OPEN_SECTIONS_COOKIE)?.value ?? "").split(",").filter(Boolean);
  const me = await getCurrentAgent();

  // Opening a conversation marks it read before the list is loaded.
  let conv = filters.c ? await getConversation(filters.c) : null;

  // Messages of Gorgias tickets are fetched on open when missing or out of date.
  if (
    conv?.gorgiasId &&
    (!conv.messagesSyncedAt || (conv.gorgiasUpdatedAt && conv.gorgiasUpdatedAt > conv.messagesSyncedAt))
  ) {
    try {
      await syncConversationMessages(conv.id);
      conv = await getConversation(conv.id);
    } catch (e) {
      console.error("Gorgias message sync failed", e);
    }
  }
  // Opening a case marks it read: ConversationView does that once per open, so "mark as unread" can stick while it stays open.

  const scope = await getProfileScope();
  const [items, sidebar, ai] = await Promise.all([
    listConversations(filters, me?.id ?? null, scope?.channelIds ?? null),
    getSidebarData(me?.id ?? null, scope),
    getAiSettings(),
  ]);
  const aiEnabled = !!ai;

  let title = VIEW_LABELS[filters.view];
  if (filters.channel?.startsWith("type:")) title = CHANNEL_META[filters.channel.slice(5) as ChannelType]?.label ?? title;
  else if (filters.channel) title = sidebar.channels.find((c) => c.id === filters.channel)?.address ?? title;
  if (filters.tag) title = `# ${sidebar.tags.find((t) => t.id === filters.tag)?.name ?? "Таг"}`;
  if (filters.store) title = sidebar.stores.find((st) => st.id === filters.store)?.name ?? title;
  if (filters.assignee && filters.assignee !== "none")
    title = sidebar.agents.find((a) => a.id === filters.assignee)?.name ?? title;

  const idx = conv ? items.findIndex((i) => i.id === conv.id) : -1;
  const nextId = idx >= 0 ? (items[idx + 1] ?? items[idx - 1])?.id : undefined;

  return (
    <>
      <InboxSidebar filters={filters} data={sidebar} gorgias={accounts.length > 0} collapsed={collapsed} openSections={openSections} />
      <div className={cn("min-w-0 md:flex", conv ? "hidden" : "flex flex-1 md:flex-none")}>
        <ConversationList items={items} filters={filters} sidebar={sidebar} title={title} history={history} />
      </div>
      {conv ? (
        <>
          <ConversationView
            conv={conv}
            filters={filters}
            sidebar={sidebar}
            nextId={nextId}
            aiEnabled={aiEnabled}
            shopify={
              aiEnabled ? (
                <Suspense fallback={<OrdersSkeleton />}>
                  <ShopifyOrders conv={conv} />
                </Suspense>
              ) : undefined
            }
          />
          <CustomerPanel conv={conv} aiEnabled={aiEnabled} />
        </>
      ) : (
        <EmptyState />
      )}
    </>
  );
}

function EmptyState() {
  const keys: [string, string][] = [
    ["J / K", "следващ / предишен"],
    ["E", "затвори разговора"],
    ["S", "звезда"],
    ["X", "избери"],
    ["/", "търсене"],
    ["⌘ ↵", "изпрати отговор"],
  ];
  return (
    <section className="hidden flex-1 flex-col items-center justify-center gap-6 bg-zinc-50/50 md:flex">
      <div className="flex flex-col items-center gap-2 text-center">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-background shadow-sm ring-1 ring-black/5">
          <MousePointerClick className="size-5 text-muted-foreground" />
        </div>
        <p className="text-sm font-medium">Избери разговор</p>
        <p className="text-xs text-muted-foreground">Имейли, Messenger, Instagram и коментари – всичко на едно място.</p>
      </div>
      <div className="rounded-xl bg-background p-4 shadow-sm ring-1 ring-black/5">
        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          <Command className="size-3" /> Клавишни комбинации
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
          {keys.map(([k, v]) => (
            <div key={k} className="contents">
              <dt>
                <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px]">{k}</kbd>
              </dt>
              <dd className="text-muted-foreground">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
