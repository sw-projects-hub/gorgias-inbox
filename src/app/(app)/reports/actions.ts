"use server";

import { revalidatePath } from "next/cache";
import { isTestMode } from "@/lib/test-mode";
import { scanState, startShipmentScan } from "@/lib/shipments/service";

/** Starts reading every parcel of the last 6 months in the background. */
export async function runShipmentScan(): Promise<
  { ok: true; started: boolean } | { ok: false; error: string }
> {
  if (await isTestMode())
    return { ok: false, error: "В тест мод не се четат истински пратки." };
  const started = startShipmentScan();
  revalidatePath("/reports");
  return { ok: true, started };
}

export async function shipmentScanState() {
  return scanState();
}
