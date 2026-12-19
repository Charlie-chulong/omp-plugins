import { describe, expect, it, vi } from "vitest";
import type { OmpAgent, OmpAgentListResult, OmpAgentUpdate, OmpApi, OmpWorkspace, OmpWorkspaceListResult, OmpWorkspaceUpdate } from "@omp-desktop/client";
import { PARENT_AGENT_ID_LABEL } from "@omp-desktop/protocol/agent-labels";
import { defaultTeamSetup, type TeamActivity, type TeamView } from "@omp-desktop/protocol/agent-team";
import { deriveDesktopPetTeams } from "./team-model.js";
import { PetHostActivityDirectory, petActivityAgent, petAgentLabels } from "./client-host.js";
import { deriveDesktopPetTasks } from "./model.js";
function agent(id: string, extra: Partial<OmpAgent> = {}): OmpAgent {
  return {
    id, provider: "omp", cwd: "/pets", workspaceId: "workspace", model: "selected", createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:01:00Z", lastUserMessageAt: null, status: "running", currentModeId: "full", availableModes: [], pendingPermissions: [], persistence: null, title: id, labels: {},
    capabilities: {
      supportsStreaming: false,
      supportsSessionPersistence: false,
      supportsDynamicModes: false,
      supportsMcpServers: false,
      supportsReasoningStream: false,
      supportsToolInvocations: false,
    },
    ...extra,
  };
}
function workspace(name = "Renamed workspace"): OmpWorkspace {
  return { id: "workspace", name, title: name } as OmpWorkspace;
}
function page(agents: OmpAgent[], seq: number, generation = "one", cursor: string | null = null): OmpAgentListResult {
  return { requestId: "read", entries: agents.map((agent) => ({ agent, project: {} as OmpAgentListResult["entries"][number]["project"] })), pageInfo: { nextCursor: cursor, prevCursor: null, hasMore: !!cursor }, sync: { generation, headSeq: seq, mode: "snapshot", removals: [] } };
}
function deferred<T>() { return Promise.withResolvers<T>(); }
function host() {
  let updateAgent!: (update: OmpAgentUpdate) => void;
  let updateWorkspace!: (update: OmpWorkspaceUpdate) => void;
  const releaseAgents = vi.fn();
  const releaseWorkspaces = vi.fn();
  const list = vi.fn(async () => page([agent("primary"), agent("secondary", { createdAt: "2026-11-02T00:00:00Z" })], 2));
  const listWorkspaces = vi.fn(async (): Promise<OmpWorkspaceListResult> => ({ requestId: "workspaces", entries: [workspace()], emptyProjects: [], pageInfo: { nextCursor: null, prevCursor: null, hasMore: false } }));
  const omp = { hostId: "local", agents: { list, watch: vi.fn(async (listener: (update: OmpAgentUpdate) => void) => { updateAgent = listener; return releaseAgents; }) }, workspaces: { list: listWorkspaces, subscribe: vi.fn((listener: (update: OmpWorkspaceUpdate) => void) => { updateWorkspace = listener; return releaseWorkspaces; }) } } as unknown as OmpApi;
  const changed = vi.fn();
  const directory = new PetHostActivityDirectory(omp, "connection-1", changed);
  return { omp, directory, list, listWorkspaces, changed, releaseAgents, releaseWorkspaces, updateAgent: (update: OmpAgentUpdate) => updateAgent(update), updateWorkspace: (update: OmpWorkspaceUpdate) => updateWorkspace(update) };
}
describe("context-owned public task directory", () => {
  it("uses real snapshots, renamed primary workspace titles and independent main tasks", async () => {
    const h = host();
    await h.directory.start();
    const snapshot = h.directory.snapshot();
    expect(snapshot.revision).toEqual({ generation: "one", seq: 2 });
    expect(snapshot.resolveAgentLabel(snapshot.agents[0]!, "Untitled")).toBe("Renamed workspace");
    expect(snapshot.resolveAgentLabel(snapshot.agents[1]!, "Untitled")).toBe("secondary");
    h.updateWorkspace({ kind: "upsert", workspace: workspace("Changed immediately") });
    const renamed = h.directory.snapshot();
    expect(renamed.resolveAgentLabel(renamed.agents[0]!, "Untitled")).toBe("Changed immediately");
    expect(h.listWorkspaces).toHaveBeenCalledWith({ page: { limit: 200 } });
    h.directory.dispose();
    expect(h.releaseAgents).toHaveBeenCalledOnce();
    expect(h.releaseWorkspaces).toHaveBeenCalledOnce();
  });
  it("buffers changes through a multi-page read and cannot restore removed or acknowledged work", async () => {
    const h = host();
    await h.directory.start();
    const pending = deferred<OmpAgentListResult>();
    h.list.mockResolvedValueOnce(page([agent("primary")], 2, "one", "second")).mockImplementationOnce(() => pending.promise);
    const refresh = h.directory.refresh();
    await Promise.resolve();
    h.updateAgent({ kind: "remove", agentId: "primary", generation: "one", seq: 3 });
    h.updateAgent({ kind: "upsert", agent: agent("secondary", { status: "idle", requiresAttention: false }), generation: "one", seq: 4 });
    pending.resolve(page([agent("secondary")], 2));
    await refresh;
    const snapshot = h.directory.snapshot();
    expect(snapshot.revision).toEqual({ generation: "one", seq: 4 });
    expect(snapshot.agents.map(({ id }) => id)).toEqual(["secondary"]);
    expect(deriveDesktopPetTasks(snapshot.agents, new Set(["local"]), "Untitled", "local", snapshot.resolveAgentLabel)).toEqual([]);
    h.directory.dispose();
  });
  it("proves generation transitions using the service-requested prior generation", async () => {
    const h = host();
    await h.directory.start();
    h.list.mockResolvedValueOnce(page([agent("new")], 1, "two"));
    await h.directory.refresh("one");
    expect(h.list).toHaveBeenLastCalledWith({ scope: "active", page: { limit: 200 }, sync: { generation: "one" } });
    expect(h.directory.snapshot().revision).toEqual({ generation: "two", seq: 1, previousGeneration: "one" });
    h.directory.dispose();
  });
  it("does not publish removed snapshots when an old event arrives", async () => {
    const h = host();
    await h.directory.start();
    h.updateAgent({ kind: "remove", agentId: "primary", generation: "one", seq: 3 });
    h.updateAgent({ kind: "upsert", agent: agent("primary"), generation: "one", seq: 2 });
    expect(h.directory.snapshot().agents.map(({ id }) => id)).toEqual(["secondary"]);
    h.directory.dispose();
  });
  it("buffers workspace renames emitted while the directory snapshot is pending", async () => {
    const h = host();
    const pending = deferred<OmpWorkspaceListResult>();
    h.listWorkspaces.mockImplementationOnce(() => pending.promise);
    const started = h.directory.start();
    await Promise.resolve();
    h.updateWorkspace({ kind: "upsert", workspace: workspace("Live rename") });
    pending.resolve({ requestId: "snapshot", entries: [workspace("Old name")], emptyProjects: [], pageInfo: { nextCursor: null, prevCursor: null, hasMore: false } });
    await started;
    const snapshot = h.directory.snapshot();
    expect(snapshot.resolveAgentLabel(snapshot.agents[0]!, "Untitled")).toBe("Live rename");
    h.directory.dispose();
  });
});

function teamHost() {
  const h = host();
  const lead = agent("lead", { title: "基米王", features: [{ type: "select", id: "workflow_mode", value: "team", label: "Mode", options: [] }] });
  const view: TeamView = {
    leadId: lead.id, revision: 1, setup: { ...defaultTeamSetup(), leadName: "基米王" }, availableCycles: [1],
    cycle: { number: 1, phase: "running", objective: "Build", workers: [], error: null, summary: null },
  };
  const activity: TeamActivity = { cycle: 1, messages: [], notes: [], nextCursor: null, hasMore: false };
  const unsubscribe = vi.fn(async () => {});
  const lease = { view, unsubscribe };
  let event!: (e: { leadId: string; revision: number }) => void;
  const teams = {
    watch: vi.fn(async () => lease),
    get: vi.fn(async (): Promise<TeamView | null> => view),
    activity: vi.fn(async () => activity),
    subscribe: (listener: typeof event) => { event = listener; return vi.fn(); },
  };
  Object.assign(h.omp, { teams });
  h.list.mockResolvedValue(page([lead], 2));
  return { ...h, teams, lease, activity, notify: (revision: number) => event({ leadId: lead.id, revision }),
    remove: () => h.updateAgent({ kind: "remove", agentId: lead.id, generation: "one", seq: 3 }) };
}

describe("team watch ownership", () => {
  it("keeps the lease view when activity fails, then releases it exactly once on removal", async () => {
    const h = teamHost();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      h.teams.activity.mockRejectedValueOnce(new Error("history unavailable"));
      await h.directory.start();
      expect(h.directory.snapshot().teamViews.get("lead")).toEqual(h.lease.view);
      expect(h.directory.snapshot().teamActivities.has("lead")).toBe(false);
      h.remove();
      expect(h.directory.snapshot().teamViews.has("lead")).toBe(false);
    } finally {
      warn.mockRestore();
      h.directory.dispose();
    }
    expect(h.lease.unsubscribe).toHaveBeenCalledOnce();
  });

  it("retains a late lease across newer refreshes without reverting their view or activity", async () => {
    const h = teamHost();
    const initial = deferred<typeof h.lease>();
    const older = deferred<TeamView>();
    h.teams.watch.mockReturnValueOnce(initial.promise);
    h.teams.get.mockReturnValueOnce(older.promise).mockResolvedValueOnce({ ...h.lease.view, revision: 3 });
    await h.directory.start();
    h.notify(2);
    h.notify(3);
    await vi.waitFor(() => expect(h.directory.snapshot().teamActivities.get("lead")).toEqual(h.activity));
    older.resolve({ ...h.lease.view, revision: 2 });
    initial.resolve(h.lease);
    await Promise.all([older.promise, initial.promise]);
    expect(h.directory.snapshot().teamViews.get("lead")?.revision).toBe(3);
    expect(h.lease.unsubscribe).not.toHaveBeenCalled();
    h.directory.dispose();
    expect(h.lease.unsubscribe).toHaveBeenCalledOnce();
  });

  it.each(["remove", "dispose"] as const)("releases a watch acquired after %s without publishing it", async reason => {
    const h = teamHost();
    const pending = deferred<typeof h.lease>();
    h.teams.watch.mockReturnValueOnce(pending.promise);
    await h.directory.start();
    if (reason === "remove") h.remove();
    else h.directory.dispose();
    pending.resolve(h.lease);
    await pending.promise;
    expect(h.lease.unsubscribe).toHaveBeenCalledOnce();
    expect(h.directory.snapshot().teamViews.has("lead")).toBe(false);
    h.directory.dispose();
  });

  it("allows a new watch on the next directory sync after initial failure", async () => {
    const h = teamHost();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      h.teams.watch.mockRejectedValueOnce(new Error("offline"));
      await h.directory.start();
      await h.directory.refresh();
      expect(h.directory.snapshot().teamViews.get("lead")?.setup.leadName).toBe("基米王");
    } finally {
      h.directory.dispose();
      warn.mockRestore();
    }
  });

  it("keeps the explicit lead name while the lease is pending, then uses the configured name on arrival", async () => {
    const h = teamHost();
    const pending = deferred<typeof h.lease>();
    h.teams.watch.mockReturnValueOnce(pending.promise);
    const team = () => {
      const snapshot = h.directory.snapshot();
      return deriveDesktopPetTeams({ ...snapshot, resolveLabel: snapshot.resolveAgentLabel,
        untitledLabel: "Untitled", canControl: false, canApprove: false })[0]!;
    };
    try {
      await h.directory.start();
      expect(team()).toMatchObject({ hasFullTeamApi: false, members: [{ teamName: "基米王", name: "Renamed workspace" }] });
      const setup = { ...h.lease.view.setup, leadName: "配置名" };
      pending.resolve({ ...h.lease, view: { ...h.lease.view, setup } });
      await pending.promise;
      expect(team()).toMatchObject({ hasFullTeamApi: true, members: [{ teamName: "配置名", name: "Renamed workspace" }] });
    } finally {
      h.directory.dispose();
    }
  });
});

describe("pet main conversation identity", () => {
  it("excludes delegated agents even across workspaces or with an absent parent", () => {
    const agents = [agent("primary"), agent("child", { labels: { [PARENT_AGENT_ID_LABEL]: "missing" }, workspaceId: "other" })];
    const mapped = agents.map(petActivityAgent);
    const tasks = deriveDesktopPetTasks(mapped, new Set(["local"]), "Untitled", "local", petAgentLabels(agents, new Map([["workspace", workspace()]])));
    expect(tasks.map(({ agentId }) => agentId)).toEqual(["primary"]);
  });
});
