import type { DesktopPetTask, DesktopPetTeam, PetTaskStatus, PetTeamMemberPhase } from "./types.js";

type SessionStatus = PetTaskStatus | "idle";
export const SESSION_PRIORITY = { needs_input: 0, blocked: 1, running: 2, ready: 3, idle: 4 } as const;
export const PET_STATUS_COLORS = {
  idle: "#bed3ed", running: "#6cdfff", ready: "#7affbe", needs_input: "#ffcd65", blocked: "#ff7986",
} as const;
const labels = { needs_input: "待确认", blocked: "受阻", running: "工作中", ready: "已完成", idle: "待命" } as const;
const workingPhases: Partial<Record<PetTeamMemberPhase, true>> = {
  queued: true, starting: true, running: true, waiting_children: true,
};

export function teamStatus(team: DesktopPetTeam): SessionStatus {
  const { members, phase } = team;
  if (team.awaitingHumanCount > 0 || team.approvals.length || members.some(m => m.petStatus === "needs_input")) return "needs_input";
  if (phase === "blocked" || team.reviewGate?.state === "blocked" || members.some(m => m.petStatus === "blocked")) return "blocked";
  if (phase === "running" || members.some(m => m.petStatus === "running" || workingPhases[m.phase])) return "running";
  if (phase === "completed" || members.some(m => m.petStatus === "ready")) return "ready";
  return "idle";
}

export interface PetSession extends Omit<DesktopPetTask, "status"> {
  kind: "team" | "solo";
  selected: boolean;
  status: SessionStatus;
  summary: string;
}

export interface PetSessionOverview {
  current: PetSession;
  compact: string;
  others: number;
  pending: number;
}

// 全量有序列表只留在主进程，舞台只需要当前会话和后台提醒。
export function derivePetSessionView(teams: DesktopPetTeam[], tasks: DesktopPetTask[], team: DesktopPetTeam | null, collapsed: boolean) {
  const sessions: PetSession[] = [];
  const leads = new Map<string, Map<string, DesktopPetTeam>>();
  const leadTasks = new Map<DesktopPetTeam, DesktopPetTask>();
  for (const t of teams) {
    let host = leads.get(t.serverId);
    if (!host) {
      host = new Map();
      leads.set(t.serverId, host);
    }
    host.set(t.leadId, t);
  }
  for (const task of tasks) {
    const lead = leads.get(task.serverId)?.get(task.agentId);
    if (lead) leadTasks.set(lead, task);
    else sessions.push({ ...task, title: task.title || task.agentId, kind: "solo", selected: false, summary: labels[task.status] });
  }
  let selected: PetSession | undefined;
  for (const t of teams) {
    const task = leadTasks.get(t);
    let status = teamStatus(t);
    if (task && SESSION_PRIORITY[task.status] < SESSION_PRIORITY[status]) status = task.status;
    const progress = t.totalCount > 0 ? `${t.completedCount}/${t.totalCount} ` : "";
    const session: PetSession = {
      serverId: t.serverId, agentId: t.leadId, title: t.title || t.leadId, kind: "team", status,
      selected: t.serverId === team?.serverId && t.leadId === team.leadId,
      updatedAt: Math.max(t.updatedAt, task?.updatedAt ?? t.updatedAt), summary: progress + labels[status],
    };
    sessions.push(session);
    if (session.selected) selected = session;
  }
  sessions.sort((a, b) => SESSION_PRIORITY[a.status] - SESSION_PRIORITY[b.status] || b.updatedAt - a.updatedAt ||
    a.serverId.localeCompare(b.serverId) || a.agentId.localeCompare(b.agentId));
  const current = selected ?? sessions[0];
  const overview: PetSessionOverview | null = current ? {
    current,
    compact: team && team.totalCount > 0 && current.status === "running"
      ? `${!collapsed && team.cycleNumber ? `第${team.cycleNumber}轮 · ` : ""}${team.completedCount}/${team.totalCount}`
      : labels[current.status],
    others: sessions.length - 1,
    pending: sessions.reduce((sum, entry) => sum + Number(entry !== current && entry.status === "needs_input"), 0),
  } : null;

  // 委派成员不在主会话任务列表中；仅在收起时合并当前团队，保留其他主机的紧急提醒。
  if (collapsed && selected && selected.status !== "idle") {
    const { serverId, agentId, title, updatedAt, status } = selected;
    const merged = tasks.filter(t => t.serverId !== serverId || t.agentId !== agentId);
    const index = merged.findIndex(t => SESSION_PRIORITY[t.status] >= SESSION_PRIORITY[status]);
    merged.splice(index < 0 ? merged.length : index, 0, { serverId, agentId, title, updatedAt, status });
    tasks = merged;
  }
  return { sessions, overview, tasks };
}
