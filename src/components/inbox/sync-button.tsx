"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { syncNow } from "@/app/(app)/inbox/actions";

const INTERVAL_MS = 60_000;
/** While history or messages are still loading, runs back to back with this pause. */
const CATCH_UP_MS = 1_500;

/**
 * Pulls changes from Gorgias every minute while the inbox is open, plus on demand. While older
 * tickets or messages are still coming in, it keeps going in short time-boxed runs until done.
 */
export function SyncButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Date | null>(null);
  const busyRef = useRef(false);
  const [catchingUp, setCatchingUp] = useState(false);
  const again = useRef<ReturnType<typeof setTimeout> | null>(null);

  const run = useCallback(
    async (manual: boolean) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      try {
        const res = await syncNow(manual);
        setCatchingUp(res.ok && res.more);
        if (res.ok) {
          setLast(new Date());
          if (res.changed > 0) router.refresh();
          if (res.more) {
            if (again.current) clearTimeout(again.current);
            again.current = setTimeout(() => window.dispatchEvent(new Event("gorgias:sync")), CATCH_UP_MS);
          }
          if (manual) toast.success(res.changed ? `Обновени ${res.changed} разговора` : "Всичко е актуално");
        } else if (manual && res.error !== "already-running") {
          toast.error(`Синхронизацията не успя: ${res.error}`);
        }
      } catch {
        if (manual) toast.error("Синхронизацията не успя.");
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [router],
  );
  // Catch-up runs and "Зареди по-стари" in the list ask for a run through this event.
  useEffect(() => {
    const kick = () => run(false);
    window.addEventListener("gorgias:sync", kick);
    return () => window.removeEventListener("gorgias:sync", kick);
  }, [run]);

  useEffect(() => {
    const first = setTimeout(() => run(false), 1500);
    const t = setInterval(() => document.visibilityState === "visible" && run(false), INTERVAL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      if (again.current) clearTimeout(again.current);
    };
  }, [run]);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          onClick={() => run(true)}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-black/5 hover:text-foreground"
          aria-label="Синхронизирай с Gorgias"
        >
          <RefreshCw className={cn("size-3.5", (busy || catchingUp) && "animate-spin")} />
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {catchingUp ? "Тегли по-стари разговори и съобщения…" : "Синхронизирай с Gorgias"}
        {last && <span className="ml-1 opacity-60">· {last.toLocaleTimeString("bg-BG", { hour: "2-digit", minute: "2-digit" })}</span>}
      </TooltipContent>
    </Tooltip>
  );
}
