import { redirect } from "next/navigation";
import { AppRail } from "@/components/layout/app-rail";
import { getCurrentAgent } from "@/lib/current-agent";
import { Notifier } from "@/components/layout/notifier";
import { PrefsSync } from "@/components/layout/prefs-sync";
import { CaseyReminders } from "@/components/assistant/casey-run";
import { BannerHost } from "@/components/layout/notification-banner";
import { NotificationBell } from "@/components/layout/notification-bell";
import { getActiveProfile, listProfiles } from "@/lib/profiles";
import { isTestMode } from "@/lib/test-mode";
import { TestModeBanner } from "@/components/layout/test-mode-switch";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getCurrentAgent();
  if (!me) redirect("/login");
  const [profiles, active, test] = await Promise.all([listProfiles(), getActiveProfile(), isTestMode()]);
  return (
    <div className="flex h-dvh w-full overflow-hidden">
      <AppRail
        profiles={profiles.map((p) => ({ id: p.id, name: p.name, color: p.color }))}
        activeId={active?.id ?? null}
        testMode={test}
        me={{ name: me.name, email: me.email }}
      />
      <PrefsSync />
      <Notifier />
      <CaseyReminders />
      <BannerHost />
      <NotificationBell />
      <div className="flex min-w-0 flex-1 flex-col">
        {test && <TestModeBanner />}
        <div className="flex min-h-0 min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
