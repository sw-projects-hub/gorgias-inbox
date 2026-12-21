"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { requestFromCrm } from "@/app/(app)/inbox/crm-actions";

/** "Заявка към CRM": a replacement or return for a person in the CRM to approve. Nothing ships from here. */
export function CrmRequestButton({ conversationId, orderNumber, email }: { conversationId: string; orderNumber: string; email: string | null }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"replacement" | "return">("replacement");
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="text-[11px] font-medium text-sky-700 hover:underline">
        Заявка към CRM
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Заявка към CRM · {orderNumber}</DialogTitle>
            <DialogDescription>CRM-ът отваря задача, а човек там я одобрява. Оттук нищо не се изпраща и не се връщат пари.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            {(["replacement", "return"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setKind(k)}
                className={cn("rounded-lg border p-2.5 text-left text-sm", kind === k ? "border-sky-400 ring-2 ring-sky-200" : "hover:border-zinc-300")}
              >
                {k === "replacement" ? "Замяна / нова пратка" : "Връщане"}
              </button>
            ))}
          </div>
          <Textarea rows={4} placeholder="Защо? Напр. „Пратката е пристигнала повредена, снимки в разговора“" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Откажи
            </Button>
            <Button
              disabled={pending || reason.trim().length < 5}
              onClick={() =>
                start(async () => {
                  const r = await requestFromCrm({ conversationId, orderNumber, email, kind, reason });
                  if (!r.ok) return void toast.error(r.error);
                  toast.success("Заявката е в CRM-а. Човек там ще я одобри.");
                  setOpen(false);
                  setReason("");
                })
              }
            >
              Изпрати заявката
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
