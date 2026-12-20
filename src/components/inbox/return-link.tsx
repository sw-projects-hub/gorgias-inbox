"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Ban, CalendarClock, Loader2, PackageOpen, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { makeReturnLink, returnOrdersFor } from "@/app/(app)/returns/actions";
import type { ReturnOrderOption } from "@/lib/returns/service";

const day = (iso: string) => new Date(iso).toLocaleDateString("bg-BG", { day: "numeric", month: "short" });

/**
 * The composer's return-form button: pick the order, and the link with a sentence in the customer's
 * language goes into the reply box (nothing is sent until the agent sends the reply).
 */
export function ReturnLinkButton({ conversationId, onInsert }: { conversationId: string; onInsert: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [orders, setOrders] = useState<ReturnOrderOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [making, setMaking] = useState<string | null>(null);

  const load = async () => {
    setOrders(null);
    setError(null);
    const r = await returnOrdersFor(conversationId);
    if (!r.ok) return setError(r.error);
    setOrders(r.orders);
  };

  const make = async (o: ReturnOrderOption) => {
    setMaking(o.id);
    const r = await makeReturnLink(conversationId, o.id);
    setMaking(null);
    if (!r.ok) return void toast.error(r.error);
    onInsert(r.message);
    setOpen(false);
    toast.success(`Линкът за ${o.name} е в отговора`, { description: "Изпрати отговора, когато си готов." });
  };

  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) void load();
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="Форма за връщане / замяна">
              <PackageOpen className="size-3.5" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Форма за връщане / замяна</TooltipContent>
      </Tooltip>
      <PopoverContent side="top" align="start" className="w-96 p-0">
        <div className="border-b px-3 py-2.5">
          <div className="text-sm font-semibold">Форма за връщане / замяна</div>
          <p className="text-xs text-muted-foreground">Избери поръчката: линкът влиза в отговора на езика на клиента.</p>
        </div>
        <div className="max-h-80 overflow-y-auto p-1.5">
          {error ? (
            <p className="p-3 text-xs text-red-700">{error}</p>
          ) : !orders ? (
            <div className="flex items-center justify-center gap-2 p-6 text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Търся поръчките…
            </div>
          ) : !orders.length ? (
            <p className="p-4 text-center text-xs text-muted-foreground">Не намирам поръчки на този клиент (по имейл или номер в разговора).</p>
          ) : (
            orders.map((o) => (
              <button
                key={o.id}
                type="button"
                disabled={!!making}
                onClick={() => void make(o)}
                className="flex w-full items-start gap-3 rounded-lg p-2.5 text-left transition hover:bg-muted disabled:opacity-60"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-sm font-medium">
                    {o.name}
                    <span className="truncate text-xs font-normal text-muted-foreground">{o.shopName}</span>
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                    <span className="text-muted-foreground">
                      поръчана {day(o.createdAt)} · {o.items} арт.
                    </span>
                    {o.window === "open" && (
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <CalendarClock className="size-3" /> може до {day(o.deadline!)}
                      </span>
                    )}
                    {o.window === "closed" && (
                      <span className="inline-flex items-center gap-1 text-red-700">
                        <Ban className="size-3" /> срокът изтече на {day(o.deadline!)}
                      </span>
                    )}
                    {o.window === "not_delivered" && (
                      <span className="inline-flex items-center gap-1 text-amber-700">
                        <Truck className="size-3" /> не е потвърдена доставка
                      </span>
                    )}
                    {o.blocked > 0 && <span className="text-muted-foreground">· {o.blocked} не се връщат (бански)</span>}
                  </span>
                  {o.existing && (
                    <span className="mt-1 inline-block rounded bg-indigo-50 px-1.5 py-px text-[11px] text-indigo-700">
                      Вече има заявка {o.existing.number}
                    </span>
                  )}
                </span>
                <span className={cn("mt-0.5 shrink-0 text-xs font-medium", o.window === "closed" ? "text-muted-foreground" : "text-indigo-600")}>
                  {making === o.id ? <Loader2 className="size-4 animate-spin" /> : "Създай линк"}
                </span>
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
