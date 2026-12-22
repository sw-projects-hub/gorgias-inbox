import "server-only";
import { gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { aiUsage } from "@/db/schema";

export type UsageRow = { feature: string; model: string; calls: number; cost: number };
export type UsageSummary = { today: number; week: number; month: number; byFeature: UsageRow[]; byAccount: Record<string, number>; since: string | null };

/** What Claude cost: today (Sofia time), the last 7 and 30 days, and the last 30 days by feature and model. */
export async function usageSummary(): Promise<UsageSummary> {
  const month = sql`now() - interval '30 days'`;
  const [[totals], byFeature, perAccount] = await Promise.all([
    db
      .select({
        today: sql<number>`coalesce(sum(${aiUsage.costUsd}) filter (where ${aiUsage.createdAt} >= date_trunc('day', now() at time zone 'Europe/Sofia') at time zone 'Europe/Sofia'), 0)`.mapWith(Number),
        week: sql<number>`coalesce(sum(${aiUsage.costUsd}) filter (where ${aiUsage.createdAt} >= now() - interval '7 days'), 0)`.mapWith(Number),
        month: sql<number>`coalesce(sum(${aiUsage.costUsd}) filter (where ${aiUsage.createdAt} >= ${month}), 0)`.mapWith(Number),
        since: sql<string | null>`min(${aiUsage.createdAt})::text`,
      })
      .from(aiUsage),
    db
      .select({
        feature: aiUsage.feature,
        model: aiUsage.model,
        calls: sql<number>`count(*)`.mapWith(Number),
        cost: sql<number>`sum(${aiUsage.costUsd})`.mapWith(Number),
      })
      .from(aiUsage)
      .where(gte(aiUsage.createdAt, month))
      .groupBy(aiUsage.feature, aiUsage.model)
      .orderBy(sql`sum(${aiUsage.costUsd}) desc`),
    db
      .select({ accountId: aiUsage.accountId, cost: sql<number>`sum(${aiUsage.costUsd})`.mapWith(Number) })
      .from(aiUsage)
      .where(gte(aiUsage.createdAt, month))
      .groupBy(aiUsage.accountId),
  ]);
  const byAccount = Object.fromEntries(perAccount.filter((r) => r.accountId).map((r) => [r.accountId!, r.cost]));
  return { ...totals, byFeature, byAccount };
}
