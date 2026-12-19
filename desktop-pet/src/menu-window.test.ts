import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PET_THEME } from "./activity.js";
import { PetMenuWindow } from "./menu-window.js";

const ipc = new EventEmitter();
const app = new EventEmitter();
const display = { workArea: { x: -1200, y: 0, width: 1200, height: 900 } };
const primary = { workArea: { x: 0, y: 0, width: 1600, height: 900 } };
const screen = {
  getAllDisplays: vi.fn(() => [primary, display]), getPrimaryDisplay: () => primary,
  getDisplayNearestPoint: vi.fn(() => display),
  getCursorScreenPoint: vi.fn(() => ({ x: 0, y: 0 })),
};
let win: Popup;
class Popup extends EventEmitter {
  visible = false;
  focusable = true;
  focused = false;
  bounds = display.workArea;
  webContents = Object.assign(new EventEmitter(), {
    mainFrame: { url: "" }, setWindowOpenHandler() {}, send: vi.fn(),
  });
  event = { sender: this.webContents, senderFrame: this.webContents.mainFrame };
  constructor() { super(); win = this; }
  async loadURL(url: string) { this.webContents.mainFrame.url = url; }
  setAlwaysOnTop = vi.fn();
  setBounds(bounds: typeof this.bounds) { this.bounds = bounds; }
  isDestroyed() { return false; }
  isVisible() { return this.visible; }
  show() { this.visible = true; }
  setFocusable(value: boolean) { this.focusable = value; }
  focus() { this.focused = this.visible && this.focusable; }
  hide() { this.visible = this.focused = false; }
  destroy() { this.emit("closed"); }
}

vi.mock("electron", () => ({
  get app() { return app; },
  get BrowserWindow() { return Popup; }, get ipcMain() { return ipc; }, get screen() { return screen; },
}));

it("reports the menu preload path and error only until disposal", () => {
  const reportError = vi.fn();
  const popup = new PetMenuWindow("app://menu", "pet", reportError);
  const path = "/menu/stage-preload.js";
  const error = "Menu bridge unavailable";
  try {
    popup.show([[{ id: "reset", label: "Reset", run: vi.fn() }]], { x: 0, y: 0, width: 1, height: 1 }, DEFAULT_PET_THEME, "");
    win.webContents.emit("preload-error", {}, path, error);
    expect(reportError).toHaveBeenCalledWith(expect.stringContaining(path));
    expect(reportError).toHaveBeenCalledWith(expect.stringContaining(error));
  } finally { popup.dispose(); }
  win.webContents.emit("preload-error", {}, path, error);
  expect(reportError).toHaveBeenCalledTimes(1);
});

it("shows on the primary display when the display list is empty and runtime topmost is absent", () => {
  const popup = new PetMenuWindow("app://menu", "pet", vi.fn());
  try {
    popup.show([[{ id: "reset", label: "Reset", run: vi.fn() }]], { x: -10, y: 400, width: 1, height: 1 }, DEFAULT_PET_THEME, "");
    Reflect.deleteProperty(win, "setAlwaysOnTop");
    ipc.emit("pet:menu", win.event, "ready");
    screen.getAllDisplays.mockReturnValueOnce([]);
    ipc.emit("pet:menu", win.event, "size", 230, 300, 1);
    expect(win.visible).toBe(true);
    expect(win.bounds).toEqual({ x: 0, y: 402, width: 230, height: 300 });
  } finally { popup.dispose(); }
});

it("clamps the popup and rejects foreign frames and stale selections across reopen", () => {
  const popup = new PetMenuWindow("app://menu", "pet", vi.fn());
  const run = vi.fn();
  const open = () => popup.show([[{ id: "reset", label: "Reset", run }]], { x: -5, y: 1, width: 1, height: 1 }, DEFAULT_PET_THEME, "");
  try {
    open();
    win.setAlwaysOnTop.mockImplementation((_: boolean, level?: string) => {
      if (level) throw new Error("Unsupported level");
    });
    ipc.emit("pet:menu", win.event, "ready");
    ipc.emit("pet:menu", win.event, "size", 230, 300, 1);
    expect(win.bounds).toEqual({ x: -237, y: 3, width: 230, height: 300 });
    expect(win.visible).toBe(true);
    expect(win.setAlwaysOnTop).toHaveBeenLastCalledWith(true);
    win.emit("blur");
    expect(win.visible).toBe(false);
    open();
    ipc.emit("pet:menu", win.event, "size", 230, 300, 2);
    ipc.emit("pet:menu", win.event, "select", "reset", 1);
    ipc.emit("pet:menu", { ...win.event, senderFrame: { url: "app://menu" } }, "select", "reset", 2);
    expect(run).not.toHaveBeenCalled();
    ipc.emit("pet:menu", win.event, "select", "reset", 2);
    expect(run).toHaveBeenCalledTimes(1);
    expect(win.visible).toBe(false);
  } finally { popup.dispose(); }
});

const anchor = { x: -350, y: 300, width: 1, height: 1 };
const groups = [[{ id: "reset", label: "Reset", run: vi.fn() }]];

describe("visible popup dismissal", () => {
  let popup: PetMenuWindow;
  const outside = { x: anchor.x, y: anchor.y - 15 };
  const measure = (revision = 1) => ipc.emit("pet:menu", win.event, "size", 180, 90, revision);
  const show = () => popup.show(groups, anchor, DEFAULT_PET_THEME, "");
  beforeEach(() => {
    vi.useFakeTimers();
    screen.getCursorScreenPoint.mockReset().mockReturnValue(outside);
    popup = new PetMenuWindow("app://menu", "pet", vi.fn());
  });
  afterEach(() => {
    popup.dispose();
    screen.getCursorScreenPoint.mockReset();
    vi.useRealTimers();
  });

  it.each([
    [400, 440, 402, 442],
    [1550, 220, 1368, 222],
    [160, 835, 162, 743],
    [1588, 875, 1406, 783],
    [-1000, 350, -998, 352],
  ])("opens beside cursor (%i, %i), flipping only at the work-area edges", (x, y, left, top) => {
    popup.show(groups, { x, y, width: 1, height: 1 }, DEFAULT_PET_THEME, "");
    measure();
    expect(win.bounds).toEqual({ x: left, y: top, width: 180, height: 90 });
  });

  it("prefers the roomier side when neither side fits and limits the menu to a small display", () => {
    const workArea = { x: -280, y: -140, width: 280, height: 140 };
    screen.getAllDisplays.mockReturnValue([{ workArea }]);
    try {
      popup.show(groups, { ...anchor, x: -125, y: -60 }, DEFAULT_PET_THEME, "");
      measure();
      expect(win.bounds).toEqual({ ...workArea, width: 180, height: 90 });
      popup.show(groups, { ...anchor, x: -155, y: -80 }, DEFAULT_PET_THEME, "");
      measure(2);
      expect(win.bounds).toEqual({ x: -180, y: -90, width: 180, height: 90 });
      ipc.emit("pet:menu", win.event, "size", 300, 400, 2);
      expect(win.bounds).toEqual(workArea);
    } finally { screen.getAllDisplays.mockReturnValue([primary, display]); }
  });

  it.each([[300, 210], [10, 34]])("centers the session picker on the button at y=%i, preferring above", (y, top) => {
    popup.toggleSessions(groups[0]!, { x: -430, y, width: 100, height: 24 }, DEFAULT_PET_THEME, "");
    measure();
    expect(win.bounds).toEqual({ x: -470, y: top, width: 180, height: 90 });
  });

  it("toggles the session picker once even if the menu blurs before the same click", () => {
    const toggle = () => popup.toggleSessions(groups[0]!, anchor, DEFAULT_PET_THEME, "");
    screen.getCursorScreenPoint.mockReturnValue(anchor);
    toggle();
    measure();
    toggle();
    expect(win.visible).toBe(false);
    toggle();
    measure(2);
    win.emit("blur");
    vi.advanceTimersByTime(399);
    toggle();
    measure(3);
    expect(win.visible).toBe(false);
    toggle();
    measure(3);
    expect(win.visible).toBe(true);
    win.emit("blur");
    vi.advanceTimersByTime(400);
    toggle();
    measure(4);
    expect(win.visible).toBe(true);
  });

  it("starts sampling when visible and stops after 350 ms outside an entered menu", () => {
    show();
    vi.advanceTimersByTime(1000);
    expect(screen.getCursorScreenPoint).not.toHaveBeenCalled();
    measure();
    screen.getCursorScreenPoint.mockReturnValue(anchor);
    vi.advanceTimersByTime(50);
    screen.getCursorScreenPoint.mockReturnValue(outside);
    vi.advanceTimersByTime(50 + 349);
    expect(win.visible).toBe(true);
    vi.advanceTimersByTime(1);
    expect(win.visible).toBe(false);
    screen.getCursorScreenPoint.mockClear();
    vi.advanceTimersByTime(500);
    expect(screen.getCursorScreenPoint).not.toHaveBeenCalled();
  });

  it("resets the 350 ms grace period on return to the menu margin", () => {
    show();
    measure();
    screen.getCursorScreenPoint.mockReturnValue(anchor);
    vi.advanceTimersByTime(50);
    screen.getCursorScreenPoint.mockReturnValue(outside);
    vi.advanceTimersByTime(50 + 300);
    screen.getCursorScreenPoint.mockReturnValue({ x: win.bounds.x - 14, y: win.bounds.y - 14 });
    vi.advanceTimersByTime(500);
    expect(win.visible).toBe(true);
    screen.getCursorScreenPoint.mockReturnValue(outside);
    vi.advanceTimersByTime(50 + 350);
    expect(win.visible).toBe(false);
  });

  it("waits for first entry when a context menu opens from the tray outside the work area", () => {
    // This taskbar belongs to the wider screen, despite the primary's closer center.
    const tray = { x: -90, y: 940, width: 1, height: 1 };
    const wide = { workArea: { ...display.workArea, x: -2200, width: 2200 } };
    screen.getAllDisplays.mockReturnValueOnce([primary, wide]);
    screen.getDisplayNearestPoint.mockReturnValueOnce(wide);
    screen.getCursorScreenPoint.mockReturnValue(tray);
    popup.show(groups, tray, DEFAULT_PET_THEME, "");
    measure();
    expect(win.bounds).toEqual({ x: -272, y: 810, width: 180, height: 90 });
    vi.advanceTimersByTime(2000);
    expect(win.visible).toBe(true);
    screen.getCursorScreenPoint.mockReturnValue({ x: tray.x, y: win.bounds.y + win.bounds.height + 14 });
    vi.advanceTimersByTime(50);
    screen.getCursorScreenPoint.mockReturnValue(tray);
    vi.advanceTimersByTime(50 + 349);
    expect(win.visible).toBe(true);
    vi.advanceTimersByTime(1);
    expect(win.visible).toBe(false);
  });

  it("does not carry cursor tracking over a replacement, native close or disposal", () => {
    show();
    measure();
    vi.advanceTimersByTime(300);
    show();
    screen.getCursorScreenPoint.mockClear();
    vi.advanceTimersByTime(500);
    expect(screen.getCursorScreenPoint).not.toHaveBeenCalled();
    measure(2);
    expect(win.visible).toBe(true);
    win.destroy();
    vi.advanceTimersByTime(500);
    expect(screen.getCursorScreenPoint).not.toHaveBeenCalled();
    show();
    measure(3);
    popup.dispose();
    vi.advanceTimersByTime(500);
    expect(screen.getCursorScreenPoint).not.toHaveBeenCalled();
  });

  it("ignores its own focus and dismisses when another window takes focus", () => {
    const focusOther = () => app.emit("browser-window-focus", {}, {});
    show();
    measure();
    app.emit("browser-window-focus", {}, win);
    expect(win.visible).toBe(true);
    focusOther();
    expect(win.visible).toBe(false);
    popup.dispose();
    expect(focusOther()).toBe(false);
  });
});

it("ignores a late size after dismissal and restores focus on reopen", () => {
  const popup = new PetMenuWindow("app://menu", "pet", vi.fn());
  try {
    popup.show(groups, anchor, DEFAULT_PET_THEME, "");
    ipc.emit("pet:menu", win.event, "ready");
    ipc.emit("pet:menu", win.event, "size", 180, 90, 1);
    expect(win.focused).toBe(true);
    popup.hide();
    ipc.emit("pet:menu", win.event, "size", 180, 90, 1);
    expect(win.visible).toBe(false);
    expect(win.focusable).toBe(false);
    popup.show(groups, anchor, DEFAULT_PET_THEME, "");
    ipc.emit("pet:menu", win.event, "size", 180, 90, 2);
    expect(win.focused).toBe(true);
  } finally { popup.dispose(); }
});
