import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PET_ACTIVITY, DEFAULT_PET_THEME } from "./activity.js";
import { DEFAULT_PET_CONFIG } from "./config.js";
import { PetStageWindow } from "./stage-window.js";
import { PET_SPRITE_SIZE } from "./geometry.js";
import { anchorResizedBounds, anchorStageBoundsByLead, computeLeadFootOffset, computeStageWindowSize, matchingWorkArea, stageTransform } from "./stage-geometry.js";

const stage = {
  mode: "stage", size: "medium", memberCount: 1, hasApprovals: false,
} as const;

describe.each(["small", "medium", "large"] as const)("%s pet stage", (size) => {
  it("centers the single sprite with space above and beside it even with a full team", () => {
    const single = computeStageWindowSize({ ...stage, size, mode: "single", memberCount: 12, hasApprovals: true });
    const sprite = PET_SPRITE_SIZE[size];
    expect(single.width).toBe(Math.max(220, sprite + 88));
    expect(single.height).toBe(sprite + 68);
    expect(single.actorTop).toBe(60);
    expect(single.actorBottom - single.actorTop).toBe(sprite);
    expect(single.height - single.actorBottom).toBe(8);
  });

  it("fits one page of up to twelve members with room for approvals", () => {
    const page = (memberCount: number) => computeStageWindowSize({ ...stage, size, memberCount, hasApprovals: true });
    for (let count = 1; count <= 12; count++) {
      const { columns, rows, slotHeight, slotWidth, width, height } = page(count);
      expect(rows * columns).toBeGreaterThanOrEqual(count);
      expect((rows - 1) * columns).toBeLessThan(count);
      expect(columns).toBeLessThanOrEqual(4);
      expect(width).toBeGreaterThanOrEqual(Math.max(520, columns * slotWidth));
      expect(width).toBeLessThanOrEqual(1160);
      expect(slotWidth).toBe(PET_SPRITE_SIZE[size] + 48);
      expect(slotHeight).toBeGreaterThanOrEqual(36 + 17 + 22 + 44);
      expect(height).toBe(rows * slotHeight + 76);
      expect(height).toBeLessThanOrEqual(820);
    }
    expect(page(12)).toMatchObject({ columns: 4, rows: 3 });
    const paged = page(13);
    expect(paged.slotHeight).toBeGreaterThanOrEqual(36 + 17 + 22 + 44);
    expect(paged.actorTop).toBe(page(12).actorTop + 32);
    expect(paged.height).toBe(paged.actorBottom);
    expect(paged.height).toBeLessThanOrEqual(820);
    expect(page(0)).toEqual(page(1));
  });

  it.each(["capsule", "comic", "subtitle"] as const)("reserves space for %s above crowns and below nameplates", bubbleStyle => {
    for (const memberCount of [3, 8, 13]) {
      const m = computeStageWindowSize({ ...stage, size, bubbleStyle, memberCount, hasApprovals: true });
      const subtitle = bubbleStyle === "subtitle";
      expect(m.headroom).toBeGreaterThanOrEqual(subtitle ? 34 : 60);
      expect(m.height - m.actorBottom).toBe(subtitle ? 32 : 0);
      expect(m.height).toBeLessThanOrEqual(820);
      const roomForLead = m.slotHeight - 36 - 17 - m.headroom;
      expect(roomForLead).toBeGreaterThanOrEqual(m.rows === 3 ? 112 : PET_SPRITE_SIZE[size]);
    }
  });

  it("reserves only the compact bar below the actors without displacing the lead", () => {
    const single = { ...stage, mode: "single", size } as const;
    const idle = computeStageWindowSize(single);
    const visible = computeStageWindowSize({ ...single, hasSessionSwitcher: true });
    expect(visible.actorBottom).toBe(idle.actorBottom);
    expect(visible.height - idle.height).toBe(30);
    expect(computeLeadFootOffset(visible)).toEqual(computeLeadFootOffset(idle));
    for (const bubbleStyle of ["subtitle", "capsule", "comic"] as const) {
      const args = { ...stage, memberCount: 13, size, bubbleStyle, hasApprovals: true };
      const before = computeStageWindowSize(args);
      const after = computeStageWindowSize({ ...args, hasSessionSwitcher: true });
      expect(after.height - before.height).toBe(36);
      expect(after.slotHeight).toBe(before.slotHeight);
      expect(computeLeadFootOffset(after)).toEqual(computeLeadFootOffset(before));
    }
  });

  it("widens a narrow stage only for visible approvals", () => {
    const base = computeStageWindowSize({ ...stage, size });
    expect(base.width).toBe(320);
    expect(computeStageWindowSize({ ...stage, size, hasApprovals: true }))
      .toMatchObject({ width: 520, height: base.height + 76, actorTop: 76 });
  });
});

describe("matchingWorkArea", () => {
  const left = { x: -1600, y: 0, width: 1600, height: 900 };
  const right = { x: 0, y: 0, width: 400, height: 600 };

  it("prefers the largest overlap even when a smaller display's center is closer", () => {
    expect(matchingWorkArea({ x: -150, y: 300, width: 200, height: 100 }, [right, left], right)).toEqual(left);
  });

  it("compares centers off screen, falling back to primary only for an empty list", () => {
    const offscreen = { x: -100, y: -100, width: 40, height: 40 };
    expect(matchingWorkArea(offscreen, [left, right], left)).toEqual(right);
    expect(matchingWorkArea(offscreen, [], left)).toEqual(left);
  });
});

describe("lead foot anchoring", () => {
  const left = { x: -1600, y: -150, width: 1600, height: 1100 };
  const right = { x: 0, y: 0, width: 1920, height: 1080 };
  const single = computeStageWindowSize({ ...stage, mode: "single" });
  const anchor = { x: -870, y: 345 };
  const current = { x: -990, y: 133, width: 240, height: 220 };

  it("holds an interior foot fixed through even, odd, paged and approval layouts", () => {
    expect(computeLeadFootOffset(single)).toEqual({ x: 120, y: 212 });
    for (const [count, x, y] of [[2, 160, 290], [3, 312, 290], [13, 312, 292]]) {
      const metrics = computeStageWindowSize({ ...stage, memberCount: count, hasApprovals: true });
      expect(computeLeadFootOffset(metrics)).toEqual({ x, y });
      const bounds = anchorStageBoundsByLead(anchor, current, metrics, [right, left]);
      expect(bounds).toMatchObject({ x: anchor.x - x, y: anchor.y - y });
      expect(anchorStageBoundsByLead(anchor, bounds, single, [right, left])).toEqual(current);
    }
  });

  it("aligns the lower-right scale origin when only the height is constrained", () => {
    const metrics = computeStageWindowSize({ ...stage, memberCount: 3 });
    const actual = { width: metrics.width, height: metrics.height / 2 };
    expect(computeLeadFootOffset(metrics, actual)).toEqual({ x: 468, y: 107 });
    const area = { ...left, height: actual.height };
    expect(anchorStageBoundsByLead(anchor, current, metrics, [area]))
      .toEqual({ ...actual, x: anchor.x - 468, y: area.y });
  });

  it("fits the full subtitle and session rows before a shorter display's work height arrives", () => {
    const layout = { ...stage, memberCount: 9, bubbleStyle: "subtitle", hasSessionSwitcher: true } as const;
    const metrics = computeStageWindowSize(layout);
    const { scale, top } = stageTransform(metrics, metrics.width, 680, 1040);
    expect(scale).toBe(680 / metrics.height);
    expect(top + metrics.height * scale).toBeLessThanOrEqual(680);
  });

  it("keeps the same clamped foot at the bottom edge and on width/height constrained monitors", () => {
    for (const [width, height] of [[1440, 900], [390, 844], [920, 650], [210, 248]]) {
      const area = { x: 0, y: 0, width, height };
      const footAtBottom = (hasSessionSwitcher: boolean) => {
        const m = computeStageWindowSize({ ...stage, mode: "single", hasSessionSwitcher });
        const bounds = anchorStageBoundsByLead({ x: width, y: height }, area, m, [area]);
        const foot = computeLeadFootOffset(m, bounds, height);
        return [bounds.x + foot.x, bounds.y + foot.y];
      };
      expect(footAtBottom(true)).toEqual(footAtBottom(false));
    }
  });

  it("cannot switch displays to satisfy a clamped anchor", () => {
    const metrics = computeStageWindowSize({ ...stage, memberCount: 3 });
    const atEdge = { ...current, x: -240 };
    expect(anchorStageBoundsByLead({ x: 80, y: 345 }, atEdge, metrics, [right, left]))
      .toMatchObject({ x: -metrics.width, y: 131 });
    expect(() => anchorStageBoundsByLead(anchor, current, metrics, [])).toThrow(/work area/);
  });
});

describe("anchorResizedBounds", () => {
  const primary = { x: 0, y: 0, width: 1920, height: 1040 };
  const left = { x: -1280, y: -100, width: 1280, height: 900 };
  const current = { x: -360, y: 520, width: 260, height: 220 };
  const large = { width: 900, height: 740 };

  it("expands and collapses around the bottom right on a negative-coordinate monitor", () => {
    const expanded = anchorResizedBounds(current, large, [primary, left]);
    expect(expanded).toEqual({ x: -1000, y: 0, ...large });
    expect(anchorResizedBounds(expanded, current, [primary, left])).toEqual(current);
  });

  it("clamps after display removal and shrinks to the remaining work area", () => {
    expect(anchorResizedBounds(current, large, [primary])).toEqual({ x: 0, y: 0, ...large });
    expect(anchorResizedBounds(current, { width: 1600, height: 1000 }, [primary, left])).toEqual(left);
    expect(() => anchorResizedBounds(current, large, [])).toThrow(/work area/);
  });
});

const ipc = new EventEmitter();
const display = { workArea: { x: -1200, y: 0, width: 1200, height: 900 } };
const windows: TestWindow[] = [];
class TestWindow extends EventEmitter {
  bounds = display.workArea;
  webContents = Object.assign(new EventEmitter(), {
    mainFrame: { url: "" }, isDestroyed: () => false, setWindowOpenHandler() {}, send: vi.fn(),
  });
  event = { sender: this.webContents, senderFrame: this.webContents.mainFrame };
  constructor() { super(); windows.push(this); }
  async loadURL(url: string) { this.webContents.mainFrame.url = url; }
  setVisibleOnAllWorkspaces() {}
  setIgnoreMouseEvents() {}
  setAlwaysOnTop = vi.fn();
  getBounds() { return this.bounds; }
  setBounds(bounds: typeof this.bounds) { this.bounds = bounds; }
  isDestroyed() { return false; }
  destroy() { this.emit("closed"); }
}

vi.mock("electron", () => ({
  app: undefined,
  get BrowserWindow() { return TestWindow; },
  get ipcMain() { return Object.assign(ipc, { handle() {}, removeHandler() {} }); },
  get screen() {
    return Object.assign(new EventEmitter(), {
      getAllDisplays: () => [display], getPrimaryDisplay: () => display,
      getCursorScreenPoint: () => ({ x: -5, y: 1 }),
    });
  },
}));

it("restores topmost after focus loss and rejects drag IPC while locked", () => {
  const onPosition = vi.fn(async () => {});
  const pet = new PetStageWindow({
    ipcPrefix: "pet", url: "app://stage", menuUrl: "app://menu", onPosition,
    openAgent: vi.fn(), openApp: vi.fn(), teamCommand: vi.fn(), setStageCollapsed: vi.fn(),
    menu: vi.fn(), sessionMenu: vi.fn(), reportError: vi.fn(),
  });
  const win = windows.at(-1)!;
  const state = {
    ...DEFAULT_PET_ACTIVITY, theme: DEFAULT_PET_THEME, team: null, overview: null, collapsed: true,
    styles: {}, petId: "iris", bubblePreviewSeq: 0, metrics: computeStageWindowSize(stage),
  };
  try {
    pet.update({ ...state, settings: { ...DEFAULT_PET_CONFIG, positionLocked: true, alwaysOnTop: true } }, []);
    win.setAlwaysOnTop.mockClear();
    win.emit("blur");
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(true, "screen-saver");
    ipc.emit("pet", win.event, "beginDrag");
    ipc.emit("pet", win.event, "endDrag");
    expect(onPosition).not.toHaveBeenCalled();
    pet.update({ ...state, settings: { ...DEFAULT_PET_CONFIG, positionLocked: false, alwaysOnTop: false } }, []);
    win.emit("blur");
    expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(false);
    ipc.emit("pet", win.event, "beginDrag");
    ipc.emit("pet", win.event, "endDrag");
    expect(onPosition).toHaveBeenCalledTimes(1);
  } finally { pet.dispose(); }
});
