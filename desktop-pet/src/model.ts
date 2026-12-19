import { isDelegatedAgent } from "@omp-desktop/protocol/agent-labels";
import type { PetActivityAgent } from "./client-host.js";
import type { DesktopPetTask, PetTaskStatus } from "./types.js";

export const DORMANT_TASK_MS = 30 * 60_000;
const PRIORITY: Record<PetTaskStatus, number> = { needs_input: 0, blocked: 1, ready: 2, running: 3 };

export function agentUpdatedAt(agent: PetActivityAgent): number {
  return Math.max(agent.lastActivityAt.getTime(), agent.attentionTimestamp?.getTime() ?? 0);
}

export function hasPendingPermissions(agent: Pick<PetActivityAgent, "pendingPermissions" | "pendingPermissionCount">) {
  return (agent.pendingPermissions?.length ?? 0) > 0 || (agent.pendingPermissionCount ?? 0) > 0;
}

function taskStatus(agent: PetActivityAgent): PetTaskStatus | null {
  if (hasPendingPermissions(agent) || (agent.requiresAttention && agent.attentionReason === "permission")) return "needs_input";
  if (agent.status === "running") return "running";
  if (agent.requiresAttention && agent.attentionReason === "error") return "blocked";
  if (agent.requiresAttention && agent.attentionReason === "finished") return "ready";
  return null;
}

export function deriveDesktopPetTasks(
  agents: Iterable<PetActivityAgent>,
  connectedServerIds: ReadonlySet<string>,
  untitledLabel: string,
  hostServerId?: string,
  resolveLabel?: (agent: PetActivityAgent, untitled: string) => string,
  now = Date.now(),
): DesktopPetTask[] {
  const tasks: DesktopPetTask[] = [];
  for (const agent of agents) {
    const serverId = hostServerId ?? agent.serverId;
    if (!serverId || agent.archivedAt || isDelegatedAgent(agent) || !connectedServerIds.has(serverId)) continue;
    const status = taskStatus(agent);
    if (!status) continue;
    const updatedAt = agentUpdatedAt(agent);
    if ((status === "ready" || status === "blocked") && now - updatedAt > DORMANT_TASK_MS) continue;
    tasks.push({ serverId, agentId: agent.id, title: resolveLabel?.(agent, untitledLabel).trim() || agent.title?.trim() || untitledLabel, status, updatedAt });
  }
  return tasks.sort((left, right) => PRIORITY[left.status] - PRIORITY[right.status] || right.updatedAt - left.updatedAt || left.serverId.localeCompare(right.serverId) || left.agentId.localeCompare(right.agentId));
}
