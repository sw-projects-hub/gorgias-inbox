import { Suspense } from "react";
import { AtSign, MapPin, Phone, Mail } from "lucide-react";
import { money } from "@/lib/format";
import { instagramUrl } from "@/lib/instagram";
import type { ConversationDetail } from "@/lib/inbox/queries";
import { FacebookGlyph } from "@/components/channel-icon";
import { PersonAvatar } from "./bits";
import { ConversationFiles } from "./attachments";
import { OrdersSkeleton, ShopifyOrders, ShopifyStats } from "./shopify-orders";
import { CaseyPanelSlot } from "@/components/assistant/casey-card";

function Row({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2.5 text-[13px]">
      <span className="text-muted-foreground [&_svg]:size-3.5">{icon}</span>
      <span className="min-w-0 truncate">{children}</span>
    </div>
  );
}

function Card({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="border-b px-4 py-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{title}</h3>
        {action}
      </div>
      {children}
    </div>
  );
}

export function CustomerPanel({ conv, aiEnabled }: { conv: ConversationDetail; aiEnabled: boolean }) {
  const c = conv.customer;
  // Every attachment in this conversation, newest first, without repeats (forwarded mails repeat them).
  const seen = new Set<string>();
  const files = [...conv.messages]
    .reverse()
    .flatMap((m) => m.attachments)
    .filter((a) => !seen.has(a.url) && !!seen.add(a.url));
  const localStats = (
        <div className="mt-4 grid w-full grid-cols-2 gap-2">
          <div className="rounded-lg bg-muted/60 py-2">
            <div className="text-[15px] font-semibold tabular-nums">{c.ordersCount}</div>
            <div className="text-[11px] text-muted-foreground">поръчки</div>
          </div>
          <div className="rounded-lg bg-muted/60 py-2">
            <div className="text-[15px] font-semibold tabular-nums">{money(c.totalSpent)}</div>
            <div className="text-[11px] text-muted-foreground">похарчени</div>
          </div>
        </div>
  );
  return (
    <aside className="hidden w-[300px] shrink-0 flex-col overflow-y-auto border-l bg-background 2xl:flex">
      <CaseyPanelSlot conversationId={conv.id} aiEnabled={aiEnabled} />
      <div className="flex flex-col items-center border-b px-4 pt-6 pb-5 text-center">
        <PersonAvatar name={c.name} className="size-14 text-base" />
        <div className="mt-2.5 text-[15px] font-semibold">{c.name}</div>
        {c.location && <div className="text-xs text-muted-foreground">{c.location}</div>}
        <Suspense fallback={localStats}>
          <ShopifyStats conv={conv} fallback={localStats} />
        </Suspense>
      </div>

      {files.length > 0 && (
        <Card title={`Файлове (${files.length})`}>
          <ConversationFiles items={files} />
        </Card>
      )}

      <Card title="Контакт">
        <div className="space-y-2">
          {c.email && <Row icon={<Mail />}>{c.email}</Row>}
          {c.phone && <Row icon={<Phone />}>{c.phone}</Row>}
          {c.instagramHandle && (
            <Row icon={<AtSign />}>
              {instagramUrl(c.instagramHandle) ? (
                <a href={instagramUrl(c.instagramHandle)!} target="_blank" rel="noopener noreferrer" className="hover:underline">
                  {c.instagramHandle}
                </a>
              ) : (
                c.instagramHandle
              )}
            </Row>
          )}
          {c.facebookName && <Row icon={<FacebookGlyph />}>{c.facebookName}</Row>}
          {c.location && <Row icon={<MapPin />}>{c.location}</Row>}
        </div>
      </Card>

      <Card title="Поръчки в Shopify">
        <Suspense fallback={<OrdersSkeleton />}>
          <ShopifyOrders conv={conv} />
        </Suspense>
      </Card>

    </aside>
  );
}
