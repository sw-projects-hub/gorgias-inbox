"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Copy,
  ExternalLink,
  Lock,
  MoreHorizontal,
  Pencil,
  PlugZap,
  Plus,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { PublicShop } from "@/lib/shopify/shops";
import {
  addShopifyShop,
  editShopifyShop,
  removeShopifyShop,
  testShopifyShop,
} from "./shopify-actions";

type StoreOption = { id: string; name: string; color: string };

const SHOPIFY_APP_NAME = "Multi Emails - App";

/**
 * Everything the app reads now plus what the planned order tools need (cancel, tags, notes, edits,
 * returns/exchanges, fulfillment), so the app doesn't have to be re-approved on every store later.
 */
const SHOPIFY_SCOPES = [
  ["read_orders", "четене на поръчки"],
  ["write_orders", "отказ, тагове, бележки по поръчка"],
  ["read_all_orders", "поръчки по-стари от 60 дни"],
  ["read_order_edits", "редакция на поръчка"],
  ["write_order_edits", "редакция на поръчка"],
  ["read_customers", "клиенти"],
  ["write_customers", "тагове и бележки на клиента"],
  ["read_products", "продукти при редакция и замяна"],
  ["read_inventory", "наличности при редакция и замяна"],
  ["read_locations", "складове при отказ и връщане"],
  ["read_merchant_managed_fulfillment_orders", "изпращане"],
  [
    "write_merchant_managed_fulfillment_orders",
    "задържане и пускане на изпращане",
  ],
  ["read_returns", "връщания"],
  ["write_returns", "връщане и замяна"],
  ["read_draft_orders", "нови поръчки за замяна"],
  ["write_draft_orders", "нови поръчки за замяна"],
] as const;
const SCOPES_TEXT = SHOPIFY_SCOPES.map(([s]) => s).join(",");

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="h-7 shrink-0 text-xs"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        toast.success(`${label} е копирано`);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check className="text-emerald-600" /> : <Copy />}{" "}
      {done ? "Копирано" : "Копирай"}
    </Button>
  );
}

/** Ready-to-copy app name and scopes for creating the app in the Dev Dashboard. */
function AppSetup({ open }: { open: boolean }) {
  return (
    <details
      open={open}
      className="group mb-4 rounded-xl border bg-background shadow-xs"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold select-none [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-4 text-muted-foreground transition-transform group-open:rotate-90" />
        Как да свържа нов магазин
        <span className="text-xs font-normal text-muted-foreground">
          · приложение в Dev Dashboard, scopes, достъп
        </span>
      </summary>
      <div className="space-y-3 border-t px-4 pt-3 pb-4">
        <ol className="list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
          <li>
            Отвори{" "}
            <a
              href="https://dev.shopify.com/dashboard"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 text-indigo-600 hover:underline"
            >
              Dev Dashboard <ExternalLink className="size-3" />
            </a>{" "}
            → Create app, с това име:
          </li>
        </ol>
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-2.5 py-1.5 font-mono text-[12.5px]">
            {SHOPIFY_APP_NAME}
          </code>
          <CopyButton text={SHOPIFY_APP_NAME} label="Името" />
        </div>
        <ol
          start={2}
          className="list-decimal space-y-1 pl-4 text-xs text-muted-foreground"
        >
          <li>
            В <b>Versions → Access → Scopes</b> постави тези scopes (вече са и
            за бъдещите функции: отказ, тагове, бележки, редакция, връщане и
            замяна), после <b>Release</b>:
          </li>
        </ol>
        <div className="flex items-start gap-2">
          <code className="min-w-0 flex-1 rounded-md bg-muted px-2.5 py-1.5 font-mono text-[11.5px] leading-relaxed break-all">
            {SCOPES_TEXT}
          </code>
          <CopyButton text={SCOPES_TEXT} label="Scopes" />
        </div>
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none hover:text-foreground">
            За какво е всеки scope
          </summary>
          <ul className="mt-2 grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
            {SHOPIFY_SCOPES.map(([s, why]) => (
              <li key={s} className="flex gap-1.5">
                <code className="font-mono text-[11px] text-foreground">
                  {s}
                </code>
                <span>· {why}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2">
            <b>read_all_orders</b> е „защитен“: в Dev Dashboard може да поиска
            кратко обяснение защо ти трябва (напр. „support history for our own
            stores“). Без него се виждат само поръчките от последните 60 дни.
          </p>
        </details>
        <ol
          start={3}
          className="list-decimal space-y-1 pl-4 text-xs text-muted-foreground"
        >
          <li>
            В <b>Settings → Access requests</b>: при{" "}
            <b>Protected customer data access</b> натисни <b>Manage</b>, избери
            ниво 1 и полетата <b>Name, Email, Phone, Address</b> и натисни{" "}
            <b>Request access</b> (одобрява се веднага). Без това Shopify не
            дава поръчките. Там поискай и <b>read_all_orders</b>, ако го има
            като отделна заявка.
          </li>
        </ol>
        <ol
          start={4}
          className="list-decimal space-y-1 pl-4 text-xs text-muted-foreground"
        >
          <li>
            Инсталирай приложението в магазина (Home → Install app), после от{" "}
            <b>Settings</b> на приложението копирай <b>Client ID</b> и{" "}
            <b>Client secret</b> и ги сложи тук с „Добави магазин“.
          </li>
        </ol>
      </div>
    </details>
  );
}

export function ShopifyShops({
  shops,
  stores,
}: {
  shops: PublicShop[];
  stores: StoreOption[];
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  return (
    <section className="mb-10">
      <div className="mb-3 flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#95bf47]/15 text-[#5e8e3e]">
          <ShoppingBag className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">
            Shopify{" "}
            <span className="font-normal text-muted-foreground">
              · {shops.length} {shops.length === 1 ? "магазин" : "магазина"}
            </span>
          </h2>
          <p className="text-xs text-muted-foreground">
            Поръчките на клиента излизат вдясно в разговора: търсят се по имейла
            му и по номера на поръчка, ако го спомене.
          </p>
        </div>
        {!adding && (
          <Button
            size="sm"
            className="shrink-0 bg-indigo-600 hover:bg-indigo-700"
            onClick={() => setAdding(true)}
          >
            <Plus /> Добави магазин
          </Button>
        )}
      </div>

      <AppSetup open={shops.length === 0} />

      <div className="space-y-3">
        {shops.map((s) => (
          <ShopCard key={s.id} shop={s} stores={stores} />
        ))}
        {shops.length === 0 && !adding && (
          <div className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">
            Още няма свързан Shopify магазин.
          </div>
        )}
        {adding && (
          <div className="rounded-xl border-2 border-dashed border-indigo-200 bg-indigo-50/30 p-5">
            <div className="mb-1 text-sm font-semibold">
              Нов Shopify магазин
            </div>
            <p className="text-xs text-muted-foreground">
              Достъпът се проверява в Shopify, преди да се запише.
            </p>
            <ShopForm
              mode="add"
              stores={stores}
              onCancel={() => setAdding(false)}
              onDone={() => {
                setAdding(false);
                router.refresh();
              }}
            />
          </div>
        )}
      </div>
    </section>
  );
}

function ShopCard({
  shop,
  stores,
}: {
  shop: PublicShop;
  stores: StoreOption[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const store = stores.find((s) => s.id === shop.storeId);
  const handle = shop.shopDomain.replace(/\.myshopify\.com$/, "");

  const test = () =>
    start(async () => {
      const r = await testShopifyShop(shop.id);
      if (r.ok) toast.success(`Работи: ${r.name}`);
      else toast.error(r.error);
      router.refresh();
    });
  const remove = () =>
    start(async () => {
      if (
        !confirm(
          `Да махна ли ${shop.name} от приложението? В Shopify нищо не се променя.`,
        )
      )
        return;
      await removeShopifyShop(shop.id);
      toast.success("Махнат");
      router.refresh();
    });

  return (
    <div className="rounded-xl border bg-background p-4 shadow-xs">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">{shop.name}</span>
            {shop.lastError ? (
              <span className="inline-flex items-center gap-1 rounded bg-red-50 px-1.5 py-px text-[11px] font-medium text-red-700">
                <CircleAlert className="size-3" /> Грешка
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-px text-[11px] font-medium text-emerald-700">
                <CheckCircle2 className="size-3" /> Свързан
              </span>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            <a
              href={`https://admin.shopify.com/store/${handle}`}
              target="_blank"
              rel="noreferrer"
              className="hover:text-foreground hover:underline"
            >
              {shop.shopDomain}
            </a>
            {shop.primaryDomain && <span>· {shop.primaryDomain}</span>}
            {shop.currency && <span>· {shop.currency}</span>}
            <span>
              ·{" "}
              {shop.authType === "client"
                ? "Dev Dashboard приложение"
                : "Admin API токен"}
            </span>
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Магазин в кутията:</span>
            {store ? (
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: store.color }}
                />
                {store.name}
              </span>
            ) : (
              <span className="text-muted-foreground">
                не е избран (търси се във всички)
              </span>
            )}
          </div>
          {shop.lastError && (
            <p className="mt-2 rounded-lg bg-red-50 p-2 text-xs text-red-800">
              {shop.lastError}
            </p>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Още"
              disabled={pending}
            >
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setEditing(true)}>
              <Pencil /> Редактирай
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={test}>
              <PlugZap /> Провери връзката
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={remove}>
              <Trash2 /> Махни
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {editing && (
        <ShopForm
          mode="edit"
          shop={shop}
          stores={stores}
          onCancel={() => setEditing(false)}
          onDone={() => {
            setEditing(false);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function ShopForm({
  mode,
  shop,
  stores,
  onCancel,
  onDone,
}: {
  mode: "add" | "edit";
  shop?: PublicShop;
  stores: StoreOption[];
  onCancel: () => void;
  onDone: () => void;
}) {
  const [domain, setDomain] = useState(
    shop?.shopDomain.replace(/\.myshopify\.com$/, "") ?? "",
  );
  const [name, setName] = useState(shop?.name ?? "");
  const [storeId, setStoreId] = useState(shop?.storeId ?? "");
  const [authType, setAuthType] = useState<"client" | "token">(
    shop?.authType ?? "client",
  );
  const [clientId, setClientId] = useState(shop?.clientId ?? "");
  const [clientSecret, setClientSecret] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const id = shop?.id ?? "new";
  const handle = domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\.myshopify\.com.*$/, "")
    .replace(/\/.*$/, "");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const creds =
        mode === "add" || accessToken || clientSecret
          ? {
              authType,
              accessToken: accessToken || undefined,
              clientId,
              clientSecret: clientSecret || undefined,
            }
          : {};
      const r =
        mode === "add"
          ? await addShopifyShop({
              domain,
              name,
              storeId: storeId || null,
              authType,
              accessToken,
              clientId,
              clientSecret,
            })
          : await editShopifyShop(shop!.id, {
              name,
              storeId: storeId || null,
              ...creds,
            });
      if (!r.ok) return setError(r.error);
      setAccessToken("");
      setClientSecret("");
      toast.success(
        mode === "add"
          ? "Свързано. Поръчките ще излизат в разговорите."
          : "Запазено",
      );
      onDone();
    });
  };

  return (
    <form onSubmit={submit} className="mt-3 space-y-3" autoComplete="off">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`sd-${id}`}>Shopify магазин</Label>
          <div
            className={cn(
              "flex items-center rounded-lg border bg-background focus-within:ring-2 focus-within:ring-indigo-500/20",
              mode === "edit" && "bg-muted/50",
            )}
          >
            <input
              id={`sd-${id}`}
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="mystore"
              className="h-8 min-w-0 flex-1 bg-transparent pl-2.5 text-sm outline-none disabled:text-muted-foreground"
              disabled={mode === "edit"}
              required
            />
            <span className="pr-2.5 text-sm text-muted-foreground">
              .myshopify.com
            </span>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`sn-${id}`}>Име (по желание)</Label>
          <Input
            id={`sn-${id}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="взима се от Shopify"
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor={`ss-${id}`}>Кой магазин в кутията е</Label>
          <select
            id={`ss-${id}`}
            value={storeId}
            onChange={(e) => setStoreId(e.target.value)}
            className="h-8 w-full rounded-lg border bg-background px-2 text-sm outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="">Не е избран — търси се във всички</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value="new">
              ＋ Нов магазин само в приложението (без Gorgias)
            </option>
          </select>
          <p className="text-[11px] text-muted-foreground">
            {storeId === "new"
              ? "Прави магазин с името на Shopify магазина. После можеш да го сложиш в профили, да го преименуваш в „Магазини“ и да го вържеш към Gorgias, когато поискаш."
              : "Разговорите от този магазин показват първо неговите поръчки. Останалите магазини също се проверяват."}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <div className="inline-flex rounded-lg bg-muted p-0.5 text-xs">
          {(
            [
              ["client", "Client ID + secret"],
              ["token", "Admin API токен"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              onClick={() => setAuthType(v)}
              className={cn(
                "rounded-md px-2.5 py-1 font-medium transition-colors",
                authType === v
                  ? "bg-background shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {authType === "client" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`ci-${id}`}>Client ID</Label>
              <Input
                id={`ci-${id}`}
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                required={mode === "add"}
                autoComplete="off"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`cs-${id}`}>Client secret</Label>
              <Input
                id={`cs-${id}`}
                type="password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={
                  mode === "edit"
                    ? "Остави празно, за да запазиш стария"
                    : "shpss_…"
                }
                required={mode === "add"}
                autoComplete="new-password"
              />
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor={`at-${id}`}>Admin API access token</Label>
            <Input
              id={`at-${id}`}
              type="password"
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
              placeholder={
                mode === "edit"
                  ? "Остави празно, за да запазиш стария"
                  : "shpat_…"
              }
              required={mode === "add"}
              autoComplete="new-password"
            />
          </div>
        )}
        <div className="rounded-lg bg-background/80 p-2.5 text-[11.5px] leading-relaxed text-muted-foreground ring-1 ring-black/5">
          {authType === "client" ? (
            <>
              Shopify вече не дава нови токени от админа. Направи приложение в{" "}
              <a
                href="https://dev.shopify.com/dashboard"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 text-indigo-600 hover:underline"
              >
                Dev Dashboard <ExternalLink className="size-3" />
              </a>{" "}
              (в същата организация като магазина), в неговата версия дай достъп{" "}
              <b>read_orders</b>, <b>read_customers</b> и по желание{" "}
              <b>read_all_orders</b> (иначе Shopify показва само поръчките от
              последните 60 дни). Инсталирай го в магазина и копирай{" "}
              <b>Client ID</b> и <b>Client secret</b> от Settings на
              приложението. Едно приложение става за всички твои магазини.
            </>
          ) : (
            <>
              Ако вече имаш стар custom app в{" "}
              {handle ? <b>{handle}</b> : "магазина"} (Settings → Apps → Develop
              apps), вземи <b>Admin API access token</b> (shpat_…). Нужен е
              достъп <b>read_orders</b> и <b>read_customers</b>.
            </>
          )}
        </div>
        <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <Lock className="size-3" /> Ключовете се пазят криптирани и никога не
          се показват обратно. Приложението само чете от Shopify.
        </p>
      </div>
      {error && (
        <p className="rounded-lg bg-red-50 p-2.5 text-xs whitespace-pre-line text-red-800">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={pending}
          className="bg-indigo-600 hover:bg-indigo-700"
        >
          <PlugZap />{" "}
          {pending
            ? "Проверявам…"
            : mode === "add"
              ? "Провери и свържи"
              : "Запази"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={onCancel}
          disabled={pending}
        >
          Отказ
        </Button>
      </div>
    </form>
  );
}
