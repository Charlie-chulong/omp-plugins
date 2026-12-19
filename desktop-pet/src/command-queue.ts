import { randomUUID } from "node:crypto";
import type { PetTeamCommand } from "./types.js";

type CommandWithoutId =
  | Omit<Extract<PetTeamCommand, { kind: "team.pause" }>, "id">
  | Omit<Extract<PetTeamCommand, { kind: "team.resume" }>, "id">
  | Omit<Extract<PetTeamCommand, { kind: "team.stop" }>, "id">
  | Omit<Extract<PetTeamCommand, { kind: "team.cancelWorker" }>, "id">
  | Omit<Extract<PetTeamCommand, { kind: "team.sendMessage" }>, "id">
  | Omit<Extract<PetTeamCommand, { kind: "team.setNote" }>, "id">
  | Omit<Extract<PetTeamCommand, { kind: "team.deleteNote" }>, "id">
  | Omit<Extract<PetTeamCommand, { kind: "agent.respondPermission" }>, "id">;

interface QueuedCommand {
  command: PetTeamCommand;
  resolve: (result: { ok: true; message?: string }) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  claimedBy: number | null;
}

interface PendingPoller {
  senderId: number;
  serverIds: ReadonlySet<string>;
  resolve: (command: PetTeamCommand | null) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class PetCommandQueue {
  private readonly pending = new Map<string, QueuedCommand>();
  private readonly pollers = new Set<PendingPoller>();
  private disposed = false;

  constructor(
    private readonly commandTimeoutMs = 20_000,
    private readonly pollTimeoutMs = 12_000,
  ) {}

  enqueue(input: CommandWithoutId): Promise<{ ok: true; message?: string }> {
    if (this.disposed) {
      return Promise.reject(new Error("Desktop pet command queue is closed."));
    }
    const id = randomUUID();
    const command = { ...input, id } as PetTeamCommand;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.delete(id)) return;
        reject(new Error("操作超时：请确认 OMP 主窗口已连接该主机。"));
      }, this.commandTimeoutMs);

      const entry: QueuedCommand = { command, resolve, reject, timer, claimedBy: null };
      this.pending.set(id, entry);
      this.dispatch(entry);
    });
  }

  poll(senderId: number, serverIds: readonly string[]): Promise<PetTeamCommand | null> {
    if (this.disposed) return Promise.resolve(null);
    this.removePoller(senderId);
    const ownedServers = new Set(serverIds);

    for (const entry of this.pending.values()) {
      if (entry.claimedBy === null && ownedServers.has(entry.command.serverId)) {
        entry.claimedBy = senderId;
        return Promise.resolve(entry.command);
      }
    }

    return new Promise((resolve) => {
      const poller: PendingPoller = {
        senderId,
        serverIds: ownedServers,
        resolve,
        timer: setTimeout(() => {
          this.pollers.delete(poller);
          resolve(null);
        }, this.pollTimeoutMs),
      };
      this.pollers.add(poller);
    });
  }

  complete(id: string, outcome: { ok: boolean; message?: string; error?: string }, senderId?: number): void {
    const entry = this.pending.get(id);
    if (!entry) return;
    if (senderId !== undefined && entry.claimedBy !== senderId) return;
    this.pending.delete(id);
    clearTimeout(entry.timer);
    if (outcome.ok) {
      entry.resolve({ ok: true, ...(outcome.message ? { message: outcome.message } : {}) });
    } else {
      entry.reject(new Error(outcome.error || "执行团队操作失败。"));
    }
  }

  private removePoller(senderId: number): void {
    for (const poller of this.pollers) {
      if (poller.senderId !== senderId) continue;
      this.pollers.delete(poller);
      clearTimeout(poller.timer);
      poller.resolve(null);
    }
  }

  removeSender(senderId: number): void {
    this.removePoller(senderId);
    for (const entry of this.pending.values()) {
      if (entry.claimedBy === senderId) {
        this.pending.delete(entry.command.id);
        clearTimeout(entry.timer);
        entry.reject(new Error("执行窗口已断开，为防止重复副作用已中止该操作。"));
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const poller of this.pollers) {
      clearTimeout(poller.timer);
      poller.resolve(null);
    }
    this.pollers.clear();
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error("Desktop pet command queue stopped."));
    }
    this.pending.clear();
  }

  private dispatch(entry: QueuedCommand): void {
    if (entry.claimedBy !== null) return;
    for (const poller of this.pollers) {
      if (!poller.serverIds.has(entry.command.serverId)) continue;
      this.pollers.delete(poller);
      clearTimeout(poller.timer);
      entry.claimedBy = poller.senderId;
      poller.resolve(entry.command);
      return;
    }
  }
}
