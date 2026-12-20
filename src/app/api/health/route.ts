import { NextResponse } from "next/server";
import { integrationHealth } from "@/lib/health";
import { maybeScanDeliveries } from "@/lib/notices/service";
import { maybeScanAddresses } from "@/lib/mapcho/service";

/** Connection problems, for the rail's status dot. Also starts the daily delivery scan and Мапи's address check when due. */
export async function GET() {
  void maybeScanDeliveries().catch(() => null);
  void maybeScanAddresses().catch(() => null);
  return NextResponse.json(await integrationHealth());
}
