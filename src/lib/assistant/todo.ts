import "server-only";
import { and, count, eq, isNotNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { conversations, returnRequests } from "@/db/schema";
import { scopeWhere } from "@/lib/ai/assistant";
import { noiseSql } from "@/lib/inbox/queries";
import { STALE_DAYS } from "@/lib/inbox/filters";
import type { getProfileScope } from "@/lib/profiles";

/** What's left to do today, for the start page: things waiting on the team, not statistics. */
export async function todoCounts(scope: Awaited<ReturnType<typeof getProfileScope>>, test: boolean) {
  const stale = new Date(Date.now() - STALE_DAYS * 86_400_000).toISOString();
  const [c] = await db
    .select({
      old: sql<number>`count(*) filter (where ${conversations.status} = 'open' and ${conversations.waitingSince} < ${stale}::timestamptz and not ${noiseSql})`.mapWith(Number),
      noise: sql<number>`count(*) filter (where ${noiseSql})`.mapWith(Number),
    })
    .from(conversations)
    .where(and(ne(conversations.status, "closed"), eq(conversations.spam, false), isNotNull(conversations.channelId), scopeWhere(scope)));
  const [r] = await db
    .select({ n: count() })
    .from(returnRequests)
    .where(and(eq(returnRequests.status, "submitted"), eq(returnRequests.test, test)));
  return { old: c?.old ?? 0, noise: c?.noise ?? 0, returns: r?.n ?? 0 };
}
export type TodoCounts = Awaited<ReturnType<typeof todoCounts>>;
