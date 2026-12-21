import { headers } from "next/headers";
import { crmSettings } from "@/lib/crm/client";
import { decrypt } from "@/lib/crypto";
import { getCurrentAgent } from "@/lib/current-agent";
import { CrmSettingsForm } from "./crm-settings";

export default async function CrmPage() {
  const h = await headers(); // first, so the page is never prerendered at build time
  const [s, me] = await Promise.all([crmSettings(), getCurrentAgent()]);
  let last4: string | null = null;
  try {
    last4 = s ? decrypt(s.keyEnc).slice(-4) : null;
  } catch {
    last4 = "????";
  }
  const origin = process.env.APP_URL?.replace(/\/$/, "") || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-8">
        <h1 className="text-xl font-semibold tracking-tight">CRM · склад</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Fulfillment CRM-ът знае реалния статус от склада и куриера и наличностите по SKU. С него поръчките в разговора показват
          „чака в склада 3 дни“, „Damaged shipment“ и т.н., а Кейси ги ползва в черновите.
        </p>
      </div>
      <CrmSettingsForm
        isAdmin={!!me?.isAdmin}
        current={s ? { url: s.url, last4, verifiedAt: s.verifiedAt ?? null, lastError: s.lastError ?? null } : null}
        linkPattern={`${origin}/go/order/{номер}`}
      />
    </div>
  );
}
