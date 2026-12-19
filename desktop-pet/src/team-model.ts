import { getParentAgentIdFromLabels } from "@omp-desktop/protocol/agent-labels";
import { TEAM_USER_SENDER_ID, TEAM_WORKER_LABEL } from "@omp-desktop/protocol/agent-team";
import type { TeamActivity, TeamView, TeamWorkerPhase, TeamWorkerView } from "@omp-desktop/protocol/agent-team";
import type { PetActivityAgent } from "./client-host.js";
import { agentUpdatedAt, hasPendingPermissions } from "./model.js";
import { detectAgentPersona, PET_ROLE_NAMES } from "./presets.js";
import type {
  DesktopPetApproval,
  DesktopPetTeam,
  DesktopPetTeamMember,
  DesktopPetTeamMessage,
  DesktopPetTeamNote,
  PetTaskStatus,
  PetTeamMemberPhase,
} from "./types.js";

export const RECENT_COMPLETION_MS = 30_000;
export const STANDBY_RETENTION_MS = 10 * 60_000;
export const DORMANT_TEAM_MS = 30 * 60_000;

const CYCLE_RETENTION_MS: Partial<Record<NonNullable<TeamView["cycle"]>["phase"], number>> = {
  ready: RECENT_COMPLETION_MS,
  completed: RECENT_COMPLETION_MS,
  interrupted: RECENT_COMPLETION_MS,
  stopped: RECENT_COMPLETION_MS,
  paused: DORMANT_TEAM_MS,
  awaiting_user: DORMANT_TEAM_MS,
};

const WORKER_STOPPABLE_PHASES = new Set<TeamWorkerPhase>([
  "queued",
  "starting",
  "running",
  "waiting_children",
]);

function readRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function compactText(text: string, maxLength = 160): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 1)}…`;
}

function matchWorkerProfile(
  worker: TeamWorkerView,
  profiles: TeamView["setup"]["workers"],
  occurrences: Map<string, number>,
): string | undefined {
  const name = worker.name.trim().toLowerCase();
  const named = profiles.find(profile => {
    const prefix = profile.name.trim().toLowerCase();
    return name === prefix || name.startsWith(`${prefix} · `);
  });
  if (named) return named.name;

  const provider = worker.provider ?? "omp";
  const modelId = worker.modelSelection === "inherit" ? null : worker.modelId;
  const thinking = worker.thinkingOptionId ?? null;
  const compatible = profiles.filter(profile =>
    (profile.provider ?? "omp") === provider && (profile.modelId ?? null) === modelId &&
    (profile.accountId ?? null) === (worker.accountId ?? null));
  let candidates = compatible.filter(profile => (profile.thinkingOptionId ?? null) === thinking);
  if (!candidates.length && thinking === null) candidates = compatible;
  if (candidates.length === 1) return candidates[0]!.name;
  if (!candidates.length) return undefined;
  const key = JSON.stringify([provider, modelId, thinking, worker.accountId]);
  const index = occurrences.get(key) ?? 0;
  occurrences.set(key, index + 1);
  return candidates[index % candidates.length]!.name;
}

function workerIdentity(
  name: string,
  role: "reviewer" | "worker",
  provider: string | undefined,
  modelId: string | null | undefined,
  configuredName?: string,
) {
  const persona = detectAgentPersona({ role, provider, modelId, name });
  const separator = name.indexOf(" · ");
  const prefix = separator > 0 && separator <= (role === "reviewer" ? 24 : 16) ? name.slice(0, separator) : "";
  const teamName = compactText(configuredName ?? "") || prefix || PET_ROLE_NAMES[role];
  const repeated = `${teamName} · `;
  if (name.toLowerCase().startsWith(repeated.toLowerCase())) name = name.slice(repeated.length);
  return { name, teamName, persona };
}

function compactError(error?: string | null): string | null {
  return error == null ? null : compactText(error, 200);
}

export function isWorkflowTeamAgent(agent: Pick<PetActivityAgent, "features">): boolean {
  return Boolean(
    agent.features?.some((feature) => feature.id === "workflow_mode" && feature.value === "team"),
  );
}

export function getTeamLeadIdFromLabels(labels: Record<string, string> | undefined | null): string | null {
  const raw = labels?.[TEAM_WORKER_LABEL];
  return typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : null;
}

export function isTeamWorkerAgent(agent: Pick<PetActivityAgent, "labels">): boolean {
  return getTeamLeadIdFromLabels(agent.labels) !== null;
}

type TeamAgentMetadata = Pick<PetActivityAgent, "id" | "labels" | "features" | "pendingPermissions" | "pendingPermissionCount"> & {
  archivedAt?: string | Date | null;
  status?: string;
};

function hasLiveWork(agent: TeamAgentMetadata) {
  return agent.status === "running" || hasPendingPermissions(agent);
}

// Watch acquisition and cached views must agree when a lead switches back to solo mode.
function indexTeams<T extends TeamAgentMetadata>(agents: Iterable<T>, teamViews?: ReadonlyMap<string, TeamView>) {
  const byId = new Map<string, T>();
  const workersByLead = new Map<string, T[]>();
  for (const agent of agents) {
    if (agent.archivedAt) continue;
    byId.set(agent.id, agent);
    const leadId = getTeamLeadIdFromLabels(agent.labels);
    if (!leadId) continue;
    const workers = workersByLead.get(leadId);
    if (workers) workers.push(agent);
    else workersByLead.set(leadId, [agent]);
  }
  const leads: T[] = [];
  for (const lead of byId.values()) {
    const view = teamViews?.get(lead.id);
    const workers = workersByLead.get(lead.id);
    if (!view && !workers) {
      if (!isTeamWorkerAgent(lead) && isWorkflowTeamAgent(lead)) leads.push(lead);
      continue;
    }
    const mode = lead.features?.find(feature => feature.id === "workflow_mode");
    if (mode && mode.value !== "team" && !workers?.some(hasLiveWork) &&
        !view?.cycle?.workers.some(worker => {
          const live = byId.get(worker.id);
          return live && hasLiveWork(live);
        })) continue;
    leads.push(lead);
  }
  return { byId, workersByLead, leads };
}

export function collectTeamLeadIds(agents: Iterable<TeamAgentMetadata>): string[] {
  return indexTeams(agents).leads.map(lead => lead.id).sort();
}

function approvalRequestId(item: Record<string, unknown> | null): string | null {
  return readString(item?.id) ?? readString(item?.requestId);
}

export function extractPendingApprovals(
  serverId: string,
  agent: Pick<PetActivityAgent, "id" | "pendingPermissions">,
  memberName: string,
): DesktopPetApproval[] {
  const rawList = agent.pendingPermissions ?? [];
  const approvals: DesktopPetApproval[] = [];
  for (const raw of rawList) {
    const item = readRecord(raw);
    if (!item) continue;
    const requestId = approvalRequestId(item);
    if (!requestId) continue;
    const toolName = readString(item.name) ?? readString(item.toolName) ?? "";
    const title = readString(item.title) ?? (toolName || "待确认请求");
    const description = readString(item.description);
    const input = readRecord(item.input);
    const command = readString(input?.command) ?? readString(input?.cmd);
    const filePath = readString(input?.path) ?? readString(input?.file_path) ?? readString(input?.filePath);
    const question = readString(input?.question) ?? readString(item.question);
    const rawOptions = Array.isArray(item.options)
      ? item.options
      : Array.isArray(input?.options)
        ? input.options
        : [];
    const options = rawOptions
      .map((entry, index) => {
        if (typeof entry === "string" && entry.trim()) {
          return { id: entry.trim(), label: entry.trim() };
        }
        const option = readRecord(entry);
        const label = readString(option?.label) ?? readString(option?.title);
        const id = readString(option?.id) ?? readString(option?.value) ?? label ?? String(index);
        return label ? { id, label } : null;
      })
      .filter((entry): entry is { id: string; label: string } => entry !== null)
      .slice(0, 6);

    const kind: DesktopPetApproval["kind"] =
      question || options.length > 0
        ? "question"
        : command || /bash|shell|exec|terminal|command/i.test(toolName)
          ? "shell"
          : filePath || /edit|write|patch|file/i.test(toolName)
            ? "file"
            : "other";

    const summary = compactText(
      command
        ? `运行命令：${command}`
        : filePath
          ? `修改文件：${filePath}`
          : question
            ? question
            : description ?? title,
      140,
    );
    const detail = compactText(
      description && description !== summary ? description : command ?? filePath ?? title,
      360,
    );

    approvals.push({
      serverId,
      agentId: agent.id,
      memberName,
      requestId,
      kind,
      title: compactText(title, 80),
      summary,
      detail,
      ...(options.length > 0 ? { options } : {}),
    });
  }
  return approvals;
}

function mapWorkerPhaseToPetStatus(
  phase: TeamWorkerPhase,
  approvalStage: "lead" | "human" | null,
  liveAgent?: PetActivityAgent,
): PetTaskStatus | "idle" {
  if (approvalStage === "human" || liveAgent?.attentionReason === "permission" || (liveAgent && hasPendingPermissions(liveAgent))) {
    return "needs_input";
  }
  if (phase === "failed" || phase === "blocked" || liveAgent?.attentionReason === "error") {
    return "blocked";
  }
  if (phase === "running" || phase === "starting" || phase === "waiting_children" || liveAgent?.status === "running") {
    return "running";
  }
  if (phase === "completed") return "ready";
  return "idle";
}

function mapAgentStatusToMember(agent: PetActivityAgent): {
  phase: PetTeamMemberPhase;
  petStatus: PetTaskStatus | "idle";
} {
  if (hasPendingPermissions(agent) || (agent.requiresAttention && agent.attentionReason === "permission")) {
    return { phase: "running", petStatus: "needs_input" };
  }
  if (agent.status === "error" || (agent.requiresAttention && agent.attentionReason === "error")) {
    return { phase: "failed", petStatus: "blocked" };
  }
  if (agent.status === "running") {
    return { phase: "running", petStatus: "running" };
  }
  if (agent.requiresAttention && agent.attentionReason === "finished") {
    return { phase: "completed", petStatus: "ready" };
  }
  return { phase: "idle", petStatus: "idle" };
}

function teamPriority(team: DesktopPetTeam): number {
  if (team.awaitingHumanCount > 0) return 0;
  if (team.members.some((member) => member.petStatus === "blocked") || team.reviewGate?.state === "blocked") return 1;
  if (team.phase === "running" || team.members.some((member) => member.petStatus === "running")) return 2;
  if (team.phase === "paused" || team.phase === "pausing") return 3;
  if (team.phase === "completed" || team.members.some((member) => member.petStatus === "ready")) return 4;
  return 5;
}

function settledCycleUpdatedAt(
  cycle: TeamView["cycle"],
  lead: PetActivityAgent,
  byId: ReadonlyMap<string, PetActivityAgent>,
): number | null {
  if (hasLiveWork(lead)) return null;
  let latest = agentUpdatedAt(lead);
  // Recorded failures, gate decisions and approval stages are not live requests.
  for (const worker of cycle?.workers ?? []) {
    const agent = byId.get(worker.id);
    if (!agent) continue;
    if (hasLiveWork(agent)) return null;
    latest = Math.max(latest, agentUpdatedAt(agent));
  }
  return latest;
}

function teamVisibleUntil(
  view: TeamView | undefined,
  lead: PetActivityAgent,
  byId: ReadonlyMap<string, PetActivityAgent>,
  workers?: readonly PetActivityAgent[],
) {
  // Without a cycle or a configured roster, directory entries expire independently.
  if (!view || (!view.cycle && !view.setup.workers.length)) return null;
  const retention = view.cycle ? CYCLE_RETENTION_MS[view.cycle.phase] : STANDBY_RETENTION_MS;
  if (retention === undefined || workers?.some(hasLiveWork)) return Infinity;
  const updatedAt = settledCycleUpdatedAt(view.cycle, lead, byId);
  return updatedAt === null ? Infinity : updatedAt + retention;
}

function fallbackAgentVisibleUntil(agent: PetActivityAgent): number | null {
  if (hasLiveWork(agent)) return Infinity;
  const reminder = agent.requiresAttention ? agent.attentionReason : null;
  if (agent.status === "error" || reminder === "error" || reminder === "permission") {
    return agentUpdatedAt(agent) + DORMANT_TEAM_MS;
  }
  return reminder === "finished" ? agentUpdatedAt(agent) + RECENT_COMPLETION_MS : null;
}

export function nextTeamRetentionDelayMs({
  agents, teamViews, now = Date.now(),
}: {
  agents: readonly PetActivityAgent[];
  teamViews?: ReadonlyMap<string, TeamView>;
  now?: number;
}): number | null {
  const { byId, workersByLead, leads } = indexTeams(agents, teamViews);
  let earliest = Infinity;
  function schedule(until: number | null) {
    if (until !== null && now <= until) earliest = Math.min(earliest, until);
  }
  for (const lead of leads) {
    const view = teamViews?.get(lead.id);
    const workers = workersByLead.get(lead.id);
    const until = teamVisibleUntil(view, lead, byId, workers);
    if (until !== null) {
      schedule(until);
      continue;
    }
    schedule(fallbackAgentVisibleUntil(lead));
    for (const worker of workers ?? []) schedule(fallbackAgentVisibleUntil(worker));
  }
  // The last millisecond of each retention window is still visible.
  return Number.isFinite(earliest) ? earliest + 1 - now : null;
}

export interface DeriveDesktopPetTeamsInput {
  now?: number;
  serverId: string;
  agents: readonly PetActivityAgent[];
  teamViews: ReadonlyMap<string, TeamView>;
  teamActivities: ReadonlyMap<string, TeamActivity>;
  resolveLabel: (agent: PetActivityAgent, untitled: string) => string;
  untitledLabel: string;
  canControl: boolean;
  canApprove: boolean;
}

export function deriveDesktopPetTeams(input: DeriveDesktopPetTeamsInput): DesktopPetTeam[] {
  const { serverId, agents, teamViews, teamActivities, resolveLabel, untitledLabel, canControl, canApprove } = input;
  const now = input.now ?? Date.now();
  const { byId, workersByLead, leads } = indexTeams(agents, teamViews);
  const teams: DesktopPetTeam[] = [];

  for (const lead of leads) {
    const leadId = lead.id;
    const view = teamViews.get(leadId);
    const workers = workersByLead.get(leadId);
    const until = teamVisibleUntil(view, lead, byId, workers);
    if (until !== null && now > until) continue;
    const activity = teamActivities.get(leadId);

    const title = compactText(resolveLabel(lead, untitledLabel));
    const rawTitle = lead.title?.trim();
    const explicitLeadTitle = rawTitle && rawTitle.toLowerCase() !== "new agent" && rawTitle !== lead.id ? rawTitle : "";
    const leadName = compactText(view?.setup.leadName ?? "") || compactText(explicitLeadTitle) || title || PET_ROLE_NAMES.lead;
    const leadApprovals = extractPendingApprovals(serverId, lead, leadName);
    const leadLive = mapAgentStatusToMember(lead);

    const members: DesktopPetTeamMember[] = [];
    const allApprovals: DesktopPetApproval[] = [...leadApprovals];
    const nameById = new Map<string, string>([
      [leadId, leadName],
      [TEAM_USER_SENDER_ID, "你"],
      ["lead", leadName],
      ["all", "全体成员"],
    ]);

    let completedCount = 0;
    let totalCount = 0;
    let latestUpdatedAt = agentUpdatedAt(lead);

    if (view?.cycle) {
      const cycle = view.cycle;
      totalCount = cycle.workers.length;
      const leadPetStatus: PetTaskStatus | "idle" =
        hasPendingPermissions(lead)
          ? "needs_input"
          : cycle.error || cycle.reviewGate?.state === "blocked" || leadLive.petStatus === "blocked"
            ? "blocked"
            : lead.status === "running"
              ? "running"
              : cycle.phase === "completed" || leadLive.petStatus === "ready"
                ? "ready"
                : "idle";

      const leadPhase: PetTeamMemberPhase =
        lead.status === "running"
          ? "running"
          : cycle.phase === "completed"
            ? "completed"
            : cycle.error
              ? "failed"
              : "idle";

      members.push({
        id: lead.id,
        name: title || leadName,
        teamName: leadName,
        role: "lead",
        phase: leadPhase,
        petStatus: leadPetStatus,
        provider: lead.provider,
        modelId: lead.model ?? null,
        persona: detectAgentPersona({
          role: "lead",
          provider: lead.provider,
          modelId: lead.model,
          name: leadName,
        }),
        slotIndex: 0,
        assignment: cycle.objective ? compactText(cycle.objective, 180) : null,
        summary: cycle.summary ? compactText(cycle.summary, 180) : null,
        error: cycle.error ? compactText(cycle.error, 180) : compactError(lead.lastError),
        approvalStage: leadApprovals.length > 0 ? "human" : null,
        pendingApprovalCount: leadApprovals.length,
        updatedAt: latestUpdatedAt,
        stoppable: lead.status === "running",
      });

      const occurrences = new Map<string, number>();
      for (const [index, worker] of cycle.workers.entries()) {
        if (worker.phase === "completed") completedCount += 1;
        const liveAgent = byId.get(worker.id);
        const workerName = compactText(worker.name.trim() || liveAgent?.title?.trim() || `Worker ${index + 1}`);
        const role = worker.role === "reviewer" ? "reviewer" : "worker";
        const provider = worker.provider ?? liveAgent?.provider;
        const modelId = worker.modelId ?? liveAgent?.model ?? null;
        const configuredName = role === "reviewer" ? view.setup.reviewerName :
          matchWorkerProfile(worker, view.setup.workers, occurrences);
        const identity = workerIdentity(workerName, role, provider, modelId, configuredName);
        nameById.set(worker.id, identity.teamName);
        const workerApprovals = liveAgent ? extractPendingApprovals(serverId, liveAgent, identity.teamName) : [];
        allApprovals.push(...workerApprovals);
        const petStatus = mapWorkerPhaseToPetStatus(worker.phase, worker.approvalStage, liveAgent);
        const updatedAt = liveAgent ? agentUpdatedAt(liveAgent) : latestUpdatedAt;
        if (updatedAt > latestUpdatedAt) latestUpdatedAt = updatedAt;

        members.push({
          id: worker.id,
          ...identity,
          role,
          phase: worker.phase,
          petStatus,
          provider,
          modelId,
          slotIndex: index,
          parentWorkerId: worker.parentWorkerId ?? null,
          assignment: worker.assignment ? compactText(worker.assignment, 200) : null,
          summary: worker.summary ? compactText(worker.summary, 200) : null,
          error: compactError(worker.error || liveAgent?.lastError),
          waitingReason: worker.waitingReason ? compactText(worker.waitingReason, 120) : null,
          approvalStage: worker.approvalStage ?? (workerApprovals.length > 0 ? "human" : null),
          pendingApprovalCount: workerApprovals.length,
          reviewFocus: worker.reviewFocus ? compactText(worker.reviewFocus, 120) : null,
          reviewVerdict: worker.reviewReport?.verdict ?? null,
          reviewEvidence: worker.reviewReport?.evidence ? compactText(worker.reviewReport.evidence, 180) : null,
          checkpointSummary: worker.checkpoint?.summary ? compactText(worker.checkpoint.summary, 160) : null,
          updatedAt,
          stoppable: WORKER_STOPPABLE_PHASES.has(worker.phase),
        });
      }
    } else if (view && view.setup.workers.length > 0) {
      // Configured team lead before first cycle starts: show Lead + configured roster standby.
      members.push({
        id: lead.id,
        name: title || leadName,
        teamName: leadName,
        role: "lead",
        phase: leadLive.phase,
        petStatus: leadLive.petStatus,
        provider: lead.provider,
        modelId: lead.model ?? null,
        persona: detectAgentPersona({
          role: "lead",
          provider: lead.provider,
          modelId: lead.model,
          name: leadName,
        }),
        slotIndex: 0,
        error: compactError(lead.lastError),
        approvalStage: leadApprovals.length > 0 ? "human" : null,
        pendingApprovalCount: leadApprovals.length,
        updatedAt: latestUpdatedAt,
        stoppable: lead.status === "running",
      });

      for (const [index, profile] of view.setup.workers.entries()) {
        const workerName = compactText(profile.name) || PET_ROLE_NAMES.worker;
        nameById.set(profile.id, workerName);
        members.push({
          id: profile.id,
          name: workerName,
          teamName: workerName,
          role: "worker",
          phase: "idle",
          petStatus: "idle",
          provider: profile.provider ?? "omp",
          modelId: profile.modelId,
          persona: detectAgentPersona({
            role: "worker",
            provider: profile.provider,
            modelId: profile.modelId,
            name: workerName,
          }),
          slotIndex: index,
          waitingReason: "等待领队派工",
          pendingApprovalCount: 0,
          updatedAt: latestUpdatedAt,
          stoppable: false,
        });
      }

      if (view.setup.reviewGate) {
        const reviewerName = compactText(view.setup.reviewerName?.trim() || PET_ROLE_NAMES.reviewer);
        members.push({
          id: `${lead.id}:reviewer-standby`,
          name: reviewerName,
          teamName: reviewerName,
          role: "reviewer",
          phase: "idle",
          petStatus: "idle",
          provider: view.setup.reviewerProvider ?? "omp",
          modelId: view.setup.reviewerModelId ?? null,
          persona: detectAgentPersona({
            role: "reviewer",
            provider: view.setup.reviewerProvider ?? "omp",
            modelId: view.setup.reviewerModelId ?? null,
            name: reviewerName,
          }),
          slotIndex: view.setup.workers.length,
          waitingReason: "待命审查",
          pendingApprovalCount: 0,
          updatedAt: latestUpdatedAt,
          stoppable: false,
        });
      }
    } else {
      const leadUntil = fallbackAgentVisibleUntil(lead);
      const leadExpired = leadUntil !== null && now > leadUntil;
      const activeWorkers = workers?.filter(worker => {
        const until = fallbackAgentVisibleUntil(worker);
        return until !== null && now <= until;
      }) ?? [];
      if (!activeWorkers.length && (leadUntil === null || leadExpired)) continue;
      activeWorkers.sort((a, b) => a.lastActivityAt.getTime() - b.lastActivityAt.getTime() || a.id.localeCompare(b.id));
      totalCount = activeWorkers.length;
      members.push({
        id: lead.id,
        name: title || leadName,
        teamName: leadName,
        role: "lead",
        phase: leadExpired ? "idle" : leadLive.phase,
        petStatus: leadExpired ? "idle" : leadLive.petStatus,
        provider: lead.provider,
        modelId: lead.model ?? null,
        persona: detectAgentPersona({
          role: "lead",
          provider: lead.provider,
          modelId: lead.model,
          name: leadName,
        }),
        slotIndex: 0,
        error: leadExpired ? null : compactError(lead.lastError),
        approvalStage: leadApprovals.length > 0 ? "human" : null,
        pendingApprovalCount: leadApprovals.length,
        updatedAt: latestUpdatedAt,
        stoppable: lead.status === "running",
      });

      for (const [index, workerAgent] of activeWorkers.entries()) {
        const workerName = compactText(workerAgent.title?.trim() || `Worker ${index + 1}`);
        const role = /review|审查|评审/i.test(workerName) ? "reviewer" : "worker";
        const provider = workerAgent.provider;
        const modelId = workerAgent.model ?? null;
        const identity = workerIdentity(workerName, role, provider, modelId);
        nameById.set(workerAgent.id, identity.teamName);
        const live = mapAgentStatusToMember(workerAgent);
        if (live.phase === "completed") completedCount += 1;
        const approvals = extractPendingApprovals(serverId, workerAgent, identity.teamName);
        allApprovals.push(...approvals);
        const parentAgentId = getParentAgentIdFromLabels(workerAgent.labels);
        const updatedAt = agentUpdatedAt(workerAgent);
        if (updatedAt > latestUpdatedAt) latestUpdatedAt = updatedAt;

        members.push({
          id: workerAgent.id,
          ...identity,
          role,
          phase: live.phase,
          petStatus: live.petStatus,
          provider,
          modelId,
          slotIndex: index,
          parentWorkerId: parentAgentId && parentAgentId !== leadId ? parentAgentId : null,
          error: compactError(workerAgent.lastError),
          approvalStage: approvals.length > 0 ? "human" : null,
          pendingApprovalCount: approvals.length,
          updatedAt,
          stoppable: workerAgent.status === "running",
        });
      }
    }

    const messages: DesktopPetTeamMessage[] = (activity?.messages ?? []).slice(-20).map((msg) => ({
      seq: msg.seq,
      senderId: msg.senderId,
      senderName: nameById.get(msg.senderId) ?? (msg.senderId === TEAM_USER_SENDER_ID ? "你" : "成员"),
      to: msg.to,
      toName: nameById.get(msg.to) ?? "成员",
      text: compactText(msg.text, 240),
      urgent: Boolean(msg.urgent),
    }));

    const notes: DesktopPetTeamNote[] = (activity?.notes ?? []).slice(0, 20).map((note) => ({
      key: compactText(note.key, 120),
      value: compactText(note.value, 500),
    }));

    const awaitingHumanCount =
      allApprovals.length > 0
        ? allApprovals.length
        : members.filter((member) => member.approvalStage === "human").length;

    const derivedPhase =
      view?.cycle?.phase ??
      (members.some((member) => member.petStatus === "running" || member.petStatus === "needs_input")
        ? "running"
        : completedCount > 0 && completedCount === totalCount
          ? "completed"
          : "ready");

    teams.push({
      serverId,
      leadId,
      title: title || leadName,
      objective: view?.cycle?.objective ? compactText(view.cycle.objective, 180) : "",
      cycleNumber: view?.cycle?.number ?? null,
      phase: derivedPhase,
      revision: view?.revision ?? 0,
      hasFullTeamApi: Boolean(view),
      canControl,
      canApprove,
      completedCount,
      totalCount,
      awaitingHumanCount,
      reviewGate: view?.cycle?.reviewGate ?? null,
      members,
      approvals: allApprovals,
      messages,
      notes,
      updatedAt: latestUpdatedAt,
    });
  }

  return teams.sort(
    (left, right) =>
      teamPriority(left) - teamPriority(right) ||
      right.updatedAt - left.updatedAt ||
      left.serverId.localeCompare(right.serverId) ||
      left.leadId.localeCompare(right.leadId),
  );
}
