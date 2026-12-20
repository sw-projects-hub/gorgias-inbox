import { demoCases, isTestMode } from "@/lib/test-mode";
import { listReturns } from "@/lib/returns/service";
import { ReturnsBoard } from "./returns-board";

export default async function ReturnsPage() {
  const test = await isTestMode();
  const [items, demo] = await Promise.all([listReturns(test), test ? demoCases() : Promise.resolve([])]);
  return <ReturnsBoard items={items} test={test} demo={demo} />;
}
