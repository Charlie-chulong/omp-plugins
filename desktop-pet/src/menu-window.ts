import { join } from "node:path";
import { app, BrowserWindow, ipcMain, screen, type IpcMainEvent, type Point, type Rectangle } from "electron";
import { matchingWorkArea } from "./stage-geometry.js";
import type { DesktopPetThemePalette } from "./types.js";

export type PetMenuItem = {
  id: string;
  label: string;
  segment?: string;
  shortLabel?: string;
  checked?: boolean;
  radio?: boolean;
  danger?: boolean;
  dot?: string;
  detail?: string;
  run: () => void;
};

export function applyWindowTopmost(win: BrowserWindow, enabled: boolean, reportError: (message: string) => void) {
  if (typeof win.setAlwaysOnTop !== "function") return;
  if (enabled) {
    try {
      win.setAlwaysOnTop(true, "screen-saver");
      return;
    } catch {
      // Older hosts support only the boolean overload.
    }
  }
  try { win.setAlwaysOnTop(enabled); } catch (error) { reportError(String(error)); }
}

export function displayWorkArea(bounds: Rectangle) {
  const areas = screen.getAllDisplays().map(display => display.workArea);
  const area = matchingWorkArea(bounds, areas, areas[0] ?? screen.getPrimaryDisplay().workArea);
  // A tray point may be on a secondary display's taskbar, outside every work area.
  if (areas.length && bounds.width === 1 && bounds.height === 1 && typeof screen.getDisplayNearestPoint === "function" &&
      (bounds.x + 1 <= area.x || bounds.x >= area.x + area.width || bounds.y + 1 <= area.y || bounds.y >= area.y + area.height)) {
    return screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y }).workArea;
  }
  return area;
}

function inRect({ x, y }: Point, rect: Rectangle, margin: number) {
  return x >= rect.x - margin && x <= rect.x + rect.width + margin &&
    y >= rect.y - margin && y <= rect.y + rect.height + margin;
}

function cursorPosition() {
  try { return screen.getCursorScreenPoint?.(); } catch {
    // Cursor reads can fail during display changes. Focus loss must still dismiss the menu.
    return undefined;
  }
}

function cursorMenuAxis(point: number, size: number, start: number, end: number) {
  const after = point + 2, before = point - size - 2;
  return after + size > end && (before >= start || point - start > end - point) ? before : after;
}

function menuBounds(anchor: Rectangle, measuredWidth: number, measuredHeight: number, mode: "cursor" | "control"): Rectangle {
  const area = displayWorkArea(anchor);
  const width = Math.min(Math.ceil(measuredWidth), area.width);
  const height = Math.min(Math.ceil(measuredHeight), area.height);
  const right = area.x + area.width, bottom = area.y + area.height;
  let x: number, y: number;
  if (mode === "cursor") {
    x = cursorMenuAxis(anchor.x, width, area.x, right);
    y = cursorMenuAxis(anchor.y, height, area.y, bottom);
  } else {
    x = anchor.x + (anchor.width - width) / 2;
    y = anchor.y - height;
    if (y < area.y) {
      y = anchor.y + anchor.height;
      if (y + height > bottom) {
        x = anchor.x + anchor.width + width <= right ? anchor.x + anchor.width : anchor.x - width;
        y = anchor.y + (anchor.height - height) / 2;
      }
    }
  }
  return {
    x: Math.max(area.x, Math.min(Math.round(x), right - width)),
    y: Math.max(area.y, Math.min(Math.round(y), bottom - height)),
    width, height,
  };
}

export class PetMenuWindow {
  private window?: BrowserWindow;
  private ready = false;
  private disposed = false;
  private revision = 0;
  private current?: {
    groups: PetMenuItem[][]; anchor: Rectangle; theme: DesktopPetThemePalette; fontFamily: string; sessionVisit?: number;
  };
  private sessionBlurAt = -Infinity;
  private cursorGuard?: { timer: NodeJS.Timeout; bounds: Rectangle };

  constructor(
    private readonly url: string,
    private readonly ipcPrefix: string,
    private readonly reportError: (message: string) => void,
  ) {
    ipcMain.on(`${ipcPrefix}:menu`, this.receive);
    app?.on?.("browser-window-focus", this.onAppWindowFocus);
  }

  private createWindow() {
    const win = this.window = new BrowserWindow({
      show: false, transparent: true, backgroundColor: "#00000000", frame: false,
      alwaysOnTop: true, skipTaskbar: true, resizable: false, hasShadow: false, focusable: true, closable: false,
      minimizable: false, maximizable: false, fullscreenable: false,
      webPreferences: {
        preload: join(__dirname, "stage-preload.js"), sandbox: true, contextIsolation: true, nodeIntegration: false,
      },
    });
    if (typeof win.setVisibleOnAllWorkspaces === "function") {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", event => event.preventDefault());
    win.webContents.on("will-frame-navigate", event => event.preventDefault());
    win.webContents.on("will-redirect", event => event.preventDefault());
    win.webContents.on("will-attach-webview", event => event.preventDefault());
    win.webContents.on("preload-error", (_event, preloadPath, error) => {
      if (!this.disposed) this.reportError(`Menu preload failed (${preloadPath}): ${error?.stack ?? error}`);
    });
    win.webContents.on("did-start-loading", () => { this.ready = false; });
    win.on("blur", () => this.dismissOnFocusLoss());
    win.on("close", event => {
      if (this.disposed) return;
      event.preventDefault();
      this.hide();
    });
    win.once("closed", () => {
      this.stopCursorGuard();
      this.current = undefined;
      this.window = undefined;
      this.ready = false;
    });
    void win.loadURL(this.url).catch(error => {
      if (win.isDestroyed()) return;
      win.destroy();
      this.reportError(String(error));
    });
  }

  private readonly onAppWindowFocus = (_event: unknown, focusedWindow: BrowserWindow) => {
    if (focusedWindow !== this.window) this.dismissOnFocusLoss();
  };

  dismissOnFocusLoss() {
    // Windows can deliver the previous hide's blur after the next show request.
    if (!this.window || this.window.isDestroyed() || !this.window.isVisible()) return;
    if (this.current?.sessionVisit) {
      const point = cursorPosition();
      if (point && inRect(point, this.current.anchor, 0)) this.sessionBlurAt = Date.now();
    }
    this.hide();
  }

  private startCursorGuard(bounds: Rectangle) {
    if (!this.current || typeof screen.getCursorScreenPoint !== "function") return;
    if (this.cursorGuard) {
      // A theme change can remeasure the same menu without starting a new visit.
      this.cursorGuard.bounds = bounds;
      return;
    }
    // A tray invocation may start outside the work area, far from the clamped menu.
    let entered = false;
    let outsideSince: number | undefined;
    const timer = setInterval(() => {
      if (!this.cursorGuard || !this.window || this.window.isDestroyed() || !this.window.isVisible()) {
        return this.stopCursorGuard();
      }
      const cursor = cursorPosition();
      if (!cursor) return;
      if (inRect(cursor, this.cursorGuard.bounds, 14)) {
        entered = true;
        outsideSince = undefined;
      } else if (entered) {
        const now = Date.now();
        outsideSince ??= now;
        if (now - outsideSince >= 350) this.hide();
      }
    }, 50);
    this.cursorGuard = { timer, bounds };
  }

  private stopCursorGuard() {
    if (!this.cursorGuard) return;
    clearInterval(this.cursorGuard.timer);
    this.cursorGuard = undefined;
  }

  toggleSessions(items: PetMenuItem[], anchor: Rectangle, theme: DesktopPetThemePalette, fontFamily: string) {
    // Windows may blur the popup before the originating button's click arrives.
    const closing = this.current?.sessionVisit || Date.now() - this.sessionBlurAt < 400;
    this.sessionBlurAt = -Infinity;
    if (closing) return this.hide();
    this.show([items], anchor, theme, fontFamily, true);
  }

  updateSessions(getItems: () => PetMenuItem[]) {
    if (!this.current?.sessionVisit) return;
    const items = getItems();
    if (!items.length) return this.hide();
    const before = this.current.groups[0]!;
    if (items.length === before.length && items.every((item, i) => {
      const prev = before[i]!;
      return item.id === prev.id && item.label === prev.label && item.checked === prev.checked &&
        item.detail === prev.detail && item.dot === prev.dot;
    })) return;
    this.current.groups = [items];
    this.revision++;
    this.publish();
  }

  show(groups: PetMenuItem[][], anchor: Rectangle, theme: DesktopPetThemePalette, fontFamily: string, sessions = false) {
    if (this.disposed) return;
    this.stopCursorGuard();
    const items = groups.filter(group => group.length);
    if (!items.length) return this.hide();
    this.revision++;
    this.sessionBlurAt = -Infinity;
    this.current = { groups: items, anchor, theme, fontFamily, sessionVisit: sessions ? this.revision : undefined };
    if (!this.window) this.createWindow();
    this.publish();
  }

  updateTheme(theme: DesktopPetThemePalette, fontFamily: string) {
    const state = this.current;
    if (!state || (state.fontFamily === fontFamily && Object.keys(theme).every(key => {
      const field = key as keyof DesktopPetThemePalette;
      return theme[field] === state.theme[field];
    }))) return;
    state.theme = theme;
    state.fontFamily = fontFamily;
    this.publish();
  }

  private publish() {
    if (!this.ready || !this.current || !this.window || this.window.isDestroyed()) return;
    const { groups, theme, fontFamily, sessionVisit } = this.current;
    this.window.webContents.send(`${this.ipcPrefix}:menu-state`, {
      revision: this.revision, theme, fontFamily, sessionVisit,
      groups: groups.map(group => group.map(({ run: _run, ...item }) => item)),
    });
  }

  private readonly receive = (event: IpcMainEvent, action: string, ...args: unknown[]) => {
    const win = this.window;
    if (!win || win.isDestroyed() || event.sender !== win.webContents) return;
    const frame = event.senderFrame;
    if (!frame || frame.detached || frame !== event.sender.mainFrame || frame.url !== this.url) return;
    if (action === "ready") {
      this.ready = true;
      this.publish();
      return;
    }
    // A queued click from an earlier opening must not act on a different pet.
    if (!this.current || args.pop() !== this.revision) return;
    const [first, second] = args;
    switch (action) {
      case "size": {
        if (typeof first !== "number" || !Number.isFinite(first) || first <= 0 ||
            typeof second !== "number" || !Number.isFinite(second) || second <= 0) return;
        const bounds = menuBounds(this.current.anchor, first, second, this.current.sessionVisit ? "control" : "cursor");
        win.setBounds(bounds);
        if (typeof win.setFocusable === "function") win.setFocusable(true);
        if (!win.isVisible()) win.show();
        if (typeof win.focus === "function") win.focus();
        applyWindowTopmost(win, true, this.reportError);
        if (win.isVisible()) this.startCursorGuard(bounds);
        break;
      }
      case "hide":
        this.hide();
        break;
      case "select":
        if (!win.isVisible() || typeof first !== "string") return;
        for (const group of this.current.groups) {
          const item = group.find(entry => entry.id === first);
          if (!item) continue;
          this.hide();
          try { item.run(); } catch (error) { this.reportError(String(error)); }
          return;
        }
    }
  };

  hide() {
    this.stopCursorGuard();
    this.current = undefined;
    if (!this.window || this.window.isDestroyed()) return;
    if (this.window.isVisible()) this.window.hide();
    if (typeof this.window.setFocusable === "function") this.window.setFocusable(false);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stopCursorGuard();
    app?.removeListener?.("browser-window-focus", this.onAppWindowFocus);
    ipcMain.removeListener(`${this.ipcPrefix}:menu`, this.receive);
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
  }
}
