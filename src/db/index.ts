import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pg?: ReturnType<typeof postgres> };

// Reuse one pool across hot reloads in dev.
const client =
  globalForDb.pg ??
  postgres(process.env.DATABASE_URL!, {
    max: 10,
    // Render's external URLs require TLS; internal ones and local docker don't.
    ssl: process.env.DATABASE_URL?.includes("render.com") ? "require" : undefined,
  });
if (process.env.NODE_ENV !== "production") globalForDb.pg = client;

export const db = drizzle(client, { schema });
