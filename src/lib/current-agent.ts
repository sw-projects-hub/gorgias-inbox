import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { agents } from "@/db/schema";
import { readSessionValue, SESSION_COOKIE } from "@/lib/auth/session";

export type Agent = typeof agents.$inferSelect;

/** The signed-in agent (once per request), or null: no cookie, a disabled agent, or a session signed out everywhere. */
export const getCurrentAgent = cache(async (): Promise<Agent | null> => {
  const s = readSessionValue((await cookies()).get(SESSION_COOKIE)?.value);
  if (!s) return null;
  const [me] = await db.select().from(agents).where(eq(agents.id, s.agentId)).limit(1);
  if (!me || me.disabled || me.sessionVersion !== s.version) return null;
  return me;
});

/** For server actions and pages that change the team: throws unless an admin is signed in. */
export async function requireAdmin() {
  const me = await getCurrentAgent();
  if (!me?.isAdmin) throw new Error("Само администратор може да прави това.");
  return me;
}
