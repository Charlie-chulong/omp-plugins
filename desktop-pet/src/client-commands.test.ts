import type { PluginClientContext } from "@omp-desktop/plugin";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executePetTeamCommand, startPetCommandPoller } from "./client-commands.js";
import type { PetConnectedHost } from "./client-host.js";
import { PetCommandQueue } from "./command-queue.js";
import { petCompleteCommandRpc, petPollCommandRpc } from "./rpc.js";
import type { PetTeamCommand } from "./types.js";

const base = { serverId: "remote", id: "command-1" };
const team = { ...base, leadId: "lead-1" };
const message = { ...team, kind: "team.sendMessage", to: "worker-2", text: "status?", urgent: true } as const;
const permission = { ...base, kind: "agent.respondPermission", agentId: "agent-3", requestId: "request-4", allow: true } as const;
const actions = [
  [{ ...team, kind: "team.pause" }, "pause", [team.leadId]],
  [{ ...team, kind: "team.resume" }, "resume", [team.leadId]],
  [{ ...team, kind: "team.stop" }, "stop", [team.leadId]],
  [{ ...team, kind: "team.cancelWorker", workerId: "worker-2" }, "cancelWorker", [team.leadId, "worker-2"]],
  [message, "sendMessage", [team.leadId, { to: "worker-2", text: "status?", urgent: true }]],
  [{ ...team, kind: "team.setNote", key: "task", value: "done" }, "setNote", [team.leadId, { key: "task", value: "done" }]],
  [{ ...team, kind: "team.deleteNote", key: "task" }, "deleteNote", [team.leadId, "task"]],
] as const satisfies readonly (readonly [PetTeamCommand, string, readonly unknown[]])[];

function connected(withTeams = true, id = base.serverId) {
  const teams = {
    pause: vi.fn(), resume: vi.fn(), stop: vi.fn(), cancelWorker: vi.fn(),
    sendMessage: vi.fn(), setNote: vi.fn(), deleteNote: vi.fn(),
  };
  const agent = { send: vi.fn(), stop: vi.fn(), respondToPermission: vi.fn() };
  const ref = vi.fn(() => agent);
  const omp = { agents: { ref }, ...(withTeams ? { teams } : {}) };
  const host = { id, connection: { omp } } as unknown as PetConnectedHost;
  return { host, teams, agent, ref };
}

describe("executePetTeamCommand", () => {
  it.each(actions)("prefers teams.%s over agent fallbacks", async (command, method, args) => {
    const { host, teams, ref } = connected();
    await expect(executePetTeamCommand(host, command)).resolves.toEqual({ ok: true });
    expect(teams[method]).toHaveBeenCalledExactlyOnceWith(...args);
    expect(ref).not.toHaveBeenCalled();
  });

  it.each(actions)("without teams: %o only falls back for a supported target", async (command) => {
    const { host, ref, agent } = connected(false);
    const result = await executePetTeamCommand(host, command);
    if (command.kind === "team.stop" || command.kind === "team.cancelWorker") {
      expect(result).toEqual({ ok: true });
      expect(ref).toHaveBeenCalledExactlyOnceWith(command.kind === "team.stop" ? team.leadId : "worker-2");
      expect(agent.stop).toHaveBeenCalledOnce();
    } else {
      expect(result).toEqual({ ok: false, error: expect.any(String) });
      expect(ref).not.toHaveBeenCalled();
    }
  });

  it.each(["lead", "all"])("reports lead-only delivery for %s without teams", async (to) => {
    const { host, ref, agent } = connected(false);
    const result = await executePetTeamCommand(host, { ...message, to });
    expect(result).toMatchObject({ ok: true, message: expect.stringContaining("领队") });
    expect(ref).toHaveBeenCalledExactlyOnceWith(team.leadId);
    expect(agent.send).toHaveBeenCalledExactlyOnceWith(message.text);
  });

  it.each([true, false])("maps allow, deny and action selection with teams=%s", async (withTeams) => {
    const { host, ref, agent } = connected(withTeams);
    await expect(executePetTeamCommand(host, { ...permission, optionId: "once" })).resolves.toEqual({ ok: true });
    await expect(executePetTeamCommand(host, { ...permission, allow: false })).resolves.toEqual({ ok: true });
    expect(ref.mock.calls).toEqual([[permission.agentId], [permission.agentId]]);
    expect(agent.respondToPermission.mock.calls).toStrictEqual([
      [permission.requestId, { behavior: "allow", selectedActionId: "once" }],
      [permission.requestId, { behavior: "deny" }],
    ]);
  });

  it("rejects mismatched hosts before execution and surfaces host failures as outcomes", async () => {
    const { host, teams } = connected();
    await expect(executePetTeamCommand(host, { ...message, serverId: "other" })).resolves.toMatchObject({ ok: false });
    expect(teams.sendMessage).not.toHaveBeenCalled();
    teams.sendMessage.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce("unavailable");
    await expect(executePetTeamCommand(host, message)).resolves.toEqual({ ok: false, error: "offline" });
    await expect(executePetTeamCommand(host, message)).resolves.toEqual({ ok: false, error: "unavailable" });
  });
});

function poller(hosts: PetConnectedHost[], grantedCapabilities = ["agents.prompt", "agents.permissions"]) {
  const controller = new AbortController();
  const rpc = vi.fn().mockReturnValue(new Promise<never>(() => {}));
  const ctx = { rpc, signal: controller.signal, installation: { grantedCapabilities } } as unknown as PluginClientContext;
  const onError = vi.fn();
  const start = () => startPetCommandPoller({ ctx, senderId: 7, getHosts: () => hosts, onError });
  return { start, controller, rpc, onError };
}

describe("startPetCommandPoller", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("backs off with no hosts or a failed poll, then resumes immediately after an empty poll", async () => {
    const hosts: PetConnectedHost[] = [];
    const { start, rpc, onError } = poller(hosts);
    const error = new Error("connection lost");
    rpc.mockRejectedValueOnce(error).mockResolvedValueOnce({ command: null });
    const stop = start();
    hosts.push(connected().host);
    await vi.advanceTimersByTimeAsync(1499);
    expect(rpc).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onError).toHaveBeenCalledExactlyOnceWith(error);
    await vi.advanceTimersByTimeAsync(1499);
    expect(rpc).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(2);
    expect(rpc).toHaveBeenCalledTimes(3);
    stop();
  });

  it("retries lost acknowledgements without replaying the host action or polling for more work", async () => {
    const queue = new PetCommandQueue();
    const local = connected(true, "local");
    const remote = connected(false);
    const { start, rpc, onError } = poller([local.host, remote.host]);
    const result = queue.enqueue({ kind: "team.sendMessage", serverId: base.serverId, leadId: team.leadId, to: "all", text: message.text });
    const command = await queue.poll(7, [base.serverId]);
    const error = new Error("ack lost");
    rpc.mockResolvedValueOnce({ command }).mockRejectedValueOnce(error).mockImplementationOnce((_, outcome) => {
      queue.complete(outcome.id, outcome, outcome.senderId);
      return { acknowledged: true };
    });
    const stop = start();
    await vi.advanceTimersByTimeAsync(1499);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenNthCalledWith(1, petPollCommandRpc, { senderId: 7, serverIds: ["local", "remote"] });
    expect(onError).toHaveBeenCalledExactlyOnceWith(error);
    expect(local.teams.sendMessage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    const completion = { senderId: 7, id: command!.id, ok: true, message: expect.stringContaining("领队") };
    expect(rpc).toHaveBeenNthCalledWith(2, petCompleteCommandRpc, completion);
    expect(rpc).toHaveBeenNthCalledWith(3, petCompleteCommandRpc, completion);
    await expect(result).resolves.toMatchObject({ ok: true, message: completion.message });
    expect(remote.agent.send).toHaveBeenCalledExactlyOnceWith(message.text);
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    { command: permission, granted: "agents.prompt", missing: "agents.permissions" },
    { command: message, granted: "agents.permissions", missing: "agents.prompt" },
  ])("requires $missing even with $granted", async ({ command, granted, missing }) => {
    const { host, teams, ref } = connected();
    const { rpc, start } = poller([host], [granted]);
    rpc.mockResolvedValueOnce({ command });
    const stop = start();
    await vi.advanceTimersByTimeAsync(0);
    expect(rpc).toHaveBeenLastCalledWith(petCompleteCommandRpc, { senderId: 7, id: command.id, ok: false, error: expect.stringContaining(missing) });
    expect(ref).not.toHaveBeenCalled();
    expect(teams.sendMessage).not.toHaveBeenCalled();
    stop();
  });

  it("reports a disconnect between polling and dispatch instead of using the stale host", async () => {
    const { host, teams } = connected();
    const hosts = [host];
    const { rpc, start } = poller(hosts);
    rpc.mockResolvedValueOnce({ command: message });
    const stop = start();
    hosts.pop();
    await vi.advanceTimersByTimeAsync(0);
    expect(teams.sendMessage).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenLastCalledWith(petCompleteCommandRpc, { senderId: 7, id: message.id, ok: false, error: expect.any(String) });
    stop();
  });

  it("rejects a claim returned after stop without executing it", async () => {
    const { host, teams } = connected();
    const { rpc, start } = poller([host]);
    rpc.mockResolvedValueOnce({ command: message }).mockResolvedValueOnce({ acknowledged: true });
    const stop = start();
    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(teams.sendMessage).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenLastCalledWith(petCompleteCommandRpc, {
      senderId: 7, id: message.id, ok: false, error: expect.stringContaining("重启"),
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports the actual outcome when stopped during execution", async () => {
    const { host, teams } = connected();
    const { rpc, start } = poller([host]);
    rpc.mockResolvedValueOnce({ command: message }).mockResolvedValueOnce({ acknowledged: true });
    teams.sendMessage.mockImplementationOnce(() => stop());
    const stop = start();
    await vi.advanceTimersByTimeAsync(0);
    expect(teams.sendMessage).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenLastCalledWith(petCompleteCommandRpc, { senderId: 7, id: message.id, ok: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ignores in-flight and future polls after abort", async () => {
    const { host, teams } = connected();
    const { rpc, start, controller } = poller([host]);
    rpc.mockResolvedValueOnce({ command: message });
    start();
    controller.abort();
    start();
    await vi.advanceTimersByTimeAsync(3000);
    expect(rpc).toHaveBeenCalledOnce();
    expect(teams.sendMessage).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels a scheduled retry on explicit stop", async () => {
    const { rpc, start } = poller([connected().host]);
    rpc.mockRejectedValueOnce(new Error("offline"));
    const stop = start();
    await vi.advanceTimersByTimeAsync(0);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(3000);
    expect(rpc).toHaveBeenCalledOnce();
  });
});
