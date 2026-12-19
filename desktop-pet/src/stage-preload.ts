import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import type { DragPoint, DragStart } from "./types.js";

function coordinates(point: DragPoint) {
  if (!point || typeof point !== "object") return;
  const { screenX, screenY, clientX, clientY } = point;
  if ([screenX, screenY, clientX, clientY].every(Number.isFinite)) return { screenX, screenY, clientX, clientY };
}

// The document URL is available at DOMContentLoaded. Run before page listeners.
document.addEventListener("DOMContentLoaded", () => {
  const params = new URL(location.href).searchParams;
  const menu = params.has("omp-pet-menu-ipc");
  const channels = params.getAll(menu ? "omp-pet-menu-ipc" : "omp-pet-stage-ipc");
  if (channels.length !== 1) return;
  const [channel] = channels;
  if (!channel || !/^omp-plugin-pet-stage:[a-zA-Z0-9-]+$/.test(channel)) return;

  function subscribe(topic: string) {
    const name = `${channel}:${topic}`;
    return (callback: (payload: unknown) => void) => {
      const listener = (_event: IpcRendererEvent, payload: unknown) => callback(payload);
      ipcRenderer.on(name, listener);
      return () => { ipcRenderer.removeListener(name, listener); };
    };
  }

  if (menu) {
    contextBridge.exposeInMainWorld("petMenu", {
      send: (action: string, ...args: unknown[]) => ipcRenderer.send(`${channel}:menu`, action, ...args),
      onState: subscribe("menu-state"),
    });
    return;
  }

  contextBridge.exposeInMainWorld("ompPetStage", {
    ready: () => ipcRenderer.invoke(channel, "ready"),
    openAgent: (serverId: string, agentId: string) => ipcRenderer.invoke(channel, "openAgent", serverId, agentId),
    openApp: () => ipcRenderer.invoke(channel, "openApp"),
    teamCommand: (command: unknown) => ipcRenderer.invoke(channel, "teamCommand", command),
    setStageCollapsed: (value: boolean) => ipcRenderer.send(channel, "setStageCollapsed", value),
    showMenu: () => ipcRenderer.send(channel, "showMenu"),
    showSessionMenu: (rect: DOMRectInit) => {
      const { x, y, width, height } = rect;
      ipcRenderer.send(channel, "showSessionMenu", { x, y, width, height });
    },
    hideMenu: () => ipcRenderer.send(channel, "hideMenu"),
    beginDrag: (start?: DragStart) => {
      if (start === undefined) return ipcRenderer.send(channel, "beginDrag");
      const point = coordinates(start);
      if (point && typeof start.pointerType === "string") ipcRenderer.send(channel, "beginDrag", { ...point, pointerType: start.pointerType });
    },
    dragMove: (move: DragPoint) => {
      const point = coordinates(move);
      if (point) ipcRenderer.send(channel, "dragMove", point);
    },
    endDrag: () => ipcRenderer.send(channel, "endDrag"),
    setInteractive: (value: boolean) => ipcRenderer.send(channel, "setInteractive", value),
    reportError: (message: string) => ipcRenderer.send(channel, "reportError", message),
    onState: subscribe("state"),
    onAssets: subscribe("assets"),
    onPointer: subscribe("pointer"),
    onToast: subscribe("toast"),
  });
}, { once: true, capture: true });
