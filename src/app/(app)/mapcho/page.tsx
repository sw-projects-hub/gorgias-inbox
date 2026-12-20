import { isTestMode } from "@/lib/test-mode";
import { isMapchoScanning, lastAddressScan, listAddressChecks, mapchoSettings, mapiLog } from "@/lib/mapcho/service";
import { MapchoBoard } from "./mapcho-board";

export default async function MapchoPage() {
  const test = await isTestMode();
  const settings = await mapchoSettings();
  const [rows, last, log] = await Promise.all([listAddressChecks(test, settings.excludedShops), lastAddressScan(test), mapiLog(test)]);
  const items = rows.map(({ check, storeColor }) => ({
    ...check,
    storeColor,
    orderedAt: check.orderedAt?.toISOString() ?? null,
    checkedAt: check.checkedAt.toISOString(),
    decidedAt: check.decidedAt?.toISOString() ?? null,
  }));
  return <MapchoBoard items={items} log={log} last={last} settings={settings} test={test} scanning={isMapchoScanning()} />;
}

export type MapchoItem = {
  id: string;
  shopName: string;
  storeColor: string | null;
  orderName: string;
  orderUrl: string | null;
  orderedAt: string | null;
  customerName: string;
  countryCode: string | null;
  status: import("@/db/schema").AddressCheckStatus;
  original: import("@/db/schema").AddressFields;
  suggested: import("@/db/schema").AddressFields | null;
  final: import("@/db/schema").AddressFields | null;
  issues: import("@/db/schema").AddressIssue[];
  checks: import("@/db/schema").AddressCheckItem[];
  confidence: "high" | "medium" | "low" | null;
  note: string | null;
  error: string | null;
  checkedAt: string;
  decidedAt: string | null;
};
