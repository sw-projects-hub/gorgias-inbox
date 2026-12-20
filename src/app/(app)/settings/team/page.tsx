import { connection } from "next/server";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { agents } from "@/db/schema";
import { getCurrentAgent } from "@/lib/current-agent";
import { TeamSettings } from "./team-settings";

export default async function TeamPage() {
  await connection();
  const [me, list] = await Promise.all([getCurrentAgent(), db.select().from(agents).orderBy(asc(agents.name))]);
  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-8">
        <h1 className="text-xl font-semibold tracking-tight">Екип и вход</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Кой може да влиза в приложението. Агентите от Gorgias се появяват сами; дай им парола, за да могат да влязат.
        </p>
      </div>
      <TeamSettings
        meId={me?.id ?? ""}
        isAdmin={!!me?.isAdmin}
        agents={list.map((a) => ({
          id: a.id,
          name: a.name,
          email: a.email,
          color: a.color,
          isAdmin: a.isAdmin,
          disabled: a.disabled,
          canLogin: !!a.passwordHash,
          lastLoginAt: a.lastLoginAt?.toISOString() ?? null,
        }))}
      />
    </div>
  );
}
