"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { OPEN_SECTIONS_COOKIE } from "@/lib/inbox/filters";
import { Collapse } from "./store-tree";

function saveOpen(id: string, open: boolean) {
  const m = document.cookie.match(new RegExp(`(?:^|; )${OPEN_SECTIONS_COOKIE}=([^;]*)`));
  const set = new Set(m ? decodeURIComponent(m[1]).split(",").filter(Boolean) : []);
  // "id" = opened, "!id" = closed; a section with neither uses its default.
  set.delete(id);
  set.delete(`!${id}`);
  set.add(open ? id : `!${id}`);
  document.cookie = `${OPEN_SECTIONS_COOKIE}=${encodeURIComponent([...set].join(","))}; path=/; max-age=31536000; samesite=lax`;
}

/** A sidebar section that folds like a dropdown; the choice is remembered across refreshes. */
export function FoldSection({
  id,
  title,
  action,
  initialOpen,
  children,
}: {
  id: string;
  title: string;
  action?: React.ReactNode;
  initialOpen: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(initialOpen);
  const toggle = () => {
    setOpen(!open);
    saveOpen(id, !open);
  };
  return (
    <div className="space-y-0.5">
      <div className="group/fold flex h-7 items-center justify-between rounded-md pr-1 pl-2.5 hover:bg-black/[0.03]">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className="flex h-full flex-1 items-center gap-1 text-left text-[11px] font-semibold tracking-wider text-muted-foreground uppercase hover:text-foreground"
        >
          {title}
          <ChevronRight className={cn("size-3 transition-transform duration-200", open && "rotate-90")} />
        </button>
        {action}
      </div>
      <Collapse open={open}>{children}</Collapse>
    </div>
  );
}
