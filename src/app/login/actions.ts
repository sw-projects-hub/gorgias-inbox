"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { agents } from "@/db/schema";
import { createSessionValue, SESSION_COOKIE, SESSION_DAYS } from "@/lib/auth/session";
import { sameSecret, verifyPassword } from "@/lib/auth/password";

type State = { error: string | null; email?: string };

/* At most 10 tries per minute per address (and per email), kept in memory. */
const tries = new Map<string, number[]>();
function tooMany(key: string) {
  const now = Date.now();
  const list = (tries.get(key) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  tries.set(key, list);
  if (tries.size > 5000) tries.clear();
  return list.length > 10;
}

/** Only paths inside the app, never another site. */
const safeNext = (v: string) => (/^\/(?!\/)[^\s\\]*$/.test(v) && !v.startsWith("/login") ? v : "/inbox");

export async function login(_: State, form: FormData): Promise<State> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const next = safeNext(String(form.get("next") ?? ""));
  if (!email || !password) return { error: "Въведи имейл и парола.", email };

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (tooMany(`ip:${ip}`) || tooMany(`email:${email}`)) return { error: "Твърде много опити. Изчакай минута.", email };

  // The owner's login from Render's environment: always works and is always an admin.
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD ?? "";
  let agent: typeof agents.$inferSelect | undefined;
  if (adminEmail && adminPassword.length >= 10 && email === adminEmail && sameSecret(password, adminPassword)) {
    [agent] = await db
      .insert(agents)
      .values({ name: email.split("@")[0], email, isAdmin: true })
      .onConflictDoUpdate({ target: agents.email, set: { isAdmin: true, disabled: false } })
      .returning();
  } else {
    const [found] = await db.select().from(agents).where(eq(agents.email, email)).limit(1);
    // Hash even when there's no such agent, so the answer takes as long either way.
    const ok = await verifyPassword(password, found?.passwordHash ?? "scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    if (!found || !ok || found.disabled) return { error: "Грешен имейл или парола.", email };
    agent = found;
  }

  await db.update(agents).set({ lastLoginAt: sql`now()` }).where(eq(agents.id, agent.id));
  (await cookies()).set(SESSION_COOKIE, createSessionValue(agent.id, agent.sessionVersion), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
  redirect(next);
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
