import { asc, count, eq } from "drizzle-orm";
import { db } from "@/db";
import { channels, gorgiasAccounts, profileStores, stores } from "@/db/schema";
import { getActiveProfile, listProfiles } from "@/lib/profiles";
import { ProfilesSettings } from "./profiles-settings";

export default async function ProfilesPage() {
  const [profiles, active, storeRows, links] = await Promise.all([
    listProfiles(),
    getActiveProfile(),
    db
      .select({
        id: stores.id,
        name: stores.name,
        color: stores.color,
        account: gorgiasAccounts.name,
        channels: count(channels.id),
      })
      .from(stores)
      .leftJoin(gorgiasAccounts, eq(gorgiasAccounts.id, stores.accountId))
      .leftJoin(channels, eq(channels.storeId, stores.id))
      .groupBy(stores.id, gorgiasAccounts.name, gorgiasAccounts.createdAt)
      .orderBy(asc(gorgiasAccounts.createdAt), asc(stores.position), asc(stores.name)),
    db.select().from(profileStores),
  ]);
  const inProfiles = (storeId: string) => links.filter((l) => l.storeId === storeId).map((l) => l.profileId);

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-8">
        <h1 className="text-xl font-semibold tracking-tight">Профили</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Групирай магазините с еднакви продукти и правила в профил. Превключваш между профилите горе вляво (⌃1, ⌃2…); входящите и
          таблото показват само магазините на избрания профил. По-късно AI правилата и базата знания ще са отделни за всеки профил.
        </p>
      </div>
      <ProfilesSettings
        profiles={profiles.map((p) => ({ id: p.id, name: p.name, color: p.color }))}
        stores={storeRows.map((s) => ({ ...s, account: s.account ?? "Без акаунт", profileIds: inProfiles(s.id) }))}
        activeId={active?.id ?? null}
      />
    </div>
  );
}
