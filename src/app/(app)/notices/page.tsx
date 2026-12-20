import { isTestMode } from "@/lib/test-mode";
import { lastScan, listNotices } from "@/lib/notices/service";
import { NoticesBoard } from "./notices-board";

export default async function NoticesPage() {
  const test = await isTestMode();
  const [items, scan] = await Promise.all([listNotices(test), lastScan(test)]);
  return <NoticesBoard items={items} test={test} lastScan={scan} />;
}
