"use client";

import { useTransition } from "react";
import { addDays, addHours, nextMonday, setHours, startOfHour } from "date-fns";
import { AlarmClock, Check, Flag, Tag as TagIcon, UserRound } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PRIORITY_LABELS } from "@/lib/inbox/filters";
import type { Agent, Priority, Tag } from "@/db/schema";
import { addTag, assign, removeTag, setPriority, snooze } from "@/app/(app)/inbox/actions";
import { AgentDot, PriorityIcon } from "./bits";

type Run = (fn: () => Promise<unknown>, ok?: string) => void;

export function useRun(): [Run, boolean] {
  const [pending, start] = useTransition();
  const run: Run = (fn, ok) =>
    start(async () => {
      try {
        await fn();
        if (ok) toast.success(ok);
      } catch (e) {
        console.error(e);
        toast.error("Нещо се обърка. Опитай пак.");
      }
    });
  return [run, pending];
}

function IconTrigger({ label, children, ...rest }: { label: string; children: React.ReactNode } & React.ComponentProps<typeof Button>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={label} {...rest}>
            {children}
          </Button>
        </DropdownMenuTrigger>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function AssignMenu({
  ids,
  agents,
  current,
  trigger,
}: {
  ids: string[];
  agents: Agent[];
  current?: string | null;
  trigger?: React.ReactNode;
}) {
  const [run] = useRun();
  return (
    <DropdownMenu>
      {trigger ?? (
        <IconTrigger label="Възложи">
          <UserRound />
        </IconTrigger>
      )}
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>Възложи на</DropdownMenuLabel>
        {agents.map((a) => (
          <DropdownMenuItem key={a.id} onSelect={() => run(() => assign(ids, a.id), `Възложено на ${a.name}`)}>
            <AgentDot name={a.name} color={a.color} />
            {a.name}
            {current === a.id && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => run(() => assign(ids, null))}>
          <span className="size-5 rounded-full border border-dashed" />
          Без отговорник
          {current === null && <Check className="ml-auto" />}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function PriorityMenu({ ids, current, trigger }: { ids: string[]; current?: Priority; trigger?: React.ReactNode }) {
  const [run] = useRun();
  return (
    <DropdownMenu>
      {trigger ?? (
        <IconTrigger label="Приоритет">
          <Flag />
        </IconTrigger>
      )}
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel>Приоритет</DropdownMenuLabel>
        {(["urgent", "high", "normal", "low"] as Priority[]).map((p) => (
          <DropdownMenuItem key={p} onSelect={() => run(() => setPriority(ids, p))}>
            <PriorityIcon value={p} />
            {PRIORITY_LABELS[p]}
            {current === p && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function TagMenu({
  ids,
  tags,
  applied,
  trigger,
}: {
  ids: string[];
  tags: Tag[];
  /** Tag ids every target already has (checked). */
  applied: string[];
  trigger?: React.ReactNode;
}) {
  const [run] = useRun();
  return (
    <DropdownMenu>
      {trigger ?? (
        <IconTrigger label="Тагове">
          <TagIcon />
        </IconTrigger>
      )}
      <DropdownMenuContent align="end" className="max-h-80 w-56 overflow-y-auto">
        <DropdownMenuLabel>Тагове</DropdownMenuLabel>
        {tags.map((t) => {
          const on = applied.includes(t.id);
          return (
            <DropdownMenuCheckboxItem
              key={t.id}
              checked={on}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={() => run(() => (on ? removeTag(ids, t.id) : addTag(ids, t.id)))}
            >
              <span className="size-2 rounded-full" style={{ backgroundColor: t.color }} />
              {t.name}
            </DropdownMenuCheckboxItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SnoozeMenu({ ids, trigger, onDone }: { ids: string[]; trigger?: React.ReactNode; onDone?: () => void }) {
  const [run] = useRun();
  const now = new Date();
  const options = [
    { label: "След 3 часа", at: startOfHour(addHours(now, 3)) },
    { label: "Утре в 9:00", at: setHours(startOfHour(addDays(now, 1)), 9) },
    { label: "След 3 дни", at: setHours(startOfHour(addDays(now, 3)), 9) },
    { label: "Следващия понеделник", at: setHours(startOfHour(nextMonday(now)), 9) },
  ];
  return (
    <DropdownMenu>
      {trigger ?? (
        <IconTrigger label="Отложи">
          <AlarmClock />
        </IconTrigger>
      )}
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>Отложи до</DropdownMenuLabel>
        {options.map((o) => (
          <DropdownMenuItem
            key={o.label}
            onSelect={() =>
              run(async () => {
                await snooze(ids, o.at.toISOString());
                onDone?.();
              }, "Отложено")
            }
          >
            {o.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
