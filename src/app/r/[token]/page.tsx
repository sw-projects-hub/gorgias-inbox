import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { stores } from "@/db/schema";
import { closedReason, exchangeOptions, requestByToken, requestNumber } from "@/lib/returns/service";
import { DICTS, asFormLang } from "@/lib/returns/i18n";
import { RETURN_DAYS } from "@/lib/returns/rules";
import { ReturnForm } from "./return-form";

export const metadata: Metadata = { title: "Returns", robots: { index: false, follow: false } };

/** The customer's return / exchange form. Public: the link's token is the only key. */
export default async function ReturnPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await requestByToken(token);
  if (!r) notFound();
  const [store] = r.storeId ? await db.select({ name: stores.name, color: stores.color }).from(stores).where(eq(stores.id, r.storeId)) : [];
  const closed = closedReason(r);
  const options = closed ? {} : await exchangeOptions(r);
  const lang = asFormLang(r.lang) ?? "en";

  return (
    <ReturnForm
      token={token}
      initialLang={lang}
      dicts={DICTS}
      days={RETURN_DAYS}
      closed={closed}
      number={requestNumber(r.id)}
      test={r.test}
      store={{ name: (store?.name ?? "").replace(/\s*-\s*[^-]+$/, "") || "Shop", color: store?.color ?? "#6366f1" }}
      order={{ name: r.orderName, customer: r.customerName.split(" ")[0], currency: r.currency ?? "EUR" }}
      deliveredAt={r.deliveredAt?.toISOString() ?? null}
      deadline={r.deadline?.toISOString() ?? null}
      lines={r.lines}
      options={options}
    />
  );
}
