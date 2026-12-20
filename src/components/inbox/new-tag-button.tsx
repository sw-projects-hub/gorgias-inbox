"use client";

import { useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { createTag } from "@/app/(app)/inbox/actions";

export const TAG_SWATCHES = ["#ef4444", "#f97316", "#eab308", "#10b981", "#0ea5e9", "#3b82f6", "#8b5cf6", "#ec4899", "#71717a"];

export function NewTagButton() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState(TAG_SWATCHES[5]);
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      const res = await createTag(name, color);
      if ("error" in res) return void toast.error(res.error);
      toast.success(`Таг „${name.trim()}“ е създаден`);
      setName("");
      setOpen(false);
    });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button className="rounded p-0.5 text-muted-foreground hover:bg-black/5 hover:text-foreground" aria-label="Нов таг">
          <Plus className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 space-y-3 p-3">
        <div className="text-sm font-medium">Нов таг</div>
        <Input
          autoFocus
          placeholder="напр. Чака наличност"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && name.trim() && submit()}
        />
        <div className="flex flex-wrap gap-1.5">
          {TAG_SWATCHES.map((c) => (
            <button
              key={c}
              onClick={() => setColor(c)}
              className={cn("size-6 rounded-full ring-offset-2 transition", color === c && "ring-2")}
              style={{ backgroundColor: c, ["--tw-ring-color" as string]: c }}
              aria-label={c}
            />
          ))}
        </div>
        <Button className="w-full" size="sm" disabled={!name.trim() || pending} onClick={submit}>
          Създай
        </Button>
      </PopoverContent>
    </Popover>
  );
}
