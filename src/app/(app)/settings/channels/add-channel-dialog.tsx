"use client";

import { useState, useTransition } from "react";
import { ArrowLeft, Info, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { CHANNEL_META, ChannelIcon } from "@/components/channel-icon";
import type { ChannelProvider, ChannelType } from "@/db/schema";
import { createChannel } from "./actions";

const TYPES: { type: ChannelType; hint: string }[] = [
  { type: "email", hint: "Gmail, Outlook, всеки IMAP адрес или имейл от Gorgias" },
  { type: "facebook_messenger", hint: "Лични съобщения към твоята Facebook страница" },
  { type: "instagram_dm", hint: "Директни съобщения в Instagram" },
  { type: "facebook_comments", hint: "Коментари под постове и реклами във Facebook" },
  { type: "instagram_comments", hint: "Коментари под постове и рийлс в Instagram" },
];

const EMAIL_PROVIDERS: { id: ChannelProvider; label: string; hint: string }[] = [
  { id: "gmail", label: "Gmail / Google Workspace", hint: "Вход с Google (OAuth)" },
  { id: "outlook", label: "Outlook / Microsoft 365", hint: "Вход с Microsoft (OAuth)" },
  { id: "imap", label: "Друг (IMAP / SMTP)", hint: "Сървър, порт, потребител и парола" },
  { id: "gorgias", label: "Gorgias", hint: "Изтегляне през Gorgias API" },
];

const COLORS = ["#2563eb", "#7c3aed", "#0866ff", "#e1306c", "#10b981", "#f97316", "#0ea5e9", "#71717a"];

type Field = { key: string; label: string; placeholder?: string; type?: string };

function configFields(type: ChannelType, provider: ChannelProvider): Field[] {
  if (type !== "email") return [];
  if (provider === "imap")
    return [
      { key: "imapHost", label: "IMAP сървър", placeholder: "imap.mystore.bg" },
      { key: "imapPort", label: "IMAP порт", placeholder: "993" },
      { key: "smtpHost", label: "SMTP сървър", placeholder: "smtp.mystore.bg" },
      { key: "smtpPort", label: "SMTP порт", placeholder: "465" },
      { key: "username", label: "Потребител", placeholder: "support@mystore.bg" },
    ];
  if (provider === "gorgias")
    return [
      { key: "gorgiasDomain", label: "Gorgias домейн", placeholder: "mystore.gorgias.com" },
      { key: "gorgiasUser", label: "Gorgias потребител (имейл)", placeholder: "you@mystore.bg" },
    ];
  return [];
}

export function AddChannelDialog({ presetType, compact }: { presetType?: ChannelType; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<ChannelType | null>(presetType ?? null);
  const [provider, setProvider] = useState<ChannelProvider>("gmail");
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [color, setColor] = useState(COLORS[0]);
  const [config, setConfig] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  const reset = () => {
    setType(presetType ?? null);
    setProvider("gmail");
    setName("");
    setAddress("");
    setConfig({});
  };

  const pickType = (t: ChannelType) => {
    setType(t);
    setProvider(t === "email" ? "gmail" : "meta");
    setColor(t === "email" ? COLORS[0] : t.startsWith("instagram") ? "#e1306c" : "#0866ff");
  };

  const submit = () =>
    start(async () => {
      if (!type) return;
      const res = await createChannel({ type, provider: type === "email" ? provider : "meta", name, address, color, config });
      if ("error" in res) return void toast.error(res.error);
      toast.success("Каналът е добавен");
      setOpen(false);
      reset();
    });

  const isEmail = type === "email";

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o && presetType) pickType(presetType);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        {compact ? (
          <Button variant="ghost" size="xs" className="text-muted-foreground">
            <Plus />
            Добави
          </Button>
        ) : (
          <Button className="bg-indigo-600 hover:bg-indigo-700">
            <Plus />
            Добави канал
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        {!type ? (
          <>
            <DialogHeader>
              <DialogTitle>Добави канал</DialogTitle>
              <DialogDescription>Откъде идват съобщенията?</DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              {TYPES.map(({ type: t, hint }) => (
                <button
                  key={t}
                  onClick={() => pickType(t)}
                  className="flex items-center gap-3 rounded-xl border p-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50/40"
                >
                  <ChannelIcon type={t} boxed className="size-9" />
                  <div>
                    <div className="text-sm font-medium">{CHANNEL_META[t].label}</div>
                    <div className="text-xs text-muted-foreground">{hint}</div>
                  </div>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <div className="flex items-center gap-2">
                {!presetType && (
                  <button onClick={() => setType(null)} className="-ml-1 rounded p-1 text-muted-foreground hover:bg-muted" aria-label="Назад">
                    <ArrowLeft className="size-4" />
                  </button>
                )}
                <ChannelIcon type={type} boxed />
                <DialogTitle>{CHANNEL_META[type].label}</DialogTitle>
              </div>
            </DialogHeader>

            <div className="space-y-4">
              {isEmail && (
                <div className="space-y-1.5">
                  <Label>Доставчик</Label>
                  <div className="grid grid-cols-2 gap-2">
                    {EMAIL_PROVIDERS.map((p) => (
                      <button
                        key={p.id}
                        onClick={() => setProvider(p.id)}
                        className={cn(
                          "rounded-lg border p-2.5 text-left transition",
                          provider === p.id ? "border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-500" : "hover:bg-muted/60",
                        )}
                      >
                        <div className="text-[13px] font-medium">{p.label}</div>
                        <div className="text-[11px] text-muted-foreground">{p.hint}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="ch-name">Име в приложението</Label>
                  <Input
                    id="ch-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={isEmail ? "Support" : "MyStore BG"}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ch-address">{isEmail ? "Имейл адрес" : type.startsWith("instagram") ? "Instagram профил" : "Facebook страница"}</Label>
                  <Input
                    id="ch-address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder={isEmail ? "support@mystore.bg" : type.startsWith("instagram") ? "@mystore.bg" : "facebook.com/mystore"}
                  />
                </div>
              </div>

              {configFields(type, provider).length > 0 && (
                <div className="grid grid-cols-2 gap-3">
                  {configFields(type, provider).map((f) => (
                    <div key={f.key} className="space-y-1.5">
                      <Label htmlFor={f.key}>{f.label}</Label>
                      <Input
                        id={f.key}
                        value={config[f.key] ?? ""}
                        onChange={(e) => setConfig((c) => ({ ...c, [f.key]: e.target.value }))}
                        placeholder={f.placeholder}
                      />
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                <Label>Цвят</Label>
                <div className="flex gap-1.5">
                  {COLORS.map((c) => (
                    <button
                      key={c}
                      onClick={() => setColor(c)}
                      className={cn("size-6 rounded-full ring-offset-2 transition", color === c && "ring-2")}
                      style={{ backgroundColor: c, ["--tw-ring-color" as string]: c }}
                      aria-label={c}
                    />
                  ))}
                </div>
              </div>

              <div className="flex gap-2 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
                <Info className="mt-px size-3.5 shrink-0" />
                <span>
                  {isEmail && provider === "gorgias"
                    ? "Каналът се записва сега. API ключът и изтеглянето на тикетите от Gorgias са следващата стъпка – ключът няма да се пази в браузъра."
                    : isEmail && provider === "imap"
                      ? "Каналът се записва сега. Паролата и реалната синхронизация се добавят в следващата стъпка, заедно с криптирано съхранение."
                      : isEmail
                        ? "Каналът се записва сега. Входът с OAuth и реалната синхронизация са следващата стъпка."
                        : "Каналът се записва сега. Входът с Facebook (Meta) и синхронизацията са следващата стъпка."}
                </span>
              </div>

              <Button className="w-full bg-indigo-600 hover:bg-indigo-700" disabled={pending || !name.trim() || !address.trim()} onClick={submit}>
                Добави канала
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
