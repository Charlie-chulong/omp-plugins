import type { OmpTeamActions } from "@omp-desktop/client";
import type { PluginClientContext } from "@omp-desktop/plugin";
import type { AgentPermissionResponse } from "@omp-desktop/protocol/agent-types";
import type { PetConnectedHost } from "./client-host.js";
import { petCompleteCommandRpc, petPollCommandRpc } from "./rpc.js";
import type { PetTeamCommand } from "./types.js";

type CommandOutcome = { ok: boolean; message?: string; error?: string };

export async function executePetTeamCommand(host: PetConnectedHost, command: PetTeamCommand): Promise<CommandOutcome> {
  if (host.id !== command.serverId) return { ok: false, error: "指令与当前主机不匹配。" };
  try {
    const { omp } = host.connection;
    const { teams }: { teams?: OmpTeamActions } = omp;
    const unsupported = { ok: false, error: "当前主机不支持此团队操作。" };
    switch (command.kind) {
      case "team.pause":
        if (!teams?.pause) return unsupported;
        await teams.pause(command.leadId);
        break;
      case "team.resume":
        if (!teams?.resume) return unsupported;
        await teams.resume(command.leadId);
        break;
      case "team.stop":
        if (teams?.stop) await teams.stop(command.leadId);
        else await omp.agents.ref(command.leadId).stop();
        break;
      case "team.cancelWorker":
        if (teams?.cancelWorker) await teams.cancelWorker(command.leadId, command.workerId);
        else await omp.agents.ref(command.workerId).stop();
        break;
      case "team.sendMessage":
        if (!teams?.sendMessage) {
          if (command.to !== "lead" && command.to !== "all") return unsupported;
          await omp.agents.ref(command.leadId).send(command.text);
          return { ok: true, message: "消息已发给领队。" };
        }
        await teams.sendMessage(command.leadId, { to: command.to, text: command.text, urgent: command.urgent });
        break;
      case "team.setNote":
        if (!teams?.setNote) return unsupported;
        await teams.setNote(command.leadId, { key: command.key, value: command.value });
        break;
      case "team.deleteNote":
        if (!teams?.deleteNote) return unsupported;
        await teams.deleteNote(command.leadId, command.key);
        break;
      case "agent.respondPermission": {
        const response: AgentPermissionResponse = {
          behavior: command.allow ? "allow" : "deny",
          ...(command.optionId !== undefined ? { selectedActionId: command.optionId } : {}),
        };
        await omp.agents.ref(command.agentId).respondToPermission(command.requestId, response);
        break;
      }
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function startPetCommandPoller({ ctx, senderId, getHosts, onError }: {
  ctx: PluginClientContext;
  senderId: number;
  getHosts(): readonly PetConnectedHost[];
  onError(error: unknown): void;
}): () => void {
  let stopped = ctx.signal.aborted;
  let timer: number | NodeJS.Timeout | undefined;
  let completion: (CommandOutcome & { id: string; senderId: number }) | undefined;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    ctx.signal.removeEventListener("abort", stop);
  };
  const poll = async () => {
    if (stopped) return;
    let delay = 0;
    try {
      // Retry a lost acknowledgement without ever replaying the host action.
      if (!completion) {
        const serverIds = getHosts().map((host) => host.id);
        if (!serverIds.length) { delay = 1500; return; }
        const { command } = await ctx.rpc(petPollCommandRpc, { senderId, serverIds });
        if (!command || ctx.signal.aborted) return;
        let outcome: CommandOutcome;
        if (stopped) {
          outcome = { ok: false, error: "客户端轮询已重启，请重试。" };
        } else {
          const host = getHosts().find((item) => item.id === command.serverId);
          const capability = command.kind === "agent.respondPermission" ? "agents.permissions" : "agents.prompt";
          if (!host) outcome = { ok: false, error: "主机已断开连接。" };
          else if (!ctx.installation.grantedCapabilities.includes(capability)) outcome = { ok: false, error: `缺少权限：${capability}` };
          else outcome = await executePetTeamCommand(host, command);
        }
        completion = { senderId, id: command.id, ...outcome };
      }
      if (ctx.signal.aborted) return;
      await ctx.rpc(petCompleteCommandRpc, completion);
      completion = undefined;
    } catch (error) {
      delay = 1500;
      if (!stopped) onError(error);
    } finally {
      if (!stopped) timer = setTimeout(poll, delay);
    }
  };
  if (!stopped) {
    ctx.signal.addEventListener("abort", stop, { once: true });
    void poll();
  }
  return stop;
}
