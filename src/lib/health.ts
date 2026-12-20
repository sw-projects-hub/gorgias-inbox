import "server-only";
import { db } from "@/db";
import { aiSettings, gorgiasAccounts, shopifyShops } from "@/db/schema";

/** Something that needs a look: which connection, what's wrong, and where to fix it. */
export type HealthIssue = { where: string; message: string; href: string };

/**
 * Problems with the app's connections. Each one records its own last error (a failed sync, a refused
 * Shopify token, a Claude key that stopped working) and clears it on the next success.
 */
export async function integrationHealth(): Promise<HealthIssue[]> {
  const [accounts, shops, ai] = await Promise.all([
    db.select({ name: gorgiasAccounts.name, lastError: gorgiasAccounts.lastError }).from(gorgiasAccounts),
    db.select({ name: shopifyShops.name, lastError: shopifyShops.lastError }).from(shopifyShops),
    db.select({ lastError: aiSettings.lastError }).from(aiSettings).limit(1),
  ]);
  const issues: HealthIssue[] = [];
  const g = "/settings/integrations?tab=gorgias";
  if (!accounts.length) issues.push({ where: "Gorgias", message: "Няма свързан акаунт", href: g });
  for (const a of accounts) if (a.lastError) issues.push({ where: `Gorgias · ${a.name}`, message: a.lastError, href: g });
  for (const s of shops) if (s.lastError) issues.push({ where: `Shopify · ${s.name}`, message: s.lastError, href: "/settings/integrations?tab=shopify" });
  const c = "/settings/integrations?tab=claude";
  if (!ai.length) issues.push({ where: "Claude AI", message: "Не е свързан: Кейси и AI функциите не работят", href: c });
  else if (ai[0].lastError) issues.push({ where: "Claude AI", message: ai[0].lastError, href: c });
  return issues;
}
