import { isTestMode } from "@/lib/test-mode";
import { mapchoSettings } from "@/lib/mapcho/service";
import { OrdersBoard } from "./orders-board";

/** Поръчки: the confirmed orders by store, to go through by hand, with or without Мапи. */
export default async function MapiOrdersPage() {
  const [settings, test] = await Promise.all([mapchoSettings(), isTestMode()]);
  return <OrdersBoard look={settings.mapStyle} tag={settings.tag} test={test} />;
}
