"use client";

import { useActionState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { login } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState(login, { error: null });
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <div className="space-y-1.5">
        <Label htmlFor="email">Имейл</Label>
        <Input id="email" name="email" type="email" autoComplete="username" required autoFocus={!state.email} defaultValue={state.email} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">Парола</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" required autoFocus={!!state.email} />
      </div>
      {state.error && <p className="text-[13px] text-red-600">{state.error}</p>}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending && <Loader2 className="size-4 animate-spin" />}
        Влез
      </Button>
    </form>
  );
}
