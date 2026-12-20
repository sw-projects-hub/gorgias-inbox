"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { editNotice, isScanning, scanDeliveries, sendNotices, skipNotices } from "@/lib/notices/service";

const Ids = z.array(z.uuid()).min(1).max(500);
const fail = (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) });

export async function approveNotices(ids: string[]) {
  try {
    const r = await sendNotices(Ids.parse(ids));
    revalidatePath("/notices");
    return { ok: true as const, ...r };
  } catch (e) {
    return fail(e);
  }
}

export async function dismissNotices(ids: string[]) {
  try {
    await skipNotices(Ids.parse(ids));
    revalidatePath("/notices");
    return { ok: true as const };
  } catch (e) {
    return fail(e);
  }
}

export async function saveNotice(id: string, subject: string, body: string) {
  try {
    await editNotice(z.uuid().parse(id), z.string().min(1).max(300).parse(subject), z.string().min(1).max(5000).parse(body));
    revalidatePath("/notices");
    return { ok: true as const };
  } catch (e) {
    return fail(e);
  }
}

export async function scanNow() {
  try {
    if (isScanning()) return { ok: false as const, error: "Проверката вече върви. Опитай след малко." };
    const r = await scanDeliveries();
    revalidatePath("/notices");
    return { ok: true as const, ...r };
  } catch (e) {
    return fail(e);
  }
}
