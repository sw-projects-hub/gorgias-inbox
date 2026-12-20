"use client";

import { useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { FlaskConical, Loader2, RotateCcw } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { resetTestMode, toggleTestMode } from "@/app/(app)/test-mode-actions";

/** After a switch, pages showing a conversation or a store filter of the other mode start over. */
function landing(pathname: string) {
  if (pathname.startsWith("/inbox")) return "/inbox";
  if (pathname.startsWith("/returns")) return "/returns";
  return null;
}

/** The flask in the rail: a switch for test mode, amber while it's on. */
export function TestModeSwitch({ on }: { on: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();

  const toggle = (v: boolean) =>
    start(async () => {
      await toggleTestMode(v);
      toast(v ? "Тест мод е включен: виждаш само фалшиви кейсове" : "Тест мод е изключен", { duration: 2500 });
      const to = landing(pathname);
      if (to) router.push(to);
      router.refresh();
    });

  const reset = () =>
    start(async () => {
      if (!confirm("Да изтрия ли всичко направено в тест мод и да създам фалшивите кейсове наново?")) return;
      await resetTestMode();
      toast.success("Тест данните са създадени наново");
      const to = landing(pathname);
      if (to) router.push(to);
      router.refresh();
    });

  return (
    <Popover>
      <PopoverTrigger
        aria-label={on ? "Тест мод е включен" : "Тест мод"}
        className={cn(
          "relative flex size-10 items-center justify-center rounded-xl transition-colors",
          on ? "bg-amber-400 text-amber-950 shadow-[0_0_16px_rgba(251,191,36,0.5)]" : "text-zinc-500 hover:bg-white/10 hover:text-white",
        )}
      >
        {pending ? <Loader2 className="size-[18px] animate-spin" /> : <FlaskConical className="size-[18px]" />}
      </PopoverTrigger>
      <PopoverContent side="right" align="end" className="w-72 space-y-3">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">Тест мод</div>
            <p className="text-xs text-muted-foreground">
              Приложението показва само „Тест магазин“ с фалшиви клиенти и поръчки. Нищо не стига до Gorgias, Shopify или клиенти.
            </p>
          </div>
          <Switch checked={on} disabled={pending} onCheckedChange={toggle} aria-label="Тест мод" />
        </div>
        {on && (
          <Button size="sm" variant="outline" className="w-full" disabled={pending} onClick={reset}>
            <RotateCcw /> Започни отначало с нови тест кейсове
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** The amber strip on top of every page while test mode is on. */
export function TestModeBanner() {
  return (
    <div className="flex h-7 shrink-0 items-center justify-center gap-2 bg-amber-400 text-[12px] font-medium text-amber-950">
      <FlaskConical className="size-3.5" />
      Тест мод: фалшиви кейсове и поръчки. Нищо не се праща наистина.
    </div>
  );
}
