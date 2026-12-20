import { mapchoLessons, mapchoSettings, mapchoShops } from "@/lib/mapcho/service";
import { MapchoSettingsForm } from "./mapcho-settings";

export default async function MapchoSettingsPage() {
  const [settings, shops, lessons] = await Promise.all([mapchoSettings(), mapchoShops(), mapchoLessons()]);
  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <div className="mb-8">
        <h1 className="text-xl font-semibold tracking-tight">Мапи</h1>
        <p className="mt-1 text-sm text-muted-foreground">Кои поръчки проверява, кога, и какво е научил от теб.</p>
      </div>
      <MapchoSettingsForm settings={settings} shops={shops} lessons={lessons} />
    </div>
  );
}
