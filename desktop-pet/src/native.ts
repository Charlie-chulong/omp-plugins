import { randomUUID } from "node:crypto";
import { app } from "electron";
import type { PluginDesktopNativeSetup } from "@omp-desktop/plugin";
import { DEFAULT_PET_THEME, PetActivitySnapshots, parsePetActivity } from "./activity.js";
import { PetCommandQueue } from "./command-queue.js";
import { PET_BUBBLE_STYLES, PetConfigSchema } from "./config.js";
import { PET_MENU_HTML } from "./menu-html.js";
import type { PetMenuItem } from "./menu-window.js";
import { BUILT_IN_ROSTER_PRESETS, resolveMemberVisualStyle } from "./presets.js";
import { petActivityRpc, petCompleteCommandRpc, petPollCommandRpc, petTeamCommandSchema } from "./rpc.js";
import { registerPetLibrary } from "./service.js";
import { derivePetSessionView, PET_STATUS_COLORS, type PetSession } from "./session-model.js";
import { computeStageWindowSize } from "./stage-geometry.js";
import { PET_STAGE_HTML } from "./stage-html.js";
import { PetStageWindow, type PetStageState } from "./stage-window.js";
import type { DesktopPetSettings, DesktopPetTeam, PetPosition } from "./types.js";

type Command = Parameters<PetCommandQueue["enqueue"]>[0];

const rosterLabels = { "iris-squad": "小Iris", "agent-personas": "拟人", custom: "自定义" };
const bubbleLabels = { capsule: "胶囊", subtitle: "字幕", comic: "漫画" };

function currentCommand(input: Command, team: DesktopPetTeam | null): Command {
  // Validate on the main-process boundary, including membership in the current snapshot.
  const command = petTeamCommandSchema.parse({ ...input, id: "stage" });
  if (!team || team.serverId !== command.serverId) throw new Error("团队已切换或断开。");
  if (command.kind === "agent.respondPermission") {
    const request = team.approvals.find((item) => item.agentId === command.agentId && item.requestId === command.requestId);
    if (!team.canApprove || !request || request.serverId !== team.serverId) throw new Error("此请求已失效或没有审批权限。");
    if (command.optionId !== undefined && !request.options?.some((option) => option.id === command.optionId)) {
      throw new Error("选项已失效。");
    }
  } else {
    if (!team.canControl || team.leadId !== command.leadId) throw new Error("团队已切换或没有控制权限。");
    if (command.kind === "team.cancelWorker" && !team.members.some((m) => m.id === command.workerId && m.role !== "lead" && m.stoppable)) {
      throw new Error("此成员已无法停止。");
    }
    if (command.kind === "team.sendMessage" && command.to !== "lead" && command.to !== "all" && !team.members.some((m) => m.id === command.to)) {
      throw new Error("收件人已不在团队中。");
    }
  }
  return command;
}

const setup: PluginDesktopNativeSetup = async (ctx) => {
  const library = registerPetLibrary(ctx, app.getPath("userData"));
  const snapshots = new PetActivitySnapshots();
  const commands = new PetCommandQueue();
  let config = PetConfigSchema.parse((await ctx.storage.get()).values);
  if (ctx.signal.aborted) return;
  let descriptors = await library.list();
  if (ctx.signal.aborted) return;
  let selected = await library.getSelected(config.selectedId);
  if (ctx.signal.aborted) return;
  let teams: DesktopPetTeam[] = [];
  let sessions: PetSession[] = [];
  let team: DesktopPetTeam | null = null;
  let selection: Pick<DesktopPetTeam, "serverId" | "leadId"> | null = null;
  let collapsed = config.teamStageMode === "compact";
  let bubblePreviewSeq = 0;
  let disposed = false;
  const ipcPrefix = `omp-plugin-pet-stage:${randomUUID()}`;
  const url = new URL(ctx.desktop.registerDocument("pet-stage", PET_STAGE_HTML));
  url.searchParams.set("omp-pet-stage-ipc", ipcPrefix);
  const menuUrl = new URL(ctx.desktop.registerDocument("pet-menu", PET_MENU_HTML));
  menuUrl.searchParams.set("omp-pet-menu-ipc", ipcPrefix);

  function render() {
    if (disposed || ctx.signal.aborted) return;
    const { teams: availableTeams, tasks, labels, connected, fontFamily, theme = DEFAULT_PET_THEME } = snapshots.get();
    teams = availableTeams ?? [];
    const chosen = teams.find((t) => t.serverId === selection?.serverId && t.leadId === selection.leadId);
    if (!chosen) selection = null;
    team = chosen ?? teams[0] ?? null;
    if (!team) collapsed = config.teamStageMode === "compact";
    const expanded = team && !collapsed;
    const view = derivePetSessionView(teams, tasks, team, collapsed);
    sessions = view.sessions;
    const styles = Object.fromEntries((expanded ? team.members : []).map((member) => [
      member.id, resolveMemberVisualStyle(member, config, descriptors),
    ]));
    const metrics = computeStageWindowSize({
      size: config.size, mode: expanded ? "stage" : "single", memberCount: team?.members.length ?? 0,
      bubbleStyle: config.bubbleStyle,
      hasSessionSwitcher: sessions.length > 0,
      hasApprovals: config.showInlineApprovals && !!team?.approvals.length,
    });
    const state: PetStageState = {
      settings: config, team, collapsed, styles, petId: selected.id, connected, labels, fontFamily, theme, metrics,
      tasks: view.tasks, overview: view.overview, bubblePreviewSeq,
    };
    const ids = new Set(Object.values(styles).map((style) => style.descriptorId));
    ids.add(selected.id);
    stage.update(state, descriptors.filter(({ id }) => ids.has(id)));
  }

  async function patch(values: Partial<DesktopPetSettings>) {
    const current = await ctx.storage.get();
    await ctx.storage.patch(values, current.revision);
  }
  const onPosition = (position: PetPosition | null) => patch({ position });
  async function openAgent(serverId: string, agentId: string) {
    const inTeam = Boolean(team && team.serverId === serverId && (team.leadId === agentId || team.members.some(m => m.id === agentId)));
    const inTasks = snapshots.get().tasks.some((task) => task.serverId === serverId && task.agentId === agentId);
    if (!inTeam && !inTasks) throw new Error("会话已不可用。");
    if (
      inTeam &&
      !inTasks &&
      team &&
      team.hasFullTeamApi &&
      team.cycleNumber === null &&
      team.totalCount === 0 &&
      agentId !== team.leadId
    ) {
      agentId = team.leadId;
    }
    await ctx.native.invoke("navigation.openAgent", { serverId, agentId });
  }
  const openApp = () => ctx.native.invoke<void>("navigation.openApp");
  async function teamCommand(input: Command) {
    const command = currentCommand(input, team);
    const capability = command.kind === "agent.respondPermission" ? "agents.permissions" : "agents.prompt";
    if (!ctx.installation.grantedCapabilities.includes(capability)) throw new Error(`缺少权限：${capability}`);
    return commands.enqueue(command);
  }
  function setStageCollapsed(value: boolean) {
    collapsed = value;
    render();
  }
  function sessionMenu(): PetMenuItem[] {
    return sessions.map(({ kind, serverId, agentId, title, selected, status, summary }) => ({
      id: JSON.stringify([kind, serverId, agentId]),
      label: `[${kind === "team" ? "团队" : "会话"}] ${title}`,
      checked: selected, dot: PET_STATUS_COLORS[status], detail: summary,
      run() {
        if (disposed) return;
        if (kind === "team" && (collapsed || team?.serverId !== serverId || team.leadId !== agentId)) {
          if (!teams.some(t => t.serverId === serverId && t.leadId === agentId)) return;
          selection = { serverId, leadId: agentId };
          setStageCollapsed(false);
        } else {
          void openAgent(serverId, agentId).catch(error => stage.toast(String(error)));
        }
      },
    }));
  }
  function menu(): PetMenuItem[][] {
    const item = (
      id: string, label: string, run: () => Promise<unknown>, checked?: boolean, segment?: string, shortLabel?: string,
    ): PetMenuItem => ({
      id, label, checked, segment, shortLabel, radio: !!segment,
      run: () => {
        if (!disposed) void run().catch(error => stage.toast(String(error)));
      },
    });
    const sizes = [["small", "小"], ["medium", "中"], ["large", "大"]] as const;
    const teamItems: PetMenuItem[] = [];
    if (team && !collapsed) {
      teamItems.push({ id: "collapseStage", label: "收起团队舞台", run: () => setStageCollapsed(true) });
      if (teams.length > 1) {
        for (const [index, { serverId, leadId, title }] of teams.entries()) {
          teamItems.push({
            id: `team:${index}`, label: title || leadId, checked: team.serverId === serverId && team.leadId === leadId,
            run: () => {
              if (!teams.some(t => t.serverId === serverId && t.leadId === leadId)) return;
              selection = { serverId, leadId };
              render();
            },
          });
        }
      }
    }
    return [
      teamItems,
      [
        ...BUILT_IN_ROSTER_PRESETS.map(({ id, defaultTitle }) => item(id, id === "custom" ? "自定义" : defaultTitle,
          () => patch({ rosterPreset: id }), config.rosterPreset === id, "编队", rosterLabels[id])),
        ...sizes.map(([size, title]) => item(size, title, () => patch({ size }), config.size === size, "尺寸", title)),
        ...PET_BUBBLE_STYLES.map(([bubbleStyle, title]) => item(`bubble:${bubbleStyle}`, `气泡：${title}`, async () => {
          // Actual changes (including settings-page edits) preview once on storage publication.
          if (bubbleStyle !== config.bubbleStyle) return patch({ bubbleStyle });
          bubblePreviewSeq++;
          render();
        }, config.bubbleStyle === bubbleStyle, "气泡", bubbleLabels[bubbleStyle])),
      ],
      [
        item("alwaysOnTop", "始终置顶", () => patch({ alwaysOnTop: !config.alwaysOnTop }), config.alwaysOnTop),
        item("positionLocked", "锁定位置", () => patch({ positionLocked: !config.positionLocked }), config.positionLocked),
        item("clickThroughEmpty", "空白区穿透", () => patch({ clickThroughEmpty: !config.clickThroughEmpty }), config.clickThroughEmpty),
      ],
      [
        item("reset", "重置宠物位置", () => onPosition(null)),
        { ...item("disable", "关闭桌宠插件", () => ctx.native.invoke("plugin.setEnabled", { enabled: false })), danger: true },
      ],
    ];
  }

  const stage = new PetStageWindow({
    ipcPrefix, url: url.href, menuUrl: menuUrl.href, onPosition, openAgent, openApp, teamCommand, setStageCollapsed,
    menu, sessionMenu,
    reportError(message) { console.error("Desktop pet stage", message); },
  });
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    commands.dispose();
    stage.dispose();
  };
  ctx.own(dispose);
  ctx.desktop.beforeStop(dispose);
  ctx.handle(petActivityRpc, ({ senderId, activity }) => {
    const result = snapshots.publish(senderId, parsePetActivity(activity));
    render();
    return result;
  });
  ctx.handle(petPollCommandRpc, async ({ senderId, serverIds }) => ({ command: await commands.poll(senderId, serverIds) }));
  ctx.handle(petCompleteCommandRpc, ({ senderId, id, ...outcome }) => {
    commands.complete(id, outcome, senderId);
    return { acknowledged: true as const };
  });
  const removeSender = (senderId: unknown) => {
    if (typeof senderId !== "number") return;
    snapshots.remove(senderId);
    commands.removeSender(senderId);
    render();
  };
  ctx.own(ctx.native.subscribe("window:removed", removeSender));
  ctx.own(ctx.native.subscribe("client:released", removeSender));
  let applying = Promise.resolve();
  ctx.own(ctx.native.subscribe("storage:changed", () => {
    applying = applying.then(async () => {
      if (disposed) return;
      const next = PetConfigSchema.parse((await ctx.storage.get()).values);
      selected = await library.getSelected(next.selectedId);
      descriptors = library.cachedDescriptors();
      if (next.teamStageMode !== config.teamStageMode) collapsed = next.teamStageMode === "compact";
      if (next.bubbleStyle !== config.bubbleStyle) bubblePreviewSeq++;
      config = next;
      render();
    }).catch((error) => { if (!disposed) stage.toast(String(error)); });
  }));
  ctx.desktop.addTrayItem({ id: "pet-stage", label: "桌宠与团队舞台", onSelect: () => {
    if (team) setStageCollapsed(false);
    else stage.showMenu();
  } });
  render();
};

export default setup;
