import Link from "next/link";
import { Plug } from "lucide-react";
import { asc, count, inArray } from "drizzle-orm";
import { db } from "@/db";
import { channels, conversations, stores, type ChannelType } from "@/db/schema";
import { CHANNEL_META, ChannelIcon } from "@/components/channel-icon";
import { AddChannelDialog } from "./add-channel-dialog";
import { listAccounts } from "@/lib/gorgias/accounts";
import { ChannelRowActions } from "./channel-row-actions";
import { cn } from "@/lib/utils";
import { shortTime } from "@/lib/format";

const TYPE_ORDER: ChannelType[] = [
  "email",
  "facebook_messenger",
  "instagram_dm",
  "facebook_comments",
  "instagram_comments",
  "chat",
  "other",
];

const PROVIDER_LABEL = { gmail: "Gmail", outlook: "Outlook", imap: "IMAP / SMTP", gorgias: "Gorgias", meta: "Meta" } as const;

const STATUS = {
  connected: { label: "Свързан", cls: "bg-emerald-500/10 text-emerald-700", dot: "bg-emerald-500" },
  syncing: { label: "Синхронизира", cls: "bg-sky-500/10 text-sky-700", dot: "bg-sky-500" },
  error: { label: "Грешка", cls: "bg-red-500/10 text-red-700", dot: "bg-red-500" },
  disconnected: { label: "Чака свързване", cls: "bg-zinc-500/10 text-zinc-600", dot: "bg-zinc-400" },
} as const;

export default async function ChannelsPage() {
  const [rows, counts] = await Promise.all([
    db
      .select({
        id: channels.id,
        type: channels.type,
        provider: channels.provider,
        name: channels.name,
        address: channels.address,
        status: channels.status,
        color: channels.color,
        lastSyncedAt: channels.lastSyncedAt,
        createdAt: channels.createdAt,
        storeId: channels.storeId,
      })
      .from(channels)
      .orderBy(asc(channels.createdAt)),
    db
      .select({ channelId: conversations.channelId, n: count() })
      .from(conversations)
      .where(inArray(conversations.status, ["open", "pending"]))
      .groupBy(conversations.channelId),
  ]);
  const openBy = Object.fromEntries(counts.map((c) => [c.channelId, c.n]));
  const [accounts, storeRows] = await Promise.all([
    listAccounts(),
    db.select({ id: stores.id, name: stores.name, color: stores.color }).from(stores).orderBy(asc(stores.position), asc(stores.name)),
  ]);
  const storeById = new Map(storeRows.map((st) => [st.id, st]));

  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <div className="mb-8 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Канали</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Свържи имейл адреси, Facebook страници и Instagram профили. Всичко влиза в една обща кутия.
          </p>
        </div>
        <AddChannelDialog />
      </div>

      <Link
        href="/settings/integrations"
        className="mb-8 flex items-center gap-3 rounded-xl border bg-background p-4 shadow-xs transition hover:border-indigo-300"
      >
        <span className="flex size-9 items-center justify-center rounded-lg bg-zinc-900 text-sm font-bold text-white">G</span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">
            {accounts.length ? `Gorgias: ${accounts.map((a) => a.name).join(", ")}` : "Gorgias не е свързан"}
          </div>
          <div className="text-xs text-muted-foreground">
            {accounts.length
              ? "Каналите от Gorgias (имейли, Facebook, Instagram) се добавят тук автоматично при синхронизация."
              : "Свържи Gorgias от Интеграции и каналите ти ще се появят тук автоматично."}
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600">
          <Plug className="size-3.5" /> Интеграции
        </span>
      </Link>

      <div className="space-y-6">
        {TYPE_ORDER.map((type) => {
          const list = rows.filter((r) => r.type === type);
          const meta = CHANNEL_META[type];
          return (
            <section key={type}>
              <div className="mb-2 flex items-center gap-2">
                <ChannelIcon type={type} boxed />
                <h2 className="text-sm font-semibold">{meta.label}</h2>
                <span className="text-xs text-muted-foreground">{list.length}</span>
                <div className="ml-auto">
                  <AddChannelDialog presetType={type} compact />
                </div>
              </div>
              {list.length === 0 ? (
                <div className="rounded-xl border border-dashed bg-background/60 px-4 py-5 text-center text-sm text-muted-foreground">
                  Няма свързани {meta.label.toLowerCase()}.
                </div>
              ) : (
                <ul className="divide-y overflow-hidden rounded-xl border bg-background shadow-xs">
                  {list.map((ch) => {
                    const st = STATUS[ch.status];
                    return (
                      <li key={ch.id} className="flex items-center gap-3 px-4 py-3">
                        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: ch.color }} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium">{ch.name}</span>
                            <span className="rounded bg-muted px-1.5 py-px text-[10px] font-semibold text-muted-foreground uppercase">
                              {PROVIDER_LABEL[ch.provider]}
                            </span>
                            {ch.storeId && storeById.get(ch.storeId) && (
                              <span
                                className="truncate rounded px-1.5 py-px text-[10.5px] font-semibold"
                                style={{ color: storeById.get(ch.storeId)!.color, backgroundColor: `${storeById.get(ch.storeId)!.color}14` }}
                              >
                                {storeById.get(ch.storeId)!.name}
                              </span>
                            )}
                          </div>
                          <div className="truncate text-xs text-muted-foreground">{ch.address}</div>
                        </div>
                        <div className="hidden text-right text-xs text-muted-foreground sm:block">
                          <div className="tabular-nums">{openBy[ch.id] ?? 0} отворени</div>
                          <div>{ch.lastSyncedAt ? `синхр. ${shortTime(ch.lastSyncedAt)}` : `добавен ${shortTime(ch.createdAt)}`}</div>
                        </div>
                        <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-[11px] font-medium", st.cls)}>
                          <span className={cn("size-1.5 rounded-full", st.dot)} />
                          {st.label}
                        </span>
                        <ChannelRowActions id={ch.id} name={ch.name} storeId={ch.storeId} stores={storeRows} />
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
