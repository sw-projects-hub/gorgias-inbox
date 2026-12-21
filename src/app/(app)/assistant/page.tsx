import { getAiSettings } from "@/lib/ai/client";
import { getQueue, getStats } from "@/lib/ai/assistant";
import { getProfileScope } from "@/lib/profiles";
import { getCurrentAgent } from "@/lib/current-agent";
import { AssistantDashboard } from "@/components/assistant/dashboard";
import { caseScore } from "@/lib/assistant/score";
import { isTestMode } from "@/lib/test-mode";
import { gorgiasDomain, lastScan, listNotices } from "@/lib/notices/service";
import { todoCounts } from "@/lib/assistant/todo";

export default async function AssistantPage() {
  const scope = await getProfileScope();
  const test = await isTestMode();
  const [queue, stats, ai, me, notices, scan, domain] = await Promise.all([
    getQueue(scope),
    getStats(scope),
    getAiSettings(),
    getCurrentAgent(),
    listNotices(test, scope?.storeIds),
    lastScan(test),
    gorgiasDomain(),
  ]);
  const todo = await todoCounts(scope, test);
  return (
    <AssistantDashboard
      cases={queue.map((c) => ({ ...c, score: caseScore(c) })).sort((a, b) => b.score - a.score)}
      stats={stats}
      todo={todo}
      aiEnabled={!!ai}
      agentName={me?.name?.split(" ")[0] ?? null}
      profileName={scope?.profile?.name ?? null}
      deliveries={{ notices: notices.filter((n) => n.status === "pending"), log: notices.filter((n) => n.status !== "pending"), lastScan: scan, test, gorgiasDomain: domain }}
    />
  );
}
