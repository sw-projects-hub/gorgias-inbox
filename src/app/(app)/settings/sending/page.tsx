import { SendingSettings } from "./sending-settings";

export default function SendingPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-8">
        <h1 className="text-xl font-semibold tracking-tight">Изпращане</h1>
        <p className="mt-1 text-sm text-muted-foreground">Как тръгват отговорите към клиентите. Изборът се пази в този браузър.</p>
      </div>
      <SendingSettings />
    </div>
  );
}
