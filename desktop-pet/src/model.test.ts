import { describe, expect, it } from "vitest";
import type { PetActivityAgent } from "./client-host.js";
import { deriveDesktopPetTasks } from "./model.js";

function tasks(now: number, ...agents: Partial<PetActivityAgent>[]) {
  const entries = agents.map((agent, index) => ({
    id: String(index), labels: {}, status: "idle", lastActivityAt: new Date(1), ...agent,
  }));
  return deriveDesktopPetTasks(entries, new Set(["local"]), "Untitled", "local", undefined, now);
}

describe("solo activity retention", () => {
  it.each(["error", "finished"] as const)("retires an unread %s 30 minutes after the later timestamp", attentionReason => {
    const unread = { requiresAttention: true, attentionReason };
    const older = { ...unread, attentionTimestamp: new Date(20) };
    const newer = { ...older, lastActivityAt: new Date(30) };
    expect(tasks(1_800_020, older, newer).map(t => t.agentId)).toEqual(["1", "0"]);
    expect(tasks(1_800_021, older, newer).map(t => t.agentId)).toEqual(["1"]);
    expect(tasks(1_800_031, older, newer)).toEqual([]);
  });

  it("keeps running and input tasks despite old timestamps and contradictory stale fields", () => {
    expect(tasks(9_000_000,
      { status: "running", requiresAttention: true, attentionReason: "finished" },
      { pendingPermissionCount: 1 },
      { pendingPermissionCount: 0, pendingPermissions: [{ id: "check" }] },
      { requiresAttention: true, attentionReason: "permission" },
    ).map(({ agentId, status }) => [agentId, status])).toEqual([
      ["1", "needs_input"], ["2", "needs_input"], ["3", "needs_input"], ["0", "running"],
    ]);
  });
});
