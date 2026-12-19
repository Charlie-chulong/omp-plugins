import { EventEmitter } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { DEFAULT_PET_ACTIVITY, DEFAULT_PET_THEME } from "./activity.js";
import { DEFAULT_PET_CONFIG } from "./config.js";
import type { PetMenuItem } from "./menu-window.js";
import { computeLeadFootOffset, computeStageWindowSize, stageTransform } from "./stage-geometry.js";
import type { PetPosition } from "./types.js";
import setupNative from "./native.js";
import { PetStageWindow } from "./stage-window.js";

const ipc = Object.assign(new EventEmitter(), { handle: vi.fn(), removeHandler() {} });
const display = { workArea: { x: -800, y: 10, width: 800, height: 650 } };
let cursor = { x: 0, y: 0 };
const screen = Object.assign(new EventEmitter(), {
  getPrimaryDisplay: () => display, getAllDisplays: vi.fn(() => [display]), getCursorScreenPoint: () => cursor,
});
let win: Stage;
let popup: Stage;
class Stage extends EventEmitter {
  bounds = display.workArea;
  webContents = Object.assign(new EventEmitter(), {
    mainFrame: { url: "app://stage" }, isDestroyed: () => false, setWindowOpenHandler() {}, send: vi.fn(),
  });
  event = { sender: this.webContents, senderFrame: this.webContents.mainFrame };
  async loadURL(url: string) {
    this.webContents.mainFrame.url = url;
    if (new URL(url).hostname === "menu") popup = this;
    else win = this;
  }
  isDestroyed() { return false; }
  visible = false;
  isVisible() { return this.visible; }
  showInactive() { this.visible = true; }
  show() { this.visible = true; }
  hide() { this.visible = false; }
  setAlwaysOnTop = vi.fn();
  setIgnoreMouseEvents = vi.fn();
  getBounds() { return this.bounds; }
  setBounds = vi.fn((bounds: typeof this.bounds) => { this.bounds = bounds; });
  setPosition = vi.fn((x: number, y: number) => { this.bounds = { ...this.bounds, x, y }; });
  destroy() { this.emit("closed"); }
}
vi.mock("electron", () => ({
  app: { getPath: () => "/isolated-pet-test" },
  get BrowserWindow() { return Stage; }, get ipcMain() { return ipc; }, get screen() { return screen; },
}));
vi.mock("./service.js", () => ({
  registerPetLibrary: () => ({ list: async () => [], getSelected: async () => ({ id: "iris" }), cachedDescriptors: () => [] }),
}));
const start = { screenX: -490, screenY: 130, clientX: 10, clientY: 30, pointerType: "mouse" };
let pet: PetStageWindow;
afterEach(() => pet?.dispose());
function setup() {
  cursor = { x: 0, y: 0 };
  const onPosition = vi.fn(async () => {});
  const reportError = vi.fn();
  pet = new PetStageWindow({
    ipcPrefix: "pet", url: "app://stage", menuUrl: "app://menu", onPosition,
    openAgent: vi.fn(), openApp: vi.fn(), teamCommand: vi.fn(), setStageCollapsed: vi.fn(),
    menu: () => [[{ id: "reset", label: "Reset", run: vi.fn() }]], sessionMenu: () => [], reportError,
  });
  const update = (positionLocked: boolean, clickThroughEmpty = false, position: PetPosition | null = { x: -500, y: 100 },
    layout: Partial<Parameters<typeof computeStageWindowSize>[0]> = {}) => {
    const { mode = "single", size = "medium", memberCount = 1, hasApprovals = false, bubbleStyle = "capsule" } = layout;
    const metrics = computeStageWindowSize({ mode, size, memberCount, hasApprovals, bubbleStyle, ...layout });
    pet.update({
      ...DEFAULT_PET_ACTIVITY, theme: DEFAULT_PET_THEME, team: null, collapsed: mode === "single",
      overview: null, bubblePreviewSeq: 0,
      styles: {}, petId: "iris", settings: { ...DEFAULT_PET_CONFIG, size, bubbleStyle, position, positionLocked, clickThroughEmpty },
      metrics,
    }, []);
    return metrics;
  };
  update(false);
  win.setBounds.mockClear();
  win.setIgnoreMouseEvents.mockClear();
  return { update, onPosition, reportError, send: (action: string, ...args: unknown[]) => ipc.emit("pet", win.event, action, ...args) };
}

it("holds the lead foot through expansion, roster, approval, size and style changes", () => {
  const { update } = setup();
  const position = { x: -520, y: 100 };
  update(false, false, position);
  const startBounds = win.bounds;
  for (const layout of [
    { memberCount: 2 }, { memberCount: 3 }, { memberCount: 3, hasApprovals: true },
    { memberCount: 3, size: "small", bubbleStyle: "subtitle" }, { memberCount: 3, size: "small", bubbleStyle: "comic" },
    { memberCount: 2, size: "large" },
  ] as const) {
    const metrics = update(false, false, position, { mode: "stage", ...layout });
    const offset = computeLeadFootOffset(metrics, win.bounds);
    expect([win.bounds.x + offset.x, win.bounds.y + offset.y]).toEqual([-400, 312]);
  }
  update(false, false, position);
  expect(win.bounds).toEqual(startBounds);
});

it("leaves enough space after dragging an idle single pet to the bottom edge", () => {
  const { send, update } = setup();
  send("beginDrag", start);
  send("dragMove", { ...start, screenY: 1000 });
  send("endDrag");
  const { x, y, height } = win.bounds;
  update(false, false, { x, y }, { hasSessionSwitcher: true });
  expect(win.bounds).toMatchObject({ x, y, height: height + 30 });
  expect(win.bounds.y + win.bounds.height).toBeLessThanOrEqual(display.workArea.y + display.workArea.height);
});

it("restores the unclamped single position after expansion and reset on the primary monitor", () => {
  const { update } = setup();
  const edge = { x: -240, y: 410 };
  const stage = { mode: "stage", memberCount: 13 } as const;
  update(false, false, edge, stage);
  expect(win.bounds).toEqual(display.workArea);
  update(false, false, edge);
  expect(win.bounds).toMatchObject(edge);
  update(false, false, null, stage);
  update(false, false, null);
  expect(win.bounds).toEqual({ x: -264, y: 410, width: 240, height: 220 });
});

it("defers a resize and renderer update while dragging, then persists the single equivalent without an echo jump", () => {
  const { update, send, onPosition } = setup();
  ipc.handle.mock.calls.at(-1)![1](win.event, "ready");
  update(false, false, undefined, { mode: "stage", memberCount: 3 });
  const before = win.bounds;
  send("beginDrag", start);
  send("dragMove", { ...start, screenX: -460, screenY: 160 });
  const next = { mode: "stage", memberCount: 2, size: "small" } as const;
  update(false, false, undefined, next);
  screen.emit("display-metrics-changed");
  update(false, false, undefined, next);
  expect(win.bounds).toEqual({ ...before, x: before.x + 30, y: before.y + 30 });
  expect(win.webContents.send.mock.lastCall![1].metrics.columns).toBe(3);
  send("endDrag");
  expect(win.webContents.send.mock.lastCall![1].metrics.columns).toBe(2);
  expect(win.bounds).toMatchObject({ x: -442, y: 168 });
  const saved = { x: -460, y: 170 };
  expect(onPosition).toHaveBeenCalledWith(saved);
  win.setBounds.mockClear();
  update(false, false, saved, next);
  expect(win.setBounds).not.toHaveBeenCalled();
  update(false, false, saved, { size: "small" });
  expect(win.bounds).toMatchObject(saved);
});

it("persists the actual scaled stage foot instead of the preferred unclamped anchor", () => {
  const { update, send, onPosition } = setup();
  const stage = { mode: "stage", memberCount: 13 } as const;
  const metrics = update(false, false, undefined, stage);
  const foot = computeLeadFootOffset(metrics, win.bounds);
  send("beginDrag", start);
  send("endDrag");
  const saved = { x: Math.round(win.bounds.x + foot.x - 120), y: Math.round(win.bounds.y + foot.y - 212) };
  expect(onPosition).toHaveBeenCalledWith(saved);
  update(false, false, saved);
  expect(win.bounds).toMatchObject({ x: saved.x, y: display.workArea.y });
});

const nine = { mode: "stage", memberCount: 9, hasApprovals: true, hasSessionSwitcher: true } as const;
const wide = { x: 0, y: 0, width: 1920, height: 1040 };

function dragFixture(position: PetPosition, ...areas: (typeof display.workArea)[]) {
  screen.getAllDisplays.mockReturnValue(areas.map(workArea => ({ workArea })));
  onTestFinished(() => { screen.getAllDisplays.mockReturnValue([display]); });
  const { update, send, onPosition } = setup();
  ipc.handle.mock.calls.at(-1)![1](win.event, "ready");
  const metrics = update(false, false, position, nine);
  const moveTo = (x: number, y: number) => {
    const { x: fromX, y: fromY } = win.bounds;
    send("beginDrag", start);
    send("dragMove", { ...start, screenX: start.screenX + x - fromX, screenY: start.screenY + y - fromY });
  };
  const workHeight = () => win.webContents.send.mock.lastCall![1].workHeight;
  return { update, send, onPosition, moveTo, metrics, workHeight };
}

it("fits a lower monitor during drag and restores full height on return without moving the lead after a position echo", () => {
  const short = { x: 1920, y: 0, width: 1280, height: 680 };
  const { update, send, onPosition, moveTo, metrics, workHeight } = dragFixture({ x: 632, y: 110 }, wide, short);
  moveTo(2040, 50);
  expect(win.bounds).toEqual({ x: 2040, y: 0, width: 824, height: 680 });
  expect(workHeight()).toBe(680);
  const transform = stageTransform(metrics, win.bounds.width, win.bounds.height, workHeight());
  expect(transform.scale).toBe(680 / 856);
  expect(transform.top + metrics.height * transform.scale).toBeLessThanOrEqual(680);
  const foot = computeLeadFootOffset(metrics, win.bounds, workHeight());
  send("endDrag");
  const saved = { x: 2337, y: 3 };
  expect(onPosition).toHaveBeenLastCalledWith(saved);
  const bar = update(false, false, saved, nine);
  expect(win.bounds).toEqual({ x: 2040, y: 0, width: 824, height: 680 });
  expect(computeLeadFootOffset(bar, win.bounds, workHeight())).toEqual(foot);

  moveTo(520, 80);
  expect(workHeight()).toBe(1040);
  expect(win.bounds).toEqual({ x: 520, y: 80, width: 824, height: 856 });
  expect(stageTransform(bar, win.bounds.width, win.bounds.height, workHeight()).scale).toBe(1);
  send("endDrag");
  const back = { x: 712, y: 139 };
  expect(onPosition).toHaveBeenLastCalledWith(back);
  update(false, false, back, nine);
  expect(win.bounds).toMatchObject({ x: 520, y: 80 });
  update(false, false, back, { mode: "single", hasSessionSwitcher: true });
  expect(win.bounds).toMatchObject(back);
});

it("restores the stage width from a narrow screen without shifting its top-left grab point", () => {
  const narrow = { x: -390, y: 0, width: 390, height: 844 };
  const { send, onPosition, moveTo, metrics, workHeight } = dragFixture({ x: -290, y: 130 }, narrow, wide);
  expect(win.bounds).toEqual(narrow);
  expect(stageTransform(metrics, win.bounds.width, win.bounds.height, workHeight()).scale).toBe(390 / 824);
  moveTo(330, 92);
  expect(win.bounds).toEqual({ x: 330, y: 92, width: 824, height: 856 });
  expect(workHeight()).toBe(1040);
  expect(stageTransform(metrics, win.bounds.width, win.bounds.height, workHeight()).scale).toBe(1);
  send("endDrag");
  expect(onPosition).toHaveBeenCalledWith({ x: 522, y: 151 });
});

it("uses a work-area shrink after the final pointer move for both the saved position and the retained lead anchor", () => {
  const area = { ...wide };
  const { update, send, onPosition, moveTo, workHeight } = dragFixture({ x: 632, y: 110 }, area);
  moveTo(400, 0);
  area.height = 680;
  screen.emit("display-metrics-changed");
  send("endDrag");
  expect(workHeight()).toBe(680);
  expect(win.bounds).toEqual({ x: 400, y: 0, width: 824, height: 680 });
  // (824 − 512 × 680/856, 271 × 680/856) 是缩放后的脚底；单宠脚底为 (120, 212)。
  const saved = { x: 697, y: 3 };
  expect(onPosition).toHaveBeenCalledWith(saved);
  update(false, false, saved, nine);
  expect(win.bounds).toMatchObject({ x: 400, y: 0 });
  update(false, false, saved, { mode: "single", hasSessionSwitcher: true });
  expect(win.bounds).toMatchObject(saved);
});

it("publishes a late work-area change even if no resize event arrived", () => {
  const area = { ...wide };
  const { send, onPosition, moveTo, workHeight } = dragFixture({ x: 632, y: 110 }, area);
  moveTo(400, 0);
  area.height = 852;
  send("endDrag");
  expect(workHeight()).toBe(852);
  expect(onPosition).toHaveBeenCalledWith({ x: 594, y: 58 });
});

async function nativeFixture() {
  cursor = { x: -470, y: 190 };
  const disposers: Array<() => void> = [];
  onTestFinished(() => { for (const dispose of disposers) dispose(); });
  let publish!: (payload: unknown) => void;
  let changed!: () => void;
  const values = { size: "small", showTeamControls: false, sessionViewStyle: "pill" };
  const ctx = {
    signal: new AbortController().signal,
    storage: {
      get: async () => ({ values }),
      patch: async (patch: object) => { Object.assign(values, patch); changed(); },
    },
    desktop: {
      registerDocument: (id: string) => id === "pet-stage" ? "app://stage" : "app://menu",
      beforeStop: vi.fn(), addTrayItem: vi.fn(),
    },
    native: { invoke: vi.fn(async (_method: string, _payload: unknown) => {}), subscribe: (event: string, listener: () => void) => {
      if (event === "storage:changed") changed = listener;
      return () => {};
    } },
    own: (dispose: () => void) => disposers.push(dispose),
    handle({ name }: { name: string }, callback: typeof publish) {
      if (name === "pet.activity") publish = callback;
    },
  };
  const team = {
    serverId: "local", leadId: "a", title: "A", objective: "", cycleNumber: 1, phase: "running", revision: 1,
    hasFullTeamApi: true, canControl: true, canApprove: false, completedCount: 0, totalCount: 1, awaitingHumanCount: 0,
    reviewGate: null, approvals: [], messages: [], notes: [], updatedAt: 0,
    members: ["lead", "worker", "worker"].map((role, slotIndex) => ({
      id: slotIndex ? String(slotIndex) : "a", name: role, role, slotIndex, phase: "running", petStatus: "running",
      persona: "iris", pendingApprovalCount: 0, updatedAt: 0, stoppable: false,
    })),
  };
  await setupNative(ctx as unknown as Parameters<typeof setupNative>[0]);
  const [channel, invoke] = ipc.handle.mock.calls.at(-1)!;
  invoke(win.event, "ready");
  const second = { ...team, leadId: "b", title: "B", members: [{ ...team.members[0], id: "b" }] };
  const activity = { ...DEFAULT_PET_ACTIVITY, connected: true, serverIds: ["local"], revisions: { local: null }, teams: [team, second] };
  publish({ senderId: 1, activity });
  const menu = `${channel}:menu`;
  const latestState = () => win.webContents.send.mock.calls.findLast(([name]) => name === `${channel}:state`)![1];
  const open = (anchor?: { x: number; y: number; width: number; height: number }) => {
    ipc.emit(channel, win.event, anchor ? "showSessionMenu" : "showMenu", anchor);
    ipc.emit(menu, popup.event, "ready");
    const { groups, revision }: { groups: Omit<PetMenuItem, "run">[][]; revision: number } = popup.webContents.send.mock.lastCall![1];
    ipc.emit(menu, popup.event, "size", 200, 180, revision);
    expect(popup.visible).toBe(true);
    return { groups, items: groups.flat(), revision };
  };
  return { latestState, channel, menu, open, ctx, publish, activity, team, second };
}

it("keeps three independent radio rows between the team actions and switches, with disable last", async () => {
  const { open, menu, latestState } = await nativeFixture();
  const first = open();
  expect(popup.bounds).toMatchObject({ x: -468, y: 192 });
  expect(first.groups[0].map(item => item.id)).toEqual(["collapseStage", "team:0", "team:1"]);
  const rows = first.groups[1];
  expect(rows.every(item => item.radio && item.shortLabel)).toBe(true);
  expect(rows.map(item => item.segment)).toEqual(["编队", "编队", "编队", "尺寸", "尺寸", "尺寸", "气泡", "气泡", "气泡"]);
  expect(rows.filter(item => item.checked).map(item => item.id)).toEqual(["iris-squad", "small", "bubble:capsule"]);
  expect(first.groups[2].map(item => item.id)).toEqual(["alwaysOnTop", "positionLocked", "clickThroughEmpty"]);
  expect(first.groups[3]).toMatchObject([{ id: "reset" }, { id: "disable", danger: true }]);
  ipc.emit(menu, popup.event, "select", "agent-personas", first.revision);
  await vi.waitFor(() => expect(latestState().settings.rosterPreset).toBe("agent-personas"));
  const next = open();
  ipc.emit(menu, popup.event, "select", "large", next.revision);
  await vi.waitFor(() => expect(latestState().settings.size).toBe("large"));
  expect(open().groups[1].filter(item => item.checked).map(item => item.id))
    .toEqual(["agent-personas", "large", "bubble:capsule"]);
});

it("switches teams and collapses through the native context menu, then expands from the single pet", async () => {
  const { open, ctx, channel, menu, latestState } = await nativeFixture();
  const stageHeight = win.bounds.height;
  const first = open();
  const capsule = first.items.find(item => item.label === "气泡：毛玻璃胶囊")!;
  expect(capsule.checked).toBe(true);
  ipc.emit(menu, popup.event, "select", capsule.id, first.revision);
  expect(latestState().bubblePreviewSeq).toBe(1);
  const before = open();
  const subtitle = before.items.find(item => item.label === "气泡：极简字幕条")!;
  ipc.emit(menu, popup.event, "select", subtitle.id, before.revision);
  await vi.waitFor(() => expect(latestState()).toMatchObject({
    bubblePreviewSeq: 2, settings: { bubbleStyle: "subtitle" }, metrics: { barHeight: 68 },
  }));
  const selected = open();
  expect(selected.items.filter(item => item.id.startsWith("bubble:") && item.checked).map(item => item.id)).toEqual([subtitle.id]);
  await ctx.storage.patch({ bubbleStyle: "comic" });
  await vi.waitFor(() => expect(latestState()).toMatchObject({
    bubblePreviewSeq: 3, settings: { bubbleStyle: "comic" }, metrics: { height: stageHeight, barHeight: 36 },
  }));
  const restored = open();
  expect(restored.items.find(item => item.label === "气泡：漫画打字机")?.checked).toBe(true);
  expect(first.items[0]).toMatchObject({ id: "collapseStage", label: "收起团队舞台" });
  const other = restored.items.find(item => item.label === "B")!;
  ipc.emit(menu, popup.event, "select", other.id, restored.revision);
  expect(latestState().team.leadId).toBe("b");
  const switched = open();
  expect(switched.items.find(item => item.label === "B")?.checked).toBe(true);
  ipc.emit(menu, popup.event, "select", "collapseStage", switched.revision);
  expect(popup.visible).toBe(false);
  expect(latestState()).toMatchObject({ collapsed: true, metrics: { mode: "single" } });
  expect(open().items.some(item => item.id === "collapseStage")).toBe(false);
  ipc.emit(channel, win.event, "setStageCollapsed", false);
  expect(latestState()).toMatchObject({ team: { leadId: "b" }, collapsed: false, metrics: { mode: "stage" } });
  expect(popup.visible).toBe(false);
});

it("loads persisted pill settings as a compact bar before any settings change", async () => {
  const { channel, latestState } = await nativeFixture();
  expect(latestState()).toMatchObject({
    settings: { sessionViewStyle: "bar", size: "small" }, metrics: { mode: "stage", sessionHeight: 36 },
  });
  ipc.emit(channel, win.event, "setStageCollapsed", true);
  expect(latestState()).toMatchObject({ metrics: { mode: "single", sessionHeight: 30 }, bubblePreviewSeq: 0 });
});

it("orders sessions across hosts, merges lead tasks and routes live team/solo selections", async () => {
  const { open, ctx, channel, menu, latestState, publish, activity, team, second } = await nativeFixture();
  const tasks = [
    { serverId: "local", agentId: "a", status: "ready", title: "duplicate", updatedAt: 5 },
    { serverId: "remote", agentId: "a", status: "ready", title: "same id", updatedAt: 8 },
    { serverId: "local", agentId: "solo", status: "needs_input", title: "Solo", updatedAt: 9 },
  ];
  const send = () => publish({ senderId: 1, activity: { ...activity, serverIds: ["local", "remote"],
    revisions: { local: null, remote: null }, tasks, teams: [team, second] } });
  send();
  expect(latestState().overview).toMatchObject({ current: { agentId: "a", status: "running" }, others: 3, pending: 1 });
  const anchor = { x: 50, y: 130, width: 140, height: 24 };
  const first = open(anchor);
  expect(popup.bounds).toMatchObject({ x: win.bounds.x + 20, y: win.bounds.y + 130 - 180 });
  expect(first.items.map(item => [item.label, item.detail, item.checked])).toEqual([
    ["[会话] Solo", "待确认", false], ["[团队] A", "0/1 工作中", true],
    ["[团队] B", "0/1 工作中", false], ["[会话] same id", "已完成", false],
  ]);
  expect(new Set(first.items.map(item => item.dot)).size).toBe(3);
  tasks[2].status = "ready";
  send();
  const refreshed = popup.webContents.send.mock.lastCall![1];
  expect(refreshed.groups[0].map((item: { label: string }) => item.label)).toEqual(["[团队] A", "[团队] B", "[会话] Solo", "[会话] same id"]);
  ipc.emit(menu, popup.event, "select", first.items[0].id, first.revision);
  expect(ctx.native.invoke).not.toHaveBeenCalled();
  ipc.emit(menu, popup.event, "select", first.items[2].id, refreshed.revision);
  expect(latestState()).toMatchObject({ team: { leadId: "b" }, collapsed: false });
  const choose = (label: string) => {
    const { items, revision } = open(anchor);
    ipc.emit(menu, popup.event, "select", items.find(item => item.label === label)!.id, revision);
  };
  ipc.emit(channel, win.event, "setStageCollapsed", true);
  choose("[团队] B");
  expect(latestState()).toMatchObject({ team: { leadId: "b" }, collapsed: false });
  expect(ctx.native.invoke).not.toHaveBeenCalled();
  choose("[团队] B");
  expect(ctx.native.invoke).toHaveBeenCalledWith("navigation.openAgent", { serverId: "local", agentId: "b" });
  choose("[会话] same id");
  expect(ctx.native.invoke).toHaveBeenLastCalledWith("navigation.openAgent", { serverId: "remote", agentId: "a" });
  expect(latestState().team.leadId).toBe("b");
  publish({ senderId: 1, activity: { ...activity, teams: [], tasks: [tasks[2]] } });
  expect(latestState().overview.current).toMatchObject({ kind: "solo", agentId: "solo", status: "ready" });
  publish({ senderId: 1, activity: { ...activity, teams: [], tasks: [] } });
  expect(latestState()).toMatchObject({ overview: null, metrics: { barHeight: 0 } });
});

it.each(["hideMenu", "focus", "resize", "move", "drag"])("dismisses the context menu on %s", reason => {
  const { send, update } = setup();
  send("showMenu");
  ipc.emit("pet:menu", popup.event, "ready");
  ipc.emit("pet:menu", popup.event, "size", 200, 90, 1);
  expect(popup.visible).toBe(true);
  if (reason === "drag") {
    send("beginDrag", { ...start, screenX: NaN });
    expect(popup.visible).toBe(true);
    send("beginDrag", start);
  }
  if (reason === "hideMenu") send("hideMenu");
  if (reason === "focus") win.emit("focus");
  if (reason === "resize") screen.emit("display-metrics-changed");
  if (reason === "move") {
    update(false);
    expect(popup.visible).toBe(true);
    update(false, false, { x: -700, y: 50 });
  }
  expect(popup.visible).toBe(false);
});

const preload = new URL("../dist/cjs/stage-preload.js", import.meta.url);
it.runIf(existsSync(preload))("keeps the sandboxed preload independent of the CommonJS module global", () => {
  expect(readFileSync(preload, "utf8")).not.toMatch(/\bmodule\b/);
});

it("reports the stage preload path and stack only until disposal", () => {
  const { reportError } = setup();
  const path = "/pet/stage-preload.js";
  const error = new Error("Stage bridge unavailable");
  win.webContents.emit("preload-error", {}, path, error);
  expect(reportError).toHaveBeenCalledWith(expect.stringContaining(path));
  expect(reportError).toHaveBeenCalledWith(expect.stringContaining(error.stack!));
  pet.dispose();
  win.webContents.emit("preload-error", {}, path, error);
  expect(reportError).toHaveBeenCalledTimes(1);
});

it("shows and persists a drag through setBounds without optional window methods", () => {
  const { send, update, onPosition } = setup();
  Reflect.deleteProperty(win, "setAlwaysOnTop");
  Reflect.deleteProperty(win, "setPosition");
  Reflect.deleteProperty(win, "setIgnoreMouseEvents");
  update(false);
  ipc.handle.mock.calls.at(-1)![1](win.event, "ready");
  expect(win.visible).toBe(true);
  win.emit("blur");
  const before = win.bounds;
  send("beginDrag", start);
  send("dragMove", { ...start, screenX: -460 });
  expect(win.bounds).toEqual({ ...before, x: -470, y: 100 });
  send("endDrag");
  expect(onPosition).toHaveBeenCalledWith({ x: -470, y: 100 });
});

it("keeps the first state during display changes and resizes when the monitor returns", () => {
  screen.getAllDisplays.mockReturnValueOnce([]);
  setup();
  ipc.handle.mock.calls.at(-1)![1](win.event, "ready");
  expect(win.visible).toBe(true);
  expect(win.webContents.send).toHaveBeenLastCalledWith("pet:state", expect.objectContaining({ petId: "iris" }));
  screen.getAllDisplays.mockReturnValueOnce([{ workArea: { ...display.workArea, width: 240 } }]);
  screen.emit("display-metrics-changed");
  expect(win.bounds.x).toBe(-800);
  screen.emit("display-metrics-changed");
  expect(win.bounds.x).toBe(-500);
  expect(win.webContents.send.mock.lastCall![1].metrics.width).toBe(win.bounds.width);
});

it("keeps the stage topmost when the runtime only accepts a boolean", () => {
  const { update } = setup();
  win.setAlwaysOnTop.mockImplementation((_: boolean, level?: string) => {
    if (level) throw new Error("Unsupported level");
  });
  update(false);
  ipc.handle.mock.calls.at(-1)![1](win.event, "ready");
  expect(win.visible).toBe(true);
  expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(true);
});

it("accepts first contact without hover and immediately revokes click-through when disabled", () => {
  const { send, update } = setup();
  send("setInteractive", false);
  expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false, { forward: true });
  update(false, true);
  send("setInteractive", false);
  expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true, { forward: true });
  update(false, false);
  expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false, { forward: true });
  send("setInteractive", false);
  expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false, { forward: true });
});

it("tracks virtual screen coordinates with a stationary OS cursor and blocks click-through until release", () => {
  const { send, onPosition, update } = setup();
  update(false, true);
  send("beginDrag", start);
  send("setInteractive", false);
  expect(win.setIgnoreMouseEvents.mock.calls).toEqual([[false, { forward: true }]]);
  send("dragMove", { ...start, screenX: -470.3, screenY: 115.2, clientX: 91 });
  expect(win.setPosition).toHaveBeenCalledWith(-480, 85);
  send("endDrag");
  expect(onPosition).toHaveBeenCalledWith({ x: -480, y: 85 });
  expect(win.setBounds).not.toHaveBeenCalled();
  send("setInteractive", false);
  expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true, { forward: true });
});

it("anchors frozen-screen touch deltas to current bounds, ignoring unrelated hardware motion", () => {
  const { send, onPosition } = setup();
  send("beginDrag", { ...start, pointerType: "touch" });
  send("dragMove", { ...start, clientX: 20, clientY: 25 });
  expect(win.setPosition).toHaveBeenLastCalledWith(-490, 95);
  cursor = { x: 90, y: -20 };
  send("dragMove", { ...start, clientX: 14, clientY: 33 });
  send("endDrag");
  expect(onPosition).toHaveBeenCalledWith({ x: -486, y: 98 });
});

it("latches hardware mouse deltas, clamps to work area and follows back to origin", () => {
  const { send, onPosition } = setup();
  send("beginDrag", start);
  cursor = { x: -800, y: -500 };
  send("dragMove", { ...start, screenX: 0 });
  expect(win.setPosition).toHaveBeenLastCalledWith(-800, 10);
  cursor = { x: 0, y: 0 };
  send("dragMove", { ...start, screenX: 100 });
  send("endDrag");
  expect(onPosition).toHaveBeenCalledWith({ x: -500, y: 100 });
});

it("rejects foreign and malformed input and stops an active drag immediately on lock", () => {
  const { send, update, onPosition } = setup();
  send("beginDrag", { ...start, pointerType: 1 });
  send("beginDrag", { ...start, screenX: Infinity });
  update(true);
  send("beginDrag", start);
  expect(win.setIgnoreMouseEvents).not.toHaveBeenCalled();
  update(false);
  send("beginDrag", start);
  ipc.emit("pet", { ...win.event, senderFrame: { url: "app://stage" } }, "dragMove", { ...start, screenX: 0 });
  send("dragMove", { ...start, screenX: 10, clientY: NaN });
  expect(win.setPosition).not.toHaveBeenCalled();
  send("dragMove", { ...start, screenX: -480 });
  update(true);
  send("dragMove", { ...start, screenX: 10 });
  send("endDrag");
  expect(win.setPosition.mock.calls).toEqual([[-490, 100]]);
  expect(onPosition).not.toHaveBeenCalled();
});
