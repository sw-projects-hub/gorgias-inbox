import { isTestMode } from "@/lib/test-mode";
import { lastScan, listNotices } from "@/lib/notices/service";
import { getProfileScope } from "@/lib/profiles";
import { NoticesBoard } from "./notices-board";

export default async function NoticesPage() {
  const [test, scope] = await Promise.all([isTestMode(), getProfileScope()]);
  const [items, scan] = await Promise.all([listNotices(test, scope?.storeIds), lastScan(test)]);
  return <NoticesBoard items={items} test={test} lastScan={scan} />;
}
