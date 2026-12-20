import { LoginForm } from "./login-form";

export const metadata = { title: "Вход · Helpdesk" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const configured = !!process.env.ADMIN_EMAIL && (process.env.ADMIN_PASSWORD?.length ?? 0) >= 10;
  return (
    <div className="flex h-full items-center justify-center bg-zinc-50 px-4">
      <div className="w-full max-w-sm rounded-2xl border bg-background p-7 shadow-sm">
        <h1 className="text-lg font-semibold tracking-tight">Вход в Helpdesk</h1>
        <p className="mt-1 mb-6 text-sm text-muted-foreground">С имейла и паролата си от екипа.</p>
        <LoginForm next={next ?? ""} />
        {!configured && (
          <p className="mt-5 rounded-lg bg-amber-50 p-3 text-[12px] text-amber-900">
            Още няма администратор. Задай <b>ADMIN_EMAIL</b> и <b>ADMIN_PASSWORD</b> (поне 10 символа) в Render → Environment и влез с тях.
          </p>
        )}
      </div>
    </div>
  );
}
