import { z } from "zod";
import { SESSION_PRIORITY, teamStatus } from "./session-model.js";
import type {
  DesktopPetActivity,
  DesktopPetActivityResult,
  DesktopPetLabels,
  DesktopPetTask,
  DesktopPetTeam,
  DesktopPetThemePalette,
  DesktopPetRevision,
  PetTaskStatus,
} from "./types.js";

export const DEFAULT_PET_THEME: DesktopPetThemePalette = {
  mode: "dark", surface: "#181818", raised: "#232323", control: "#2e2e2e",
  border: "#383838", foreground: "#fafafa", foregroundMuted: "#a3a3a3",
  accent: "#22d3ee", accentForeground: "#000000", danger: "#f87171",
};
const lightTheme: DesktopPetThemePalette = {
  mode: "light", surface: "#fcfcfc", raised: "#eaeaea", control: "#e2e2e2",
  border: "#d8d8d8", foreground: "#141414", foregroundMuted: "#626262",
  accent: "#00788c", accentForeground: "#ffffff", danger: "#b42318",
};

function rgbChannels(color: string): number[] | null {
  if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(color)) {
    const width = color.length <= 5 ? 1 : 2;
    return [0, 1, 2].map((index) => {
      const offset = 1 + index * width;
      return parseInt(color.slice(offset, offset + width), 16) * (width === 1 ? 17 : 1);
    });
  }
  const match = /^rgb(a?)\( *(\d{1,3}) *, *(\d{1,3}) *, *(\d{1,3})(?: *, *(0|1|0?\.\d+|1\.0+))? *\)$/i.exec(color);
  if (!match || Boolean(match[1]) !== Boolean(match[5])) return null;
  const channels = match.slice(2, 5).map(Number);
  return channels.every((value) => value <= 255) ? channels : null;
}

const colorSchema = z.string().max(64).refine((value) => value.length <= 64 && rgbChannels(value) !== null);
const themeSchema = z.strictObject({
  mode: z.enum(["light", "dark"]),
  surface: colorSchema, raised: colorSchema, control: colorSchema, border: colorSchema,
  foreground: colorSchema, foregroundMuted: colorSchema, accent: colorSchema,
  accentForeground: colorSchema, danger: colorSchema,
}) satisfies z.ZodType<DesktopPetThemePalette>;

export function resolvePetTheme(colors: Record<string, unknown> = {}, themeName?: string): DesktopPetThemePalette {
  function pick(...keys: string[]) {
    for (const key of keys) {
      const value = colors[key];
      if (typeof value !== "string") continue;
      const color = value.trim();
      if (color.length <= 64 && rgbChannels(color)) return color;
    }
  }
  const surface = pick("surface0", "background");
  const rgb = surface && rgbChannels(surface);
  const light = rgb
    ? rgb[0]! * 299 + rgb[1]! * 587 + rgb[2]! * 114 >= 128000
    : /light/i.test(themeName ?? "");
  const base = light ? lightTheme : DEFAULT_PET_THEME;
  return {
    mode: base.mode,
    surface: surface ?? base.surface,
    raised: pick("surface1", "raised", "surface2") ?? base.raised,
    control: pick("control", "surface2") ?? base.control,
    border: pick("border", "borderSubtle") ?? base.border,
    foreground: pick("foreground") ?? base.foreground,
    foregroundMuted: pick("foregroundMuted", "mutedForeground") ?? base.foregroundMuted,
    accent: pick("accent") ?? base.accent,
    accentForeground: pick("accentForeground") ?? base.accentForeground,
    danger: pick("statusDanger") ?? base.danger,
  };
}

const PRIORITY: Record<PetTaskStatus, number> = {
  needs_input: 0,
  blocked: 1,
  ready: 2,
  running: 3,
};
export const DEFAULT_PET_ACTIVITY: DesktopPetActivity = {
  theme: DEFAULT_PET_THEME,
  connected: false,
  serverIds: [],
  revisions: {},
  tasks: [],
  fontFamily: "Segoe UI",
  labels: {
    idle: "All quiet",
    offline: "Offline",
    running: "Working",
    needs_input: "Needs your input",
    ready: "Ready to review",
    blocked: "Blocked",
    openApp: "Open OMP",
    openTask: "Open task",
    hide: "Hide companion",
    resetPosition: "Reset position",
    taskCount: "{{count}} tasks",
  },
};

const id = z.string().min(1).max(512);
const text = z.string().max(2048);
const count = z.number().int().nonnegative();
const member = z.object({
  id, name: text, teamName: text.nullish(), role: z.enum(["lead", "worker", "reviewer"]),
  phase: z.enum([
    "idle", "queued", "starting", "running", "waiting_children",
    "completed", "failed", "blocked", "canceled", "interrupted",
  ]),
  petStatus: z.enum(["idle", "needs_input", "blocked", "ready", "running"]),
  provider: text.optional(), modelId: text.nullish(),
  persona: z.enum(["iris", "claude", "codex", "gemini", "antigravity", "deepseek", "reviewer"])
    .transform((persona) => persona === "antigravity" ? "gemini" : persona),
  slotIndex: count, parentWorkerId: id.nullish(),
  assignment: text.nullish(), summary: text.nullish(), error: text.nullish(),
  waitingReason: text.nullish(), approvalStage: z.enum(["lead", "human"]).nullish(),
  pendingApprovalCount: count, reviewFocus: text.nullish(),
  reviewVerdict: z.enum(["pass", "block"]).nullish(), reviewEvidence: text.nullish(),
  checkpointSummary: text.nullish(), updatedAt: z.number().finite(), stoppable: z.boolean(),
});
const approval = z.object({
  serverId: id, agentId: id, memberName: text, requestId: id,
  kind: z.enum(["shell", "file", "question", "other"]),
  title: text, summary: text, detail: text.optional(),
  options: z.array(z.object({ id, label: text })).max(6).optional(),
});
const teamSchema = z.object({
  serverId: id, leadId: id, title: text, objective: text, cycleNumber: count.nullable(),
  phase: z.string().min(1).max(64), revision: count, hasFullTeamApi: z.boolean(),
  canControl: z.boolean(), canApprove: z.boolean(),
  completedCount: count, totalCount: count, awaitingHumanCount: count,
  reviewGate: z.object({
    state: z.enum(["waiting", "reviewing", "blocked", "passed"]), required: count, passed: count,
  }).nullable(),
  members: z.array(member).max(128),
  approvals: z.array(approval).max(128),
  messages: z.array(z.object({
    seq: count, senderId: id, senderName: text, to: id, toName: text, text, urgent: z.boolean(),
  })).max(20),
  notes: z.array(z.object({ key: id, value: text })).max(20),
  updatedAt: z.number().finite(),
}) satisfies z.ZodType<DesktopPetTeam>;

function parsePetRevision(value: unknown): DesktopPetRevision | null {
  if (value === null) return null;
  if (!value || typeof value !== "object") throw new Error("Invalid pet directory revision");
  const raw = value as Record<string, unknown>;
  if (
    typeof raw.generation !== "string" ||
    !raw.generation ||
    raw.generation.length > 512 ||
    typeof raw.seq !== "number" ||
    !Number.isSafeInteger(raw.seq) ||
    raw.seq < 0 ||
    (raw.previousGeneration !== undefined &&
      (typeof raw.previousGeneration !== "string" ||
        !raw.previousGeneration ||
        raw.previousGeneration.length > 512 ||
        raw.previousGeneration === raw.generation))
  ) {
    throw new Error("Invalid pet directory revision");
  }
  return {
    generation: raw.generation,
    seq: raw.seq,
    ...(raw.previousGeneration !== undefined ? { previousGeneration: raw.previousGeneration } : {}),
  };
}

function parsePetRevisions(
  values: Record<string, unknown>,
  serverIds: ReadonlySet<string>,
  connected: boolean,
): DesktopPetActivity["revisions"] {
  const revisions: DesktopPetActivity["revisions"] = {};
  for (const [serverId, raw] of Object.entries(values)) {
    if (!serverIds.has(serverId)) {
      if (!connected) continue;
      throw new Error("Invalid pet directory host");
    }
    revisions[serverId] = parsePetRevision(raw);
  }
  return revisions;
}

export function parsePetActivity(value: unknown): DesktopPetActivity {
  if (!value || typeof value !== "object") throw new Error("Invalid pet activity");
  const input = value as Record<string, unknown>;
  if (
    !Array.isArray(input.tasks) ||
    input.tasks.length > 10000 ||
    typeof input.connected !== "boolean" ||
    (input.teams !== undefined && (!Array.isArray(input.teams) || input.teams.length > 512)) ||
    !Array.isArray(input.serverIds) ||
    !input.serverIds.every(
      (id: unknown) => typeof id === "string" && id.length > 0 && id.length <= 512,
    ) ||
    typeof input.fontFamily !== "string" ||
    input.fontFamily.length > 512 ||
    !input.revisions ||
    typeof input.revisions !== "object" ||
    Array.isArray(input.revisions) ||
    !input.labels ||
    typeof input.labels !== "object"
  )
    throw new Error("Invalid pet activity snapshot");
  const rawLabels = input.labels as Record<string, unknown>;
  const labels = {} as DesktopPetLabels;
  for (const key of Object.keys(DEFAULT_PET_ACTIVITY.labels) as (keyof DesktopPetLabels)[]) {
    if (typeof rawLabels[key] !== "string" || rawLabels[key].length > 512)
      throw new Error(`Invalid pet label: ${key}`);
    labels[key] = rawLabels[key];
  }
  const serverIds = new Set<string>(input.connected ? (input.serverIds as string[]) : []);
  const revisions = parsePetRevisions(
    input.revisions as Record<string, unknown>,
    serverIds,
    input.connected,
  );
  const tasks: DesktopPetTask[] = input.tasks.map((raw: unknown) => {
    if (!raw || typeof raw !== "object") throw new Error("Invalid pet task");
    const task = raw as Record<string, unknown>;
    if (
      typeof task.serverId !== "string" ||
      !task.serverId ||
      task.serverId.length > 512 ||
      typeof task.agentId !== "string" ||
      !task.agentId ||
      task.agentId.length > 512 ||
      typeof task.title !== "string" ||
      task.title.length > 2048 ||
      typeof task.updatedAt !== "number" ||
      !Number.isFinite(task.updatedAt) ||
      typeof task.status !== "string" ||
      !Object.hasOwn(PRIORITY, task.status) ||
      (input.connected && !Object.hasOwn(revisions, task.serverId))
    )
      throw new Error("Invalid pet task fields");
    return {
      serverId: task.serverId,
      agentId: task.agentId,
      title: task.title,
      updatedAt: task.updatedAt,
      status: task.status as PetTaskStatus,
    };
  });
  const teams = input.teams?.map((raw: unknown) => {
    const team = teamSchema.parse(raw);
    if ((input.connected && !Object.hasOwn(revisions, team.serverId)) ||
        team.approvals.some((item) => item.serverId !== team.serverId)) {
      throw new Error("Invalid pet team host");
    }
    return team;
  });
  return {
    tasks: input.connected ? tasks : [],
    ...(teams !== undefined ? { teams: input.connected ? teams : [] } : {}),
    connected: input.connected,
    serverIds: [...serverIds],
    revisions,
    fontFamily: input.fontFamily,
    theme: input.theme === undefined ? DEFAULT_PET_THEME : themeSchema.parse(input.theme),
    labels,
  };
}

interface HostActivityRevision {
  revision: DesktopPetRevision | null;
  owner: number;
  report: DesktopPetActivity | null;
}

export class PetActivitySnapshots {
  private readonly snapshots = new Map<number, DesktopPetActivity>();
  private readonly hosts = new Map<string, HostActivityRevision>();

  publish(senderId: number, activity: DesktopPetActivity): DesktopPetActivityResult {
    this.snapshots.delete(senderId);
    this.snapshots.set(senderId, activity);
    const result: DesktopPetActivityResult = { revalidate: [] };
    if (!activity.connected) return result;
    for (const serverId of activity.serverIds) {
      if (!Object.hasOwn(activity.revisions, serverId)) continue;
      const revision = activity.revisions[serverId];
      const current = this.hosts.get(serverId);
      if (!current) {
        this.hosts.set(serverId, { revision, owner: senderId, report: activity });
      } else if (revision && !current.revision) {
        current.revision = revision;
        current.owner = senderId;
        current.report = activity;
      } else if (revision && current.revision) {
        if (revision.generation !== current.revision.generation) {
          // UUID epochs are unordered. Only a fresh daemon read made against our
          // current generation proves a transition; a late unknown epoch cannot.
          if (revision.previousGeneration !== current.revision.generation) {
            result.revalidate.push({ serverId, generation: current.revision.generation });
            continue;
          }
          current.revision = revision;
          current.owner = senderId;
          current.report = activity;
        } else if (revision.seq >= current.revision.seq) {
          current.revision = revision;
          current.owner = senderId;
          current.report = activity;
        } else {
          result.revalidate.push({ serverId, generation: current.revision.generation });
        }
      } else if (current.revision) {
        result.revalidate.push({ serverId, generation: current.revision.generation });
      } else if (current.owner === senderId || !this.hasReport(current.owner, serverId)) {
        // The existing protocol also supports legacy daemons without sequences.
        // Keep one writer rather than treating IPC arrival time as freshness.
        current.owner = senderId;
        current.report = activity;
      }
    }
    return result;
  }

  remove(senderId: number): void {
    this.snapshots.delete(senderId);
  }

  private hasReport(senderId: number, serverId: string): boolean {
    const activity = this.snapshots.get(senderId);
    return (
      !!activity?.connected &&
      activity.serverIds.includes(serverId) &&
      Object.hasOwn(activity.revisions, serverId)
    );
  }

  get(): DesktopPetActivity {
    let latest = DEFAULT_PET_ACTIVITY;
    const activeServers = new Set<string>();
    for (const activity of this.snapshots.values()) {
      latest = activity;
      if (activity.connected) {
        for (const serverId of activity.serverIds) activeServers.add(serverId);
      }
    }
    const tasks: DesktopPetTask[] = [];
    const byLead = new Map<string, DesktopPetTeam>();
    let hasTeams = latest.teams !== undefined;
    const revisions: DesktopPetActivity["revisions"] = {};
    for (const [serverId, host] of this.hosts) {
      if (!activeServers.has(serverId)) {
        host.report = null;
        continue;
      }
      // Directory state belongs to the host, not its publishing window. Keep the
      // newest accepted report while any window is connected; never revive an
      // older peer's tasks or lose real pending work when one publisher closes.
      const report = host.report;
      if (!report) continue;
      revisions[serverId] = host.revision;
      const byAgent = new Map<string, DesktopPetTask>();
      for (const task of report.tasks) {
        if (task.serverId !== serverId) continue;
        const previous = byAgent.get(task.agentId);
        if (
          !previous ||
          task.updatedAt > previous.updatedAt ||
          (task.updatedAt === previous.updatedAt &&
            PRIORITY[task.status] < PRIORITY[previous.status])
        ) {
          byAgent.set(task.agentId, task);
        }
      }
      tasks.push(...byAgent.values());
      if (report.teams) {
        hasTeams = true;
        for (const team of report.teams) {
          if (team.serverId !== serverId) continue;
          const key = JSON.stringify([serverId, team.leadId]);
          const previous = byLead.get(key);
          if (!previous || team.updatedAt > previous.updatedAt ||
              (team.updatedAt === previous.updatedAt && team.revision > previous.revision)) {
            byLead.set(key, team);
          }
        }
      }
    }
    tasks.sort(
      (a, b) =>
        PRIORITY[a.status] - PRIORITY[b.status] ||
        b.updatedAt - a.updatedAt ||
        a.serverId.localeCompare(b.serverId) ||
        a.agentId.localeCompare(b.agentId),
    );
    return {
      ...latest,
      serverIds: [...activeServers],
      revisions,
      connected: activeServers.size > 0,
      tasks,
      ...(hasTeams ? { teams: [...byLead.values()].sort((a, b) =>
        SESSION_PRIORITY[teamStatus(a)] - SESSION_PRIORITY[teamStatus(b)] || b.updatedAt - a.updatedAt ||
        a.serverId.localeCompare(b.serverId) || a.leadId.localeCompare(b.leadId),
      ) } : {}),
    };
  }
}
