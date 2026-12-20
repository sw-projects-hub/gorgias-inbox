"use server";

import { revalidatePath } from "next/cache";
import { resetTestData, setTestMode } from "@/lib/test-mode";

/** Turns test mode on or off: the whole app switches between the test store and the real ones. */
export async function toggleTestMode(on: boolean) {
  await setTestMode(on);
  revalidatePath("/", "layout");
  return { ok: true as const };
}

/** Throws away what was done in test mode and makes the fake cases again. */
export async function resetTestMode() {
  await resetTestData();
  revalidatePath("/", "layout");
  return { ok: true as const };
}
