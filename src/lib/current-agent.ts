import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { agents } from "@/db/schema";
import { listAccounts } from "@/lib/gorgias/accounts";

/**
 * No login yet. "Me" is the Gorgias user of the first connected account,
 * falling back to the first agent. Replace with the signed-in user once auth is added.
 */
export async function getCurrentAgent() {
  const email = (await listAccounts())[0]?.email.toLowerCase();
  if (email) {
    const [me] = await db.select().from(agents).where(eq(agents.email, email)).limit(1);
    if (me) return me;
  }
  const [agent] = await db.select().from(agents).orderBy(asc(agents.createdAt), asc(agents.name)).limit(1);
  return agent ?? null;
}
