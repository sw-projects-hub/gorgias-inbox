"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Link2, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { removeCrm, saveCrm, testCrm } from "./actions";

type Current = { url: string; last4: string | null; verifiedAt: string | null; lastError: string | null } | null;
type Res = { ok: true; message: string } | { ok: false; error: string };

export function CrmSettingsForm({ isAdmin, current, linkPattern }: { isAdmin: boolean; current: Current; linkPattern: string }) {
  const [url, setUrl] = useState(current?.url ?? "");
  const [key, setKey] = useState("");
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<Res>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(r.message);
        after?.();
      } else toast.error(r.error);
    });

  return (
    <div className="space-y-6">
      <section className="rounded-xl border bg-background p-5 shadow-xs">
        <div className="mb-4 flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600">
            <Truck className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold">Връзка с CRM-а</h2>
            <p className="text-xs text-muted-foreground">
              {current ? (
                <>
                  Свързан с <b>{current.url}</b> · ключ …{current.last4}
                  {current.lastError ? <span className="text-red-600"> · {current.lastError}</span> : current.verifiedAt ? " · работи" : ""}
                </>
              ) : (
                "Не е свързан."
              )}
            </p>
          </div>
        </div>
        {isAdmin ? (
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => saveCrm({ url, key }), () => setKey(""));
            }}
          >
            <Input placeholder="Адрес на CRM-а, напр. https://fulfillment-crm.onrender.com" value={url} onChange={(e) => setUrl(e.target.value)} />
            <Input
              type="password"
              autoComplete="off"
              placeholder={current ? "Нов ключ (празно = същият)" : "API ключ (crm_ro_… или crm_rw_…)"}
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={pending || !url.trim()}>
                Запази и провери
              </Button>
              {current && (
                <>
                  <Button type="button" variant="outline" disabled={pending} onClick={() => run(testCrm)}>
                    Провери връзката
                  </Button>
                  <Button type="button" variant="ghost" className="text-red-600" disabled={pending} onClick={() => run(removeCrm)}>
                    Изключи
                  </Button>
                </>
              )}
            </div>
            <p className="text-[11.5px] text-muted-foreground">
              Ключът се прави в CRM-а: Настройки → API ключове → нов ключ с права <b>orders:read</b> и <b>stock:read</b> (и <b>requests:write</b>, ако искаш бутона „Заявка към CRM“ за замяна/връщане; тогава ключът започва с crm_rw_). Без <b>orders:cancel</b>: анулирането остава в CRM-а и при бота. Пази се криптиран и не стига до браузъра.
            </p>
          </form>
        ) : (
          <p className="text-xs text-muted-foreground">Само администратор може да свърже CRM-а.</p>
        )}
      </section>

      <section className="rounded-xl border bg-background p-5 shadow-xs">
        <h2 className="mb-1 flex items-center gap-2 text-[15px] font-semibold">
          <Link2 className="size-4" /> Линк от CRM-а към разговора
        </h2>
        <p className="text-xs text-muted-foreground">
          CRM-ът може да слага до всяка поръчка линк, който отваря разговора с клиента тук (за влезли агенти):
        </p>
        <code className="mt-2 block rounded-md bg-muted px-2 py-1.5 text-[12px] break-all">{linkPattern}</code>
      </section>
    </div>
  );
}
