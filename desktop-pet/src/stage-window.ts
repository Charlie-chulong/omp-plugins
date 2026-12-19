import { createHash } from "node:crypto";
import { join } from "node:path";
import { clearInterval, setInterval } from "node:timers";
import {
  BrowserWindow, ipcMain, screen,
  type IpcMainEvent, type IpcMainInvokeEvent, type Rectangle,
} from "electron";
import type { PetCommandQueue } from "./command-queue.js";
import { applyWindowTopmost, PetMenuWindow, type PetMenuItem } from "./menu-window.js";
import type { PetMemberVisualStyle } from "./presets.js";
import type { PetSessionOverview } from "./session-model.js";
import {
  anchorStageBoundsByLead, computeLeadFootOffset, computeStageWindowSize, matchingWorkArea, type StageLayoutMetrics,
} from "./stage-geometry.js";
import type {
  DesktopPetLabels, DesktopPetSettings, DesktopPetTask, DesktopPetTeam, DesktopPetThemePalette,
  DragPoint, DragStart, PetDescriptor, PetPosition,
} from "./types.js";

export interface PetStageState {
  settings: DesktopPetSettings;
  team: DesktopPetTeam | null;
  collapsed: boolean;
  styles: Record<string, PetMemberVisualStyle>;
  petId: string;
  tasks: DesktopPetTask[];
  overview: PetSessionOverview | null;
  connected: boolean;
  labels: DesktopPetLabels;
  fontFamily: string;
  theme: DesktopPetThemePalette;
  metrics: StageLayoutMetrics;
  bubblePreviewSeq: number;
}

interface StageOptions {
  ipcPrefix: string;
  url: string;
  menuUrl: string;
  onPosition(position: PetPosition | null): Promise<void>;
  openAgent(serverId: string, agentId: string): Promise<void>;
  openApp(): Promise<void>;
  teamCommand: PetCommandQueue["enqueue"];
  setStageCollapsed(value: boolean): void;
  menu(): PetMenuItem[][];
  sessionMenu(): PetMenuItem[];
  reportError(message: string): void;
}

interface Drag {
  cursorStart: PetPosition;
  boundsStart: Rectangle;
  metrics: StageLayoutMetrics;
  eventStart?: DragStart;
  osMoved: boolean;
  screenMoved: boolean;
}

function isDragPoint(value: unknown): value is DragPoint {
  if (!value || typeof value !== "object") return false;
  const { screenX, screenY, clientX, clientY } = value as DragPoint;
  return [screenX, screenY, clientX, clientY].every(Number.isFinite);
}

function displayWorkAreas() {
  const areas = screen.getAllDisplays().map(display => display.workArea);
  if (!areas.length) areas.push(screen.getPrimaryDisplay().workArea);
  return areas;
}

export class PetStageWindow {
  private timer: ReturnType<typeof setInterval>;
  private readonly window: BrowserWindow;
  private readonly digests = new WeakMap<PetDescriptor, string>();
  private readonly sent = new Map<string, string>();
  private descriptors: PetDescriptor[] = [];
  private state?: PetStageState;
  private drag?: Drag;
  private preferredLeadAnchor?: PetPosition;
  private persistedPosition: PetPosition | null = null;
  private pendingResize = false;
  private workHeight?: number;
  private readonly popup: PetMenuWindow;
  private ready = false;
  private disposed = false;

  constructor(private readonly options: StageOptions) {
    const win = this.window = new BrowserWindow({
      show: false, transparent: true, backgroundColor: "#00000000", frame: false, closable: false,
      alwaysOnTop: true, skipTaskbar: true, focusable: false, resizable: false, hasShadow: false,
      webPreferences: {
        preload: join(__dirname, "stage-preload.js"), sandbox: true, contextIsolation: true, nodeIntegration: false,
      },
    });
    this.popup = new PetMenuWindow(options.menuUrl, options.ipcPrefix, options.reportError);
    this.ignoreMouseEvents(false);
    if (typeof win.setVisibleOnAllWorkspaces === "function") {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (event) => event.preventDefault());
    win.webContents.on("will-frame-navigate", (event) => event.preventDefault());
    win.webContents.on("will-redirect", (event) => event.preventDefault());
    win.webContents.on("will-attach-webview", (event) => event.preventDefault());
    win.webContents.on("preload-error", (_event, preloadPath, error) => {
      if (!this.disposed) options.reportError(`Preload failed (${preloadPath}): ${error?.stack ?? error}`);
    });
    win.webContents.on("did-start-loading", () => {
      this.ready = false;
      this.sent.clear();
      this.stopDrag();
      this.popup.hide();
    });
    win.on("blur", () => {
      if (this.isAlive()) this.applyTopmost();
    });
    win.on("focus", () => this.popup.dismissOnFocusLoss());
    win.on("close", (event) => {
      if (this.disposed) return;
      event.preventDefault();
      if (this.isAlive()) this.applyTopmost();
    });
    win.once("closed", () => this.dispose());
    ipcMain.handle(options.ipcPrefix, this.invoke);
    ipcMain.on(options.ipcPrefix, this.receive);
    screen.on?.("display-removed", this.resize);
    screen.on?.("display-metrics-changed", this.resize);
    this.timer = setInterval(() => this.pointer(), 50);
    void win.loadURL(options.url).catch((error) => {
      if (!this.disposed) options.reportError(String(error));
    });
  }

  private isAlive() {
    return !this.disposed && !this.window.isDestroyed() && !this.window.webContents.isDestroyed();
  }

  private ignoreMouseEvents(ignore: boolean) {
    if (typeof this.window.setIgnoreMouseEvents === "function") {
      this.window.setIgnoreMouseEvents(ignore, { forward: true });
    }
  }

  private applyTopmost() {
    applyWindowTopmost(this.window, !!this.state?.settings.alwaysOnTop, this.options.reportError);
  }

  update(state: PetStageState, descriptors: PetDescriptor[]) {
    if (!this.isAlive()) return;
    const previous = this.state;
    const before = previous?.settings.position;
    const position = state.settings.position;
    const changed = before?.x !== position?.x || before?.y !== position?.y;
    const echo = position && position.x === this.persistedPosition?.x && position.y === this.persistedPosition.y;
    if (!previous || (changed && !echo)) {
      this.persistedPosition = position;
      this.preferredLeadAnchor = undefined;
    }
    this.state = state;
    if (state.settings.positionLocked) this.stopDrag();
    if (previous?.settings.clickThroughEmpty && !state.settings.clickThroughEmpty) {
      this.ignoreMouseEvents(false);
    }
    if (previous?.settings !== state.settings) this.applyTopmost();
    this.popup.updateTheme(state.theme, state.fontFamily);
    this.descriptors = descriptors;
    const prev = previous?.metrics;
    const next = state.metrics;
    if (!this.preferredLeadAnchor || this.pendingResize || !prev || prev.mode !== next.mode ||
        prev.width !== next.width || prev.height !== next.height || prev.fitHeight !== next.fitHeight || prev.columns !== next.columns ||
        prev.slotWidth !== next.slotWidth || prev.slotHeight !== next.slotHeight || prev.actorTop !== next.actorTop) {
      return this.resize();
    }
    this.popup.updateSessions(this.options.sessionMenu);
    this.publish();
  }

  private readonly resize = () => {
    if (!this.state || !this.isAlive()) return;
    if (this.drag) {
      this.pendingResize = true;
      return;
    }
    this.pendingResize = false;
    this.popup.hide();
    let current: Rectangle;
    if (!this.preferredLeadAnchor) {
      // 存储的位置始终是单宠左上角，即使首次显示的就是团队舞台。
      const single = computeStageWindowSize({ size: this.state.settings.size, mode: "single", memberCount: 1, hasApprovals: false });
      const foot = computeLeadFootOffset(single);
      const area = screen.getPrimaryDisplay().workArea;
      const origin = this.persistedPosition ?? {
        x: area.x + area.width - single.width - 24,
        y: area.y + area.height - single.height - 24,
      };
      this.preferredLeadAnchor = { x: origin.x + foot.x, y: origin.y + foot.y };
      current = { ...origin, width: single.width, height: single.height };
    } else {
      current = this.window.getBounds();
    }
    // 靠边时仅夹紧实际窗口，不将临时偏移写回期望锚点。
    const areas = displayWorkAreas();
    const area = matchingWorkArea(current, areas, areas[0]!);
    this.workHeight = area.height;
    this.window.setBounds(anchorStageBoundsByLead(this.preferredLeadAnchor, current, this.state.metrics, [area]));
    this.publish();
  };

  private publish() {
    if (!this.ready || !this.state || !this.isAlive()) return;
    const changed: PetDescriptor[] = [];
    for (const descriptor of this.descriptors) {
      // Library snapshots reuse immutable descriptors. Hash only on cache replacement.
      let digest = this.digests.get(descriptor);
      if (!digest) {
        const { spriteUrl, previewUrl, ...metadata } = descriptor;
        digest = createHash("sha256").update(spriteUrl).update(previewUrl).update(JSON.stringify(metadata)).digest("hex");
        this.digests.set(descriptor, digest);
      }
      if (this.sent.get(descriptor.id) === digest) continue;
      this.sent.set(descriptor.id, digest);
      changed.push(descriptor);
    }
    const { webContents } = this.window;
    if (changed.length) webContents.send(`${this.options.ipcPrefix}:assets`, changed);
    webContents.send(`${this.options.ipcPrefix}:state`, { ...this.state, workHeight: this.workHeight });
    if (!this.window.isVisible()) {
      if (typeof this.window.showInactive === "function") this.window.showInactive();
      else this.window.show();
      this.applyTopmost();
    }
  }

  private authorized(event: IpcMainEvent | IpcMainInvokeEvent) {
    if (!this.isAlive() || event.sender !== this.window.webContents) return false;
    const frame = event.senderFrame;
    return !!frame && !frame.detached && frame === event.sender.mainFrame && frame.url === this.options.url;
  }

  private readonly invoke = (event: IpcMainInvokeEvent, action: string, first: unknown, second: unknown) => {
    if (!this.authorized(event)) throw new Error("Unauthorized desktop pet frame");
    switch (action) {
      case "ready":
        this.ready = true;
        if (this.pendingResize) this.resize();
        else this.publish();
        return;
      case "openAgent":
        if (typeof first === "string" && typeof second === "string") return this.options.openAgent(first, second);
        break;
      case "openApp": return this.options.openApp();
      case "teamCommand":
        // native.ts validates the discriminated command and current team permissions.
        return this.options.teamCommand(first as Parameters<StageOptions["teamCommand"]>[0]);
    }
    throw new Error("Invalid desktop pet request");
  };

  private readonly receive = (event: IpcMainEvent, action: string, first: unknown) => {
    if (!this.authorized(event)) return;
    switch (action) {
      case "setStageCollapsed":
        if (typeof first !== "boolean") return;
        this.popup.hide();
        this.options.setStageCollapsed(first);
        break;
      case "showMenu":
        this.showMenu();
        break;
      case "showSessionMenu": {
        if (!this.state?.overview || this.drag || !first || typeof first !== "object") return;
        const { x, y, width, height } = first as Rectangle;
        const bounds = this.window.getBounds();
        if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0 ||
            x < 0 || y < 0 || x + width > bounds.width + 1 || y + height > bounds.height + 1) return;
        this.popup.toggleSessions(this.options.sessionMenu(), { x: bounds.x + x, y: bounds.y + y, width, height },
          this.state.theme, this.state.fontFamily);
        break;
      }
      case "hideMenu":
        this.popup.hide();
        break;
      case "setInteractive":
        if (typeof first === "boolean" && !this.drag) {
          this.ignoreMouseEvents(!first && this.state?.settings.clickThroughEmpty === true);
        }
        break;
      case "beginDrag": {
        if (!this.state || this.state.settings.positionLocked || this.drag) return;
        if (first !== undefined && (!isDragPoint(first) || !("pointerType" in first) || typeof first.pointerType !== "string")) return;
        this.popup.hide();
        this.ignoreMouseEvents(false);
        this.drag = {
          cursorStart: screen.getCursorScreenPoint(), boundsStart: this.window.getBounds(),
          metrics: this.state.metrics,
          eventStart: first as DragStart | undefined, osMoved: false, screenMoved: false,
        };
        clearInterval(this.timer);
        this.timer = setInterval(() => this.pointer(), 16);
        break;
      }
      case "dragMove":
        if (this.drag && isDragPoint(first)) this.pointer(first);
        break;
      case "endDrag": {
        if (!this.drag || !this.state) return;
        this.pointer();
        const bounds = this.window.getBounds();
        // 最后一次移动后工作区仍可能变化，按松手时的屏幕计算实际脚底。
        const areas = displayWorkAreas();
        const area = matchingWorkArea(bounds, areas, areas[0]!);
        const heightChanged = this.workHeight !== area.height;
        this.workHeight = area.height;
        const foot = computeLeadFootOffset(this.drag.metrics, bounds, area.height);
        const single = computeLeadFootOffset(computeStageWindowSize({
          size: this.state.settings.size, mode: "single", memberCount: 1, hasApprovals: false,
        }));
        this.preferredLeadAnchor = { x: bounds.x + foot.x, y: bounds.y + foot.y };
        this.persistedPosition = {
          x: Math.round(this.preferredLeadAnchor.x - single.x),
          y: Math.round(this.preferredLeadAnchor.y - single.y),
        };
        this.stopDrag();
        this.applyTopmost();
        const { metrics } = this.state;
        if (this.pendingResize || bounds.width !== Math.min(metrics.width, area.width) ||
            bounds.height !== Math.min(metrics.height, area.height)) this.resize();
        else if (heightChanged) this.publish();
        void this.options.onPosition(this.persistedPosition).catch(error => this.toast(String(error)));
        break;
      }
      case "reportError":
        if (typeof first === "string") this.options.reportError(first);
        break;
    }
  };

  private stopDrag() {
    if (!this.drag) return;
    this.drag = undefined;
    clearInterval(this.timer);
    if (!this.disposed) this.timer = setInterval(() => this.pointer(), 50);
  }

  private pointer(move?: DragPoint) {
    if (!this.isAlive() || (!this.ready && !this.drag)) return;
    const cursor = screen.getCursorScreenPoint();
    const bounds = this.window.getBounds();
    const drag = this.drag;
    if (drag) {
      const { cursorStart, boundsStart, eventStart } = drag;
      if (cursor.x !== cursorStart.x || cursor.y !== cursorStart.y) drag.osMoved = true;
      let x: number, y: number;
      if (drag.osMoved && (!eventStart || eventStart.pointerType === "mouse")) {
        x = boundsStart.x + (cursor.x - cursorStart.x);
        y = boundsStart.y + (cursor.y - cursorStart.y);
      } else if (move && eventStart) {
        const dx = move.screenX - eventStart.screenX, dy = move.screenY - eventStart.screenY;
        // Once screen coordinates work, returning to the origin is not a frozen cursor.
        if (dx || dy) drag.screenMoved = true;
        x = drag.screenMoved ? boundsStart.x + dx : bounds.x + (move.clientX - eventStart.clientX);
        y = drag.screenMoved ? boundsStart.y + dy : bounds.y + (move.clientY - eventStart.clientY);
      } else return;
      if (x === bounds.x && y === bounds.y) return;
      // 旧尺寸只用于选屏；按原始舞台尺寸恢复宽高，固定左上抓取点，给会话底栏留位。
      const areas = displayWorkAreas();
      const area = matchingWorkArea({ x, y, width: bounds.width, height: bounds.height }, areas, areas[0]!);
      const width = Math.min(drag.metrics.width, area.width);
      const height = Math.min(drag.metrics.height, area.height);
      const fit = Math.min(drag.metrics.fitHeight, area.height);
      const next = {
        x: Math.round(Math.max(area.x, Math.min(x, area.x + area.width - width))),
        y: Math.round(Math.max(area.y, Math.min(y, area.y + area.height - fit))),
        width, height,
      };
      if (next.width !== bounds.width || next.height !== bounds.height) this.window.setBounds(next);
      else if (bounds.x !== next.x || bounds.y !== next.y) {
        if (typeof this.window.setPosition === "function") this.window.setPosition(next.x, next.y);
        else this.window.setBounds(next);
      }
      if (this.workHeight !== area.height) {
        this.workHeight = area.height;
        if (!this.pendingResize) this.publish();
      }
      return;
    }
    this.window.webContents.send(`${this.options.ipcPrefix}:pointer`, { x: cursor.x - bounds.x, y: cursor.y - bounds.y });
  }

  showMenu() {
    if (!this.isAlive() || !this.state) return;
    this.popup.show(this.options.menu(), { ...screen.getCursorScreenPoint(), width: 1, height: 1 },
      this.state.theme, this.state.fontFamily);
  }

  toast(message: string) {
    if (this.ready && this.isAlive()) this.window.webContents.send(`${this.options.ipcPrefix}:toast`, message);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    clearInterval(this.timer);
    ipcMain.removeHandler(this.options.ipcPrefix);
    ipcMain.removeListener(this.options.ipcPrefix, this.receive);
    screen.removeListener?.("display-removed", this.resize);
    screen.removeListener?.("display-metrics-changed", this.resize);
    this.popup.dispose();
    if (!this.window.isDestroyed()) this.window.destroy();
  }
}
