import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PetCommandQueue } from "./command-queue.js";

const pause = { kind: "team.pause", serverId: "a", leadId: "lead-1" } as const;
const resume = { ...pause, kind: "team.resume" } as const;

describe("PetCommandQueue", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("matches waiting pollers by server and settles only the corresponding command, even out of order", async () => {
    const queue = new PetCommandQueue();
    const b = queue.poll(1, ["b"]);
    const a = queue.poll(2, ["c", "a"]);
    const first = queue.enqueue(pause);
    const second = queue.enqueue({ ...resume, serverId: "b" });
    const [one, two] = await Promise.all([a, b]);
    expect(one).toMatchObject(pause);
    expect(two).toMatchObject({ ...resume, serverId: "b" });
    expect(one!.id).not.toBe(two!.id);
    queue.complete(two!.id, { ok: false, error: "resume failed" });
    queue.complete(two!.id, { ok: true });
    queue.complete(one!.id, { ok: true, message: "paused" });
    await expect(second).rejects.toThrow("resume failed");
    await expect(first).resolves.toEqual({ ok: true, message: "paused" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("claims queued commands FIFO per matching server without delivering an outstanding claim twice", async () => {
    const queue = new PetCommandQueue(100, 10);
    const other = queue.enqueue({ ...pause, serverId: "b" });
    const first = queue.enqueue(pause);
    const second = queue.enqueue(resume);
    const one = await queue.poll(1, ["a"]);
    const two = await queue.poll(2, ["a"]);
    expect(one).toMatchObject(pause);
    expect(two).toMatchObject(resume);
    const idle = queue.poll(3, ["a"]);
    vi.advanceTimersByTime(10);
    await expect(idle).resolves.toBeNull();
    const three = await queue.poll(3, ["a", "b"]);
    expect(three?.serverId).toBe("b");
    for (const command of [one, two, three]) queue.complete(command!.id, { ok: true });
    await expect(Promise.all([first, second, other])).resolves.toEqual([{ ok: true }, { ok: true }, { ok: true }]);
  });

  it("expires both unclaimed and claimed commands and ignores late completions", async () => {
    const queue = new PetCommandQueue(100, 10);
    const first = queue.enqueue(pause);
    const claimed = await queue.poll(1, ["a"]);
    const second = queue.enqueue(resume);
    vi.advanceTimersByTime(100);
    await expect(first).rejects.toThrow(/超时/);
    await expect(second).rejects.toThrow(/超时/);
    queue.complete(claimed!.id, { ok: true });
    const poll = queue.poll(2, ["a"]);
    vi.advanceTimersByTime(10);
    await expect(poll).resolves.toBeNull();
  });

  it("aborts disconnected claims without replay and leaves unclaimed work available", async () => {
    const queue = new PetCommandQueue();
    const first = queue.enqueue(pause);
    await queue.poll(1, ["a"]);
    const waiting = queue.poll(2, ["a"]);
    const removed = queue.poll(1, ["a"]);
    const unclaimed = queue.enqueue({ ...pause, serverId: "b" });
    queue.removeSender(1);
    await expect(first).rejects.toThrow(/断开/);
    await expect(removed).resolves.toBeNull();
    const next = queue.enqueue(resume);
    const peer = await waiting;
    expect(peer).toMatchObject(resume);
    const other = await queue.poll(3, ["b"]);
    expect(other?.serverId).toBe("b");
    queue.complete(peer!.id, { ok: true }, 2);
    queue.complete(other!.id, { ok: true }, 3);
    await Promise.all([next, unclaimed]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("immediately retires the old poll when the same sender restarts", async () => {
    const queue = new PetCommandQueue();
    const expired = queue.poll(1, ["a"]);
    const current = queue.poll(1, ["a"]);
    expect(vi.getTimerCount()).toBe(1);
    await expect(expired).resolves.toBeNull();
    const result = queue.enqueue(pause);
    const command = await current;
    expect(command).toMatchObject(pause);
    queue.complete(command!.id, { ok: true }, 1);
    await expect(result).resolves.toEqual({ ok: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ignores sender completion before a command is claimed", async () => {
    const queue = new PetCommandQueue(100, 10);
    const result = queue.enqueue(pause);
    const [id] = queue["pending"].keys();
    queue.complete(id!, { ok: true }, 1);
    const poll = queue.poll(1, ["a"]);
    vi.advanceTimersByTime(10);
    await expect(poll).resolves.toMatchObject({ id, ...pause });
    queue.complete(id!, { ok: true, message: "paused" }, 1);
    await expect(result).resolves.toEqual({ ok: true, message: "paused" });
  });

  it("ignores completion from another sender", async () => {
    const queue = new PetCommandQueue();
    const result = queue.enqueue(pause);
    const command = await queue.poll(1, ["a"]);
    queue.complete(command!.id, { ok: true }, 2);
    queue.complete(command!.id, { ok: false, error: "failed" }, 1);
    await expect(result).rejects.toThrow("failed");
  });

  it("disposes pending and claimed work, releases polls and stays closed", async () => {
    const queue = new PetCommandQueue();
    const first = queue.enqueue(pause);
    await queue.poll(1, ["a"]);
    const second = queue.enqueue(resume);
    const waiting = queue.poll(2, ["b"]);
    queue.dispose();
    queue.dispose();
    await expect(first).rejects.toThrow();
    await expect(second).rejects.toThrow();
    await expect(waiting).resolves.toBeNull();
    await expect(queue.poll(3, ["a"])).resolves.toBeNull();
    await expect(queue.enqueue(pause)).rejects.toThrow();
    expect(vi.getTimerCount()).toBe(0);
  });
});
