import postgres from "postgres";

/*
 * Is the session's agent still allowed in (not disabled, same session version)? Used by the proxy,
 * which can't import the app's db module ("server-only"), so it has its own tiny pool.
 * Answers are kept for 20 seconds per agent so pages and actions don't each hit the database.
 */

const g = globalThis as unknown as { authPg?: ReturnType<typeof postgres>; authSeen?: Map<string, { at: number; version: number | null }> };
const TTL = 20_000;

function sql() {
  g.authPg ??= postgres(process.env.DATABASE_URL!, {
    max: 2,
    ssl: process.env.DATABASE_URL?.includes("render.com") ? "require" : undefined,
  });
  return g.authPg;
}

/** The agent's current session version, or null when they can't sign in (missing or disabled). */
async function currentVersion(agentId: string): Promise<number | null> {
  const seen = (g.authSeen ??= new Map());
  const hit = seen.get(agentId);
  if (hit && Date.now() - hit.at < TTL) return hit.version;
  const rows = await sql()<{ session_version: number; disabled: boolean }[]>`
    select session_version, disabled from agents where id = ${agentId} limit 1`;
  const version = rows[0] && !rows[0].disabled ? rows[0].session_version : null;
  seen.set(agentId, { at: Date.now(), version });
  return version;
}

export async function sessionIsLive(agentId: string, version: number) {
  return (await currentVersion(agentId)) === version;
}

/** After a change to an agent (password, disable, sign out everywhere): forget the cached answer. */
export function forgetAgent(agentId: string) {
  g.authSeen?.delete(agentId);
}
