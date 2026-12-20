import Link from "next/link";
import {
  AlarmClock,
  Archive,
  BellOff,
  CheckCircle2,
  Flame,
  Hourglass,
  Inbox,
  Layers,
  Plus,
  Star,
  User,
  UserX,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { CHANNEL_META, ChannelIcon } from "@/components/channel-icon";
import { inboxHref, isSectionOpen, VIEW_LABELS, type InboxFilters, type ViewKey } from "@/lib/inbox/filters";
import type { SidebarData } from "@/lib/inbox/queries";
import type { ChannelType } from "@/db/schema";
import { NewTagButton } from "./new-tag-button";
import { SyncButton } from "./sync-button";
import { StoreTree, type TreeChannel, type TreeStore } from "./store-tree";
import { FoldSection } from "./fold-section";

const VIEW_ICONS: Record<ViewKey, LucideIcon> = {
  inbox: Inbox,
  mine: User,
  unassigned: UserX,
  waiting: Hourglass,
  urgent: Flame,
  starred: Star,
  snoozed: AlarmClock,
  closed: CheckCircle2,
  all: Layers,
  stale: Archive,
  noise: BellOff,
};

const TYPE_ORDER: ChannelType[] = [
  "email",
  "facebook_messenger",
  "instagram_dm",
  "facebook_comments",
  "instagram_comments",
  "chat",
  "other",
];

// Same page name shows up for Messenger and comments: prefix the kind, like "FB - CavoWear" in Gorgias.
const SHORT_TYPE: Partial<Record<ChannelType, string>> = {
  facebook_messenger: "Messenger ·",
  facebook_comments: "FB ·",
  instagram_dm: "IG DM ·",
  instagram_comments: "IG ·",
  chat: "Чат ·",
};

function Item({
  href,
  active,
  children,
  count,
  strong,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
  count?: number;
  strong?: boolean;
}) {
  return (
    <Link
      href={href}
      scroll={false}
      className={cn(
        "group flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] transition-colors",
        active ? "bg-white font-medium text-foreground shadow-sm ring-1 ring-black/5" : "text-zinc-600 hover:bg-black/[0.04] hover:text-foreground",
      )}
    >
      {children}
      {count ? (
        <span
          className={cn(
            "ml-auto text-xs tabular-nums",
            strong ? "rounded-full bg-indigo-600 px-1.5 py-px font-semibold text-white" : "text-muted-foreground",
          )}
        >
          {count}
        </span>
      ) : null}
    </Link>
  );
}

export function InboxSidebar({
  filters,
  data,
  gorgias,
  collapsed,
  openSections,
}: {
  filters: InboxFilters;
  data: SidebarData;
  gorgias: boolean;
  collapsed: string[] | null;
  openSections: string[];
}) {
  // Changing a bucket resets the bucket-type filters but keeps sort/search.
  const base: InboxFilters = { view: filters.view, sort: filters.sort, q: filters.q };
  const hasStores = data.stores.length > 0;
  const storeIds = new Set(data.stores.map((st) => st.id));
  const treeStores: TreeStore[] = data.stores.map((st) => ({
    ...st,
    href: inboxHref({ ...base, view: "inbox" }, { store: st.id, view: "inbox" }),
    active: filters.store === st.id,
    count: data.storeCounts[st.id],
  }));
  const treeChannels: TreeChannel[] = data.channels.map((c) => ({
    id: c.id,
    storeId: c.storeId && storeIds.has(c.storeId) ? c.storeId : null,
    type: c.type,
    label: c.type === "email" ? c.address : `${SHORT_TYPE[c.type] ?? ""} ${c.name}`.trim(),
    title: c.address,
    href: inboxHref({ ...base, view: "inbox" }, { channel: c.id, view: "inbox" }),
    active: filters.channel === c.id,
    count: data.channelCounts[c.id],
  }));
  // Remount the tree when stores/channels change on the server (sync, settings), not on our own reorder.
  const treeKey = [...data.stores.map((st) => st.id).sort(), ...treeChannels.map((c) => `${c.id}:${c.storeId}`).sort()].join(",");
  // The four everyday views; the rest fold under "Още".
  const views: ViewKey[] = ["waiting", "mine", "snoozed", "all"];
  const more: ViewKey[] = ["stale", "noise", "inbox", "unassigned", "urgent", "starred", "closed"];
  const viewItem = (v: ViewKey) => {
    const Icon = VIEW_ICONS[v];
    const active = filters.view === v && !filters.channel && !filters.tag && !filters.assignee && !filters.store;
    return (
      <Item
        key={v}
        href={inboxHref({ ...base, view: v }, { view: v })}
        active={active}
        count={v === "closed" || v === "all" ? undefined : data.viewCounts[v]}
        strong={v === "waiting" && data.viewCounts.waiting > 0}
      >
        <Icon className="size-4 shrink-0 opacity-70" />
        {VIEW_LABELS[v]}
      </Item>
    );
  };
  const typesPresent = TYPE_ORDER.filter((t) => data.channels.some((c) => c.type === t));

  return (
    <aside className="hidden w-[248px] shrink-0 flex-col border-r bg-zinc-50/80 lg:flex">
      <div className="flex h-14 shrink-0 items-center justify-between px-4">
        <h1 className="text-[15px] font-semibold tracking-tight">Входящи</h1>
        {gorgias && <SyncButton />}
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto px-2 pb-6">
        <div className="space-y-0.5">{views.map(viewItem)}</div>

        <FoldSection id="more" title="Още" initialOpen={isSectionOpen(openSections, "more", false) || more.includes(filters.view)}>
          <div className="space-y-0.5">{more.map(viewItem)}</div>
        </FoldSection>

        {hasStores && (
          <FoldSection id="stores" title="Магазини" initialOpen={isSectionOpen(openSections, "stores", false) || !!filters.store || !!filters.channel}>
            <StoreTree key={treeKey} stores={treeStores} channels={treeChannels} initialCollapsed={collapsed} />
          </FoldSection>
        )}

        <FoldSection
          id="types"
          initialOpen={isSectionOpen(openSections, "types", false) || !!filters.channel?.startsWith("type:")}
          title={hasStores ? "Всички канали по тип" : "Канали"}
          action={
            <Link href="/settings/channels" className="rounded p-0.5 text-muted-foreground hover:bg-black/5 hover:text-foreground" aria-label="Добави канал">
              <Plus className="size-3.5" />
            </Link>
          }
        >
          {typesPresent.map((type) => {
            const list = data.channels.filter((c) => c.type === type);
            const typeKey = `type:${type}`;
            const total = list.reduce((n, c) => n + (data.channelCounts[c.id] ?? 0), 0);
            return (
              <div key={type} className="space-y-0.5">
                <Item
                  href={inboxHref({ ...base, view: "inbox" }, { channel: typeKey, view: "inbox" })}
                  active={filters.channel === typeKey}
                  count={total}
                >
                  <ChannelIcon type={type} className="size-4 opacity-80" />
                  {CHANNEL_META[type].label}
                </Item>
                {!hasStores &&
                  list.length > 1 &&
                  list.map((c) => (
                    <Item
                      key={c.id}
                      href={inboxHref({ ...base, view: "inbox" }, { channel: c.id, view: "inbox" })}
                      active={filters.channel === c.id}
                      count={data.channelCounts[c.id]}
                    >
                      <span className="ml-1.5 size-1.5 shrink-0 rounded-full" style={{ backgroundColor: c.color }} />
                      <span className="truncate text-[12.5px]" title={c.address}>
                        {c.type === "email" ? c.address : c.name}
                      </span>
                    </Item>
                  ))}
              </div>
            );
          })}
          {data.channels.length === 0 && (
            <Link href="/settings/channels" className="block px-2.5 py-1 text-xs text-indigo-600 hover:underline">
              Свържи първия канал →
            </Link>
          )}
        </FoldSection>

        <FoldSection id="tags" title="Тагове" action={<NewTagButton />} initialOpen={isSectionOpen(openSections, "tags", false) || !!filters.tag}>
          {data.tags.map((t) => (
            <Item
              key={t.id}
              href={inboxHref({ ...base, view: "inbox" }, { tag: t.id, view: "inbox" })}
              active={filters.tag === t.id}
              count={data.tagCounts[t.id]}
            >
              <span className="ml-1 size-2 shrink-0 rounded-full" style={{ backgroundColor: t.color }} />
              <span className="truncate">{t.name}</span>
            </Item>
          ))}
        </FoldSection>

        <FoldSection id="team" title="Екип" initialOpen={isSectionOpen(openSections, "team", false) || !!filters.assignee}>
          {data.agents.map((a) => (
            <Item
              key={a.id}
              href={inboxHref({ ...base, view: "inbox" }, { assignee: a.id, view: "inbox" })}
              active={filters.assignee === a.id}
            >
              <span
                className="flex size-4 shrink-0 items-center justify-center rounded-full text-[8px] font-bold text-white"
                style={{ backgroundColor: a.color }}
              >
                {a.name[0]}
              </span>
              <span className="truncate">{a.name}</span>
            </Item>
          ))}
        </FoldSection>
      </div>
    </aside>
  );
}
