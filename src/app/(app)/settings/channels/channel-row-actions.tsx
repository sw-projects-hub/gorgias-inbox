"use client";

import { useState, useTransition } from "react";
import { Check, MoreHorizontal, Pencil, Plus, Store, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { deleteChannel, renameChannel, setChannelStore } from "./actions";

export function ChannelRowActions({
  id,
  name,
  storeId,
  stores,
}: {
  id: string;
  name: string;
  storeId: string | null;
  stores: { id: string; name: string; color: string }[];
}) {
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const move = (target: Parameters<typeof setChannelStore>[1], label: string) =>
    start(async () => {
      const r = await setChannelStore(id, target);
      if ("error" in r) toast.error(r.error);
      else toast.success(label);
    });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Още">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => {
              const next = window.prompt("Ново име на канала", name);
              if (next && next.trim() && next !== name) start(async () => {
                  await renameChannel(id, next);
                  toast.success("Преименуван");
                });
            }}
          >
            <Pencil />
            Преименувай
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Store />
              Премести в магазин
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-56">
              {stores.map((st) => (
                <DropdownMenuItem key={st.id} onSelect={() => move({ storeId: st.id }, `Преместен в ${st.name}`)}>
                  <span className="size-2 rounded-full" style={{ backgroundColor: st.color }} />
                  <span className="flex-1 truncate">{st.name}</span>
                  {st.id === storeId && <Check className="size-3.5" />}
                </DropdownMenuItem>
              ))}
              {stores.length > 0 && <DropdownMenuSeparator />}
              <DropdownMenuItem
                onSelect={() => {
                  const n = window.prompt("Име на новия магазин (напр. CavoWear - Slovakia)");
                  if (n?.trim()) move({ newStore: n }, `Създаден „${n.trim()}“`);
                }}
              >
                <Plus />
                Нов магазин…
              </DropdownMenuItem>
              {storeId && (
                <DropdownMenuItem onSelect={() => move({ storeId: null }, "Махнат от магазина")}>Без магазин</DropdownMenuItem>
              )}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setConfirm(true)}>
            <Trash2 />
            Премахни
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Премахни „{name}“?</AlertDialogTitle>
            <AlertDialogDescription>
              Каналът и всички негови разговори ще бъдат изтрити от приложението. Това не може да се върне.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отказ</AlertDialogCancel>
            <AlertDialogAction
              disabled={pending}
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() =>
                start(async () => {
                  await deleteChannel(id);
                  toast.success("Каналът е премахнат");
                })
              }
            >
              Премахни
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
