import { SettingsNav } from "./settings-nav";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <aside className="hidden w-[248px] shrink-0 flex-col border-r bg-zinc-50/80 lg:flex">
        <div className="flex h-14 items-center px-4">
          <h1 className="text-[15px] font-semibold tracking-tight">Настройки</h1>
        </div>
        <SettingsNav />
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto bg-zinc-50/50">{children}</main>
    </>
  );
}
