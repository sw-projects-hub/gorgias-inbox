import { getProfileScope } from "@/lib/profiles";
import { isTestMode } from "@/lib/test-mode";
import { scanState, shipmentStats, shipmentTotals, type StatsFilter } from "@/lib/shipments/service";
import { addDays, oldestDay, parseStatsRange, sofiaToday } from "@/lib/shipments/range";
import { DeliveriesTab } from "./deliveries-tab";

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const today = sofiaToday();
  const sp = await searchParams;
  const range = parseStatsRange(sp, today);
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
  const filter: StatsFilter = { store: one(sp.store), courier: one(sp.courier), country: one(sp.country) };
  // The period just before, as long as this one: only while it is still inside the months read from Shopify.
  const len = Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000) + 1;
  const prev = { from: addDays(range.from, -len), to: addDays(range.from, -1) };
  const [scope, test] = await Promise.all([getProfileScope(), isTestMode()]);
  const ids = test ? new Set<string>() : (scope?.storeIds ?? null);
  const [stats, before, scan] = await Promise.all([
    shipmentStats(ids, range, filter),
    prev.from >= oldestDay(today) ? shipmentTotals(ids, prev, filter) : null,
    scanState(),
  ]);
  return (
    <div className="flex-1 overflow-y-auto bg-zinc-50/60">
      <div className="mx-auto max-w-6xl px-6 py-7 pr-16">
        <h1 className="text-2xl font-semibold tracking-tight">Статистика</h1>
        <div className="mt-4 mb-6 flex gap-1 border-b">
          <span className="-mb-px border-b-2 border-indigo-600 px-3 pb-2 text-sm font-medium text-indigo-700">
            Доставки
          </span>
        </div>
        <DeliveriesTab
          stats={stats}
          scan={scan}
          test={test}
          profile={scope?.profile?.name ?? null}
          range={range}
          today={today}
          filter={filter}
          before={before ? { ...before, ...prev } : null}
        />
      </div>
    </div>
  );
}
