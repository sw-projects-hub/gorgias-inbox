import { asc, count, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { channels, conversations, gorgiasAccounts, profileStores, profiles, stores } from "@/db/schema";
import { StoresSettings } from "./stores-settings";

export default async function StoresPage() {
  const [storeRows, channelRows, openRows, links] = await Promise.all([
    db
      .select({
        id: stores.id,
        name: stores.name,
        color: stores.color,
        fromGorgias: stores.gorgiasSectionId,
        account: gorgiasAccounts.name,
      })
      .from(stores)
      .leftJoin(gorgiasAccounts, eq(gorgiasAccounts.id, stores.accountId))
      .orderBy(asc(stores.position), asc(stores.name)),
    db
      .select({ id: channels.id, type: channels.type, name: channels.name, address: channels.address, storeId: channels.storeId })
      .from(channels)
      .orderBy(asc(channels.position), asc(channels.type), asc(channels.name)),
    db
      .select({ channelId: conversations.channelId, n: count() })
      .from(conversations)
      .where(inArray(conversations.status, ["open", "pending"]))
      .groupBy(conversations.channelId),
    db
      .select({ storeId: profileStores.storeId, name: profiles.name })
      .from(profileStores)
      .innerJoin(profiles, eq(profiles.id, profileStores.profileId))
      .orderBy(asc(profiles.position), asc(profiles.createdAt)),
  ]);
  const profileNames = (storeId: string) => links.filter((l) => l.storeId === storeId).map((l) => l.name).join(", ") || null;
  const open = Object.fromEntries(openRows.map((r) => [r.channelId, r.n]));

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-8">
        <h1 className="text-xl font-semibold tracking-tight">Магазини</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Създавай, преименувай и подреждай магазините и техните канали. Промените са само в това приложение: в Gorgias нищо не се
          променя, а синхронизацията пази твоите промени.
        </p>
      </div>
      <StoresSettings
        stores={storeRows.map((s) => ({ ...s, fromGorgias: s.fromGorgias != null, profile: profileNames(s.id) }))}
        channels={channelRows.map((c) => ({ ...c, open: open[c.id] ?? 0 }))}
      />
    </div>
  );
}
