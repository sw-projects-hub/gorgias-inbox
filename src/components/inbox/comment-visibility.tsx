"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, ExternalLink, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { setCommentHidden } from "@/app/(app)/inbox/actions";

/** Under a customer's comment: hidden/deleted state, Hide/Show (like Gorgias' Hide button), and a link to the comment. */
export function CommentControls({
  messageId,
  hidden,
  deleted,
  link,
  network,
}: {
  messageId: string;
  hidden: boolean;
  deleted: boolean;
  link: string | null;
  network: "Facebook" | "Instagram";
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const toggle = () =>
    start(async () => {
      const res = await setCommentHidden(messageId, !hidden);
      if ("error" in res) toast.error(`Не стана: ${res.error}`);
      else {
        toast.success(hidden ? `Коментарът отново се вижда в ${network}` : `Коментарът е скрит в ${network}`);
        router.refresh();
      }
    });

  return (
    <span className="inline-flex items-center gap-1.5">
      {deleted ? (
        <span className="inline-flex items-center gap-1 rounded bg-zinc-100 px-1.5 py-px text-[10.5px] font-medium text-zinc-600">
          <Trash2 className="size-3" /> Изтрит в {network}
        </span>
      ) : (
        <>
          {hidden && (
            <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-px text-[10.5px] font-medium text-amber-800">
              <EyeOff className="size-3" /> Скрит
            </span>
          )}
          <button
            type="button"
            onClick={toggle}
            disabled={pending}
            title={
              hidden
                ? `Покажи коментара на всички в ${network}`
                : `Скрий коментара в ${network}: вижда го само авторът и приятелите му`
            }
            className={cn(
              "inline-flex items-center gap-1 rounded px-1 py-px font-medium transition-colors hover:bg-black/5 hover:text-foreground disabled:opacity-60",
            )}
          >
            {pending ? <Loader2 className="size-3 animate-spin" /> : hidden ? <Eye className="size-3" /> : <EyeOff className="size-3" />}
            {pending ? (hidden ? "Показвам…" : "Скривам…") : hidden ? "Покажи" : "Скрий"}
          </button>
        </>
      )}
      {link && (
        <a
          href={link}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded px-1 py-px transition-colors hover:bg-black/5 hover:text-foreground"
          title={`Отвори коментара в ${network}`}
        >
          <ExternalLink className="size-3" /> Виж
        </a>
      )}
    </span>
  );
}
