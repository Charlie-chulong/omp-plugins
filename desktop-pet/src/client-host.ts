import { useEffect, useState } from "react";
import type { OmpAgent, OmpAgentUpdate, OmpApi, OmpTeamActions, OmpTeamWatch, OmpWorkspace, OmpWorkspaceUpdate } from "@omp-desktop/client";
import type { TeamActivity, TeamView } from "@omp-desktop/protocol/agent-team";
import { collectTeamLeadIds } from "./team-model.js";
import type { PluginClientContext, PluginHostConnection, PluginHostDescriptor } from "@omp-desktop/plugin";
import { isDelegatedAgent } from "@omp-desktop/protocol/agent-labels";
import type { DesktopPetRevision } from "./types.js";

export interface PetActivityAgent {
  readonly id: string;
  readonly serverId?: string;
  readonly archivedAt?: Date | null;
  readonly labels: Record<string, string>;
  readonly provider?: string;
  readonly model?: string | null;
  readonly lastError?: string | null;
  readonly features?: OmpAgent["features"];
  readonly pendingPermissionCount?: number;
  readonly pendingPermissions?: readonly unknown[];
  readonly requiresAttention?: boolean;
  readonly attentionReason?: "permission" | "error" | "finished" | null;
  readonly status: string;
  readonly title?: string | null;
  readonly lastActivityAt: Date;
  readonly attentionTimestamp?: Date | null;
  readonly workspaceId?: string | null;
}
export interface PetHostActivity {
  readonly serverId: string;
  readonly connected: boolean;
  readonly revision: DesktopPetRevision | null;
  readonly connectionKey: string;
  readonly agents: readonly PetActivityAgent[];
  readonly teamViews: ReadonlyMap<string, TeamView>;
  readonly teamActivities: ReadonlyMap<string, TeamActivity>;
  resolveAgentLabel(agent: PetActivityAgent, untitled: string): string;
}
export interface PetConnectedHost extends PluginHostDescriptor { readonly connection: PluginHostConnection }
export function usePetHosts(ctx: PluginClientContext): readonly PetConnectedHost[] {
  const [hosts, setHosts] = useState<readonly PetConnectedHost[]>([]);
  useEffect(() => {
    const update = () => {
      const next = ctx.hosts.list().flatMap((host) => {
        const connection = host.online ? ctx.hosts.get(host.id) : null;
        return connection ? [{ ...host, connection }] : [];
      });
      setHosts((current) => current.length === next.length && current.every((host, index) => host.id === next[index]!.id && host.label === next[index]!.label && host.connection === next[index]!.connection) ? current : next);
    };
    const release = ctx.hosts.subscribe(update);
    update();
    return release;
  }, [ctx]);
  return hosts;
}
export function petActivityAgent(agent: OmpAgent): PetActivityAgent {
  return {
    ...agent,
    archivedAt: agent.archivedAt ? new Date(agent.archivedAt) : null,
    lastActivityAt: new Date(agent.updatedAt),
    attentionTimestamp: agent.attentionTimestamp ? new Date(agent.attentionTimestamp) : null,
  };
}
export function petAgentLabels(agents: readonly OmpAgent[], workspaces: ReadonlyMap<string, OmpWorkspace>): (agent: PetActivityAgent, untitled: string) => string {
  const primary = new Map<string, OmpAgent>();
  for (const agent of agents) {
    if (!agent.workspaceId || agent.archivedAt || isDelegatedAgent(agent)) continue;
    const current = primary.get(agent.workspaceId);
    if (!current || Date.parse(agent.createdAt) < Date.parse(current.createdAt) || (agent.createdAt === current.createdAt && agent.id < current.id)) primary.set(agent.workspaceId, agent);
  }
  return (agent, untitled) => {
    if (agent.workspaceId && primary.get(agent.workspaceId)?.id === agent.id) {
      const workspace = workspaces.get(agent.workspaceId);
      if (workspace) return workspace.title?.trim() || workspace.name;
    }
    const title = agent.title?.trim();
    return title && title.toLowerCase() !== "new agent" ? title : untitled;
  };
}

interface TeamWatch {
  lease?: OmpTeamWatch;
  requested: number;
  applied: number;
}

/** Owns agent observation; workspace events use the app connection's existing directory lease. */
export class PetHostActivityDirectory {
  private agents = new Map<string, OmpAgent>();
  private workspaces = new Map<string, OmpWorkspace>();
  private readonly teamViews = new Map<string, TeamView>();
  private readonly teamActivities = new Map<string, TeamActivity>();
  private readonly watches = new Map<string, TeamWatch>();
  private revision: DesktopPetRevision | null = null;
  private refreshing: Promise<void> | null = null;
  private buffered: OmpAgentUpdate[] | null = null;
  private disposed = false;
  private releases: (() => void)[] = [];
  constructor(readonly omp: OmpApi, readonly connectionKey: string, private readonly changed: () => void) {}
  snapshot(): PetHostActivity {
    const agents = [...this.agents.values()];
    return {
      serverId: this.omp.hostId, connected: true, revision: this.revision, connectionKey: this.connectionKey,
      agents: agents.map(petActivityAgent), resolveAgentLabel: petAgentLabels(agents, this.workspaces),
      teamViews: new Map(this.teamViews), teamActivities: new Map(this.teamActivities),
    };
  }
  async start(): Promise<void> {
    const teams = this.omp.teams;
    if (teams) {
      try {
        this.releases.push(teams.subscribe(({ leadId, revision }) => {
          const watch = this.watches.get(leadId);
          if (!watch || (this.teamViews.get(leadId)?.revision ?? -1) >= revision) return;
          void this.readTeam(teams, leadId, watch, ++watch.requested);
        }));
      } catch (error) {
        console.warn("Could not subscribe to pet team events", error);
      }
    }
    const workspaceUpdates: OmpWorkspaceUpdate[] = [];
    let loadingWorkspaces = true;
    const applyWorkspace = (update: (typeof workspaceUpdates)[number]) => {
      if (update.kind === "upsert") this.workspaces.set(update.workspace.id, update.workspace);
      else this.workspaces.delete(update.id);
    };
    this.releases.push(this.omp.workspaces.subscribe((update) => {
      if (this.disposed) return;
      if (loadingWorkspaces) workspaceUpdates.push(update);
      else { applyWorkspace(update); this.changed(); }
    }));
    const releaseAgents = await this.omp.agents.watch((update) => {
      if (this.disposed) return;
      if (this.buffered) this.buffered.push(update);
      else { this.applyAgent(update); this.syncTeams(); this.changed(); }
    });
    if (this.disposed) { releaseAgents(); return; }
    this.releases.push(releaseAgents);
    const workspaceRead = async () => {
      let cursor: string | undefined;
      do {
        const page = await this.omp.workspaces.list({ page: { limit: 200, ...(cursor ? { cursor } : {}) } });
        if (this.disposed) return;
        for (const workspace of page.entries) this.workspaces.set(workspace.id, workspace);
        cursor = page.pageInfo.hasMore ? page.pageInfo.nextCursor ?? undefined : undefined;
        if (page.pageInfo.hasMore && !cursor) throw new Error("Workspace directory page is missing its cursor.");
      } while (cursor);
      loadingWorkspaces = false;
      for (const update of workspaceUpdates) applyWorkspace(update);
    };
    await Promise.all([workspaceRead(), this.refresh()]);
    if (!this.disposed) this.changed();
  }
  refresh(previousGeneration?: string): Promise<void> {
    if (this.refreshing) return this.refreshing.then(() => previousGeneration ? this.refresh(previousGeneration) : undefined);
    const read = async () => {
      const next = new Map<string, OmpAgent>();
      let revision: DesktopPetRevision | null = null;
      let cursor: string | undefined;
      this.buffered = [];
      try {
        do {
          const page = await this.omp.agents.list({ scope: "active", page: { limit: 200, ...(cursor ? { cursor } : {}) }, ...(previousGeneration ? { sync: { generation: previousGeneration } } : {}) });
          if (this.disposed) return;
          if (page.sync) {
            if (revision && revision.generation !== page.sync.generation) throw new Error("Agent directory generation changed during pagination.");
            revision ??= { generation: page.sync.generation, seq: page.sync.headSeq, ...(previousGeneration && previousGeneration !== page.sync.generation ? { previousGeneration } : {}) };
          }
          for (const entry of page.entries) next.set(entry.agent.id, entry.agent);
          cursor = page.pageInfo.hasMore ? page.pageInfo.nextCursor ?? undefined : undefined;
          if (page.pageInfo.hasMore && !cursor) throw new Error("Agent directory page is missing its cursor.");
        } while (cursor);
        this.agents = next;
        this.revision = revision;
      } finally {
        const updates = this.buffered;
        this.buffered = null;
        for (const update of updates ?? []) this.applyAgent(update);
        if (!this.disposed) { this.syncTeams(); this.changed(); }
      }
    };
    const pending = read().finally(() => { this.refreshing = null; });
    this.refreshing = pending;
    return pending;
  }
  private applyAgent(update: OmpAgentUpdate): void {
    if (this.revision && update.generation) {
      if (update.generation !== this.revision.generation) { this.revision = null; }
      else if (update.seq !== undefined && update.seq <= this.revision.seq) return;
      else if (update.seq !== undefined) this.revision = { ...this.revision, seq: update.seq };
    }
    if (update.kind === "upsert") this.agents.set(update.agent.id, update.agent);
    else this.agents.delete(update.agentId);
  }
  private syncTeams(): void {
    const teams = this.omp.teams;
    if (!teams) return;
    const leads = new Set(collectTeamLeadIds(this.agents.values()));
    for (const leadId of this.watches.keys()) {
      if (!leads.has(leadId)) this.releaseTeam(leadId);
    }
    for (const leadId of leads) {
      if (this.watches.has(leadId)) continue;
      const watch: TeamWatch = { requested: 0, applied: -1 };
      this.watches.set(leadId, watch);
      void this.readTeam(teams, leadId, watch, 0);
    }
  }

  private async readTeam(teams: OmpTeamActions, leadId: string, watch: TeamWatch, generation: number): Promise<void> {
    let view: TeamView | null;
    try {
      if (generation === 0) {
        const lease = await teams.watch(leadId, { includeAssignments: true });
        watch.lease = lease;
        view = lease.view;
        // 刷新可以先于初次订阅完成，但只有移除或替换订阅才释放租约。
        if (this.watches.get(leadId) !== watch) return this.unsubscribe(leadId, lease);
      } else {
        view = await teams.get(leadId, { includeAssignments: true });
        if (watch.requested !== generation || this.watches.get(leadId) !== watch) return;
      }
    } catch (error) {
      if (this.watches.get(leadId) !== watch) return;
      if (generation === 0) this.releaseTeam(leadId);
      console.warn("Could not read pet team", leadId, error);
      return;
    }
    if (watch.applied > generation) return;
    watch.applied = generation;
    try {
      if (this.teamViews.get(leadId)?.cycle?.number !== view?.cycle?.number) {
        this.teamActivities.delete(leadId);
      }
      if (view) this.teamViews.set(leadId, view);
      else this.teamViews.delete(leadId);
      this.changed();
      if (!view?.cycle || this.watches.get(leadId) !== watch) return;
      const activity = await teams.activity(leadId, view.cycle.number, { limit: 20 });
      if (this.watches.get(leadId) !== watch || watch.applied !== generation) return;
      this.teamActivities.set(leadId, activity);
      this.changed();
    } catch (error) {
      if (this.watches.get(leadId) === watch) console.warn("Could not read pet team activity", leadId, error);
    }
  }

  private releaseTeam(leadId: string): void {
    const watch = this.watches.get(leadId);
    this.watches.delete(leadId);
    this.teamViews.delete(leadId);
    this.teamActivities.delete(leadId);
    if (watch?.lease) void this.unsubscribe(leadId, watch.lease);
  }

  private async unsubscribe(leadId: string, lease: OmpTeamWatch): Promise<void> {
    try {
      await lease.unsubscribe();
    } catch (error) {
      console.warn("Could not release pet team watch", leadId, error);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const leadId of this.watches.keys()) this.releaseTeam(leadId);
    for (const release of this.releases.splice(0)) release();
  }
}
