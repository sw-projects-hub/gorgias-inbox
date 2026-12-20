import { NotificationSettings } from "./notification-settings";

export default function NotificationsPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-8">
        <h1 className="text-xl font-semibold tracking-tight">Известия</h1>
        <p className="mt-1 text-sm text-muted-foreground">Звук, когато клиент пише ново съобщение. Изборът се пази в този браузър.</p>
      </div>
      <NotificationSettings />
    </div>
  );
}
