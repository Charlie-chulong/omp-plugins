// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginClientContext, PluginSettingsPageContribution, PluginSettingsPageProps, PluginOverlayContribution } from "@omp-desktop/plugin";
import { defaultTeamSetup, TEAM_WORKER_LABEL } from "@omp-desktop/protocol/agent-team";
import { PARENT_AGENT_ID_LABEL } from "@omp-desktop/protocol/agent-labels";
import { parsePetActivity } from "./activity.js";
import type { DesktopPetActivity } from "./types.js";
import setup from "./client.js";
import { DEFAULT_PET_CONFIG } from "./config.js";
import { petImportRpc, petListRpc } from "./rpc.js";
const { t } = vi.hoisted(() => ({ t: (key: string, options?: { defaultValue?: string; name?: string }) => options?.name ? `${key} ${options.name}` : options?.defaultValue ?? key }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t }) }));
vi.mock("react-native-unistyles", () => ({ useUnistyles: () => ({ theme: { fontFamily: { ui: "Restored UI font" } } }) }));
vi.mock("react-native", () => {
  const { createElement } = React;
  type Props = React.PropsWithChildren<{ accessibilityRole?: string; accessibilityLabel?: string; accessibilityState?: { selected?: boolean; checked?: boolean }; disabled?: boolean; onPress?: () => void; source?: { uri: string } }>;
  return {
    StyleSheet: { create: (styles: unknown) => styles },
    View: ({ children }: Props) => createElement("div", null, children),
    Text: ({ children, accessibilityRole }: Props) => createElement("span", { role: accessibilityRole }, children),
    Pressable: ({ children, disabled, onPress, accessibilityRole, accessibilityLabel, accessibilityState }: Props) => createElement("button", { role: accessibilityRole, disabled, onClick: onPress, "aria-label": accessibilityLabel, "aria-pressed": accessibilityState?.selected, "aria-checked": accessibilityState?.checked }, children),
    Image: ({ source }: Props) => createElement("img", { src: source?.uri, alt: "Pet preview" }),
  };
});
afterEach(cleanup);
function fixture() {
  const mode = "manage";
  const addSettingsPage = vi.fn((_page: PluginSettingsPageContribution) => () => {});
  const addOverlay = vi.fn((_overlay: PluginOverlayContribution) => () => {});
  let revision = 1;
  let values = DEFAULT_PET_CONFIG;
  const patch = async (changes: Partial<typeof values>) => {
    values = { ...values, ...changes };
    return { revision: ++revision, values };
  };
  const pet = { id: "iris", name: "Iris", description: "Kitten", builtIn: true, previewUrl: "data:image/png;base64,aA==" };
  const pets = [pet];
  const rpc = async (contract: { name: string }, input: { directory?: string }) => {
    if (contract === petListRpc) return [...pets];
    if (contract === petImportRpc && input.directory === "/import/completed") {
      const imported = { ...pet, id: "custom", name: "Custom", builtIn: false };
      pets.push(imported);
      return imported;
    }
    throw new Error(`Unexpected RPC ${contract.name}`);
  };
  const ctx = {
    installation: { id: "client", packageId: "desktop-pet", enabled: false, declaredCapabilities: [], grantedCapabilities: [] },
    mode, storage: { get: async () => ({ revision, values }), patch }, rpc,
    native: { invoke: async (operation: string) => operation === "dialog.open" ? "/import/completed" : undefined, subscribe: () => () => {} }, addSettingsPage, addOverlay,
  } as unknown as PluginClientContext;
  const props: PluginSettingsPageProps = { installation: ctx.installation, mode, theme: { colors: { surface0: "white", foreground: "black", foregroundMuted: "gray", accent: "blue", accentForeground: "white", statusDanger: "red" } }, host: { id: "desktop", label: "Desktop" }, layout: { compact: false, platform: "web" } };
  setup(ctx);
  const Page = addSettingsPage.mock.calls[0]![0].Component;
  render(<Page {...props} />);
  return { pets, addOverlay, storage: ctx.storage };
}
function renderOverlay(connection: unknown) {
  const addOverlay = vi.fn((_overlay: PluginOverlayContribution) => () => {});
  let activity: DesktopPetActivity | undefined;
  setup({
    mode: "active", installation: { grantedCapabilities: ["agents.events"] }, signal: new AbortController().signal,
    addSettingsPage: vi.fn(), addOverlay, native: { invoke: async () => ({ senderId: 1 }) },
    hosts: { subscribe: () => vi.fn(), list: () => [{ id: "local", online: true }], get: () => connection },
    rpc: async (_contract: unknown, input: { activity: unknown }) => {
      activity = parsePetActivity(input.activity);
      return { revalidate: [] };
    },
  } as unknown as PluginClientContext);
  const Overlay = addOverlay.mock.calls[0]![0].Component as React.ComponentType;
  render(<Overlay />);
  return () => activity;
}

async function renderCompletedTeam(updatedAt: number) {
  const pageInfo = { hasMore: false };
  const entries = [{ agent: {
    id: "lead", labels: {}, status: "idle", updatedAt: new Date(updatedAt).toISOString(),
    features: [{ type: "select", id: "workflow_mode", value: "team", label: "Mode", options: [] }],
  } }];
  const view = {
    leadId: "lead", revision: 1, setup: defaultTeamSetup(), availableCycles: [1],
    cycle: { number: 1, phase: "completed", objective: "Build", workers: [], summary: null, error: null },
  };
  let activity!: () => DesktopPetActivity | undefined;
  await act(async () => {
    activity = renderOverlay({ omp: {
      hostId: "local", agents: { watch: async () => vi.fn(), list: async () => ({ entries, pageInfo }) },
      teams: {
        subscribe: () => vi.fn(), watch: async () => ({ view, unsubscribe: async () => {} }),
        activity: async () => ({ cycle: 1, messages: [], notes: [] }),
      },
      workspaces: { subscribe: () => vi.fn(), list: async () => ({ entries: [], pageInfo }) },
    } });
  });
  return activity;
}

describe("folder-installed desktop pet client", () => {
  it("shows the independent bubble style controls without a retired session style selector", async () => {
    fixture();
    await screen.findByRole("button", { name: "desktop.pets.selectPet Iris" });
    expect(screen.queryByText("会话总览")).toBeNull();
    expect(screen.queryByRole("button", { name: /悬浮会话胶囊|紧凑会话底栏/ })).toBeNull();
  });

  it("shows names from the team watch without granting control to an events-only overlay", async () => {
    const model = "openai-codex/gpt-6.3-astra";
    const base = { model, provider: "omp", workspaceId: "ws", status: "running",
      createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:01:00Z" };
    const entries = [
      { agent: { ...base, id: "lead", title: "基米王", labels: {} } },
      { agent: { ...base, id: "w", title: "写测试", thinkingOptionId: "xhigh",
        labels: { [TEAM_WORKER_LABEL]: "lead", [PARENT_AGENT_ID_LABEL]: "lead" } } },
    ];
    const pageInfo = { hasMore: false };
    const view = {
      leadId: "lead", revision: 1, availableCycles: [7],
      setup: { ...defaultTeamSetup(), leadName: "基米王", workers: [{ id: "p", name: "小青龙", modelId: model, thinkingOptionId: "xhigh" }] },
      cycle: { number: 7, phase: "running", objective: "验证", workers: [
        { id: "w", name: "写测试", phase: "running", modelId: model, modelSelection: "explicit", thinkingOptionId: "xhigh" },
      ] },
    };
    const connection = { omp: {
      hostId: "local",
      agents: {
        watch: async () => vi.fn(), list: async () => ({ entries, pageInfo }),
      },
      teams: {
        subscribe: () => vi.fn(), watch: async () => ({ view, unsubscribe: async () => {} }),
        activity: async () => ({ cycle: 7, messages: [], notes: [], hasMore: false, nextCursor: null }),
      },
      workspaces: { subscribe: () => vi.fn(), list: async () => ({ entries: [{ id: "ws", title: "项目名" }], pageInfo }) },
    } };
    const activity = renderOverlay(connection);
    await waitFor(() => expect(activity()?.teams).toMatchObject([{
      hasFullTeamApi: true, canControl: false, canApprove: false, cycleNumber: 7,
      members: [{ teamName: "基米王", name: "项目名" }, { teamName: "小青龙", name: "写测试" }],
    }]));
  });

  it("removes an unread solo task after its deadline without needing another host event", async () => {
    vi.useFakeTimers({ now: 2_000_000 });
    try {
      const pageInfo = { hasMore: false };
      const entries = [
        { agent: { id: "done", labels: {}, status: "idle", requiresAttention: true, attentionReason: "finished", updatedAt: new Date(200_000).toISOString() } },
        { agent: { id: "live", labels: {}, status: "running", updatedAt: new Date(1).toISOString() } },
      ];
      let activity!: () => DesktopPetActivity | undefined;
      await act(async () => {
        activity = renderOverlay({ omp: {
          hostId: "local", agents: { watch: async () => vi.fn(), list: async () => ({ entries, pageInfo }) },
          workspaces: { subscribe: () => vi.fn(), list: async () => ({ entries: [], pageInfo }) },
        } });
      });
      expect(activity()?.tasks.map(t => t.agentId)).toEqual(["done", "live"]);
      await act(async () => { await vi.advanceTimersByTimeAsync(100); });
      expect(activity()?.tasks.map(t => t.agentId)).toEqual(["live"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([false, true])("retires a completed team at its deadline without host events (early wake=%s)", async early => {
    vi.useFakeTimers({ now: 31_000 });
    try {
      const activity = await renderCompletedTeam(1_000);
      expect(activity()?.teams).toMatchObject([{ leadId: "lead", phase: "completed" }]);
      if (early) {
        // Timers advance by 1 ms while the wall clock returns the previous render's timestamp.
        vi.setSystemTime(30_999);
        await act(async () => { await vi.advanceTimersByTimeAsync(1); });
        expect(activity()?.teams).toMatchObject([{ leadId: "lead" }]);
      }
      await act(async () => { await vi.advanceTimersByTimeAsync(1); });
      expect(activity()?.teams).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits out a host clock skew longer than a platform timer without a rapid wake loop", async () => {
    vi.useFakeTimers({ now: 0 });
    try {
      const activity = await renderCompletedTeam(2_147_483_647);
      await act(async () => { await vi.advanceTimersToNextTimerAsync(); });
      expect(activity()?.teams).toMatchObject([{ leadId: "lead" }]);
      await act(async () => { await vi.advanceTimersToNextTimerAsync(); });
      expect(activity()?.teams).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("selects a single bubble style and preserves it across changes to size", async () => {
    const { storage } = fixture();
    await screen.findByRole("button", { name: "desktop.pets.selectPet Iris" });
    const capsule = screen.getByRole("button", { name: "毛玻璃胶囊" });
    expect(capsule.getAttribute("aria-pressed")).toBe("true");
    const subtitle = screen.getByRole("button", { name: "极简字幕条" });
    fireEvent.click(subtitle);
    await waitFor(() => expect(subtitle.getAttribute("aria-pressed")).toBe("true"));
    expect(capsule.getAttribute("aria-pressed")).toBe("false");
    const comic = screen.getByRole("button", { name: "漫画打字机" });
    fireEvent.click(comic);
    await waitFor(() => expect(comic.getAttribute("aria-pressed")).toBe("true"));
    expect(subtitle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "desktop.pets.sizes.small" }));
    await waitFor(() => expect(comic.hasAttribute("disabled")).toBe(false));
    expect((await storage.get()).values).toMatchObject({ bubbleStyle: "comic", size: "small" });
  });

  it("imports, selects and refreshes pets while disabled without host access or an overlay", async () => {
    const h = fixture();
    await screen.findByRole("button", { name: "desktop.pets.selectPet Iris" });
    fireEvent.click(screen.getByRole("button", { name: "desktop.pets.import" }));
    await screen.findByText("desktop.pets.imported");
    const custom = screen.getByRole("button", { name: "desktop.pets.selectPet Custom" });
    fireEvent.click(custom);
    await waitFor(() => expect(custom.getAttribute("aria-pressed")).toBe("true"));
    h.pets.pop();
    fireEvent.click(screen.getByRole("button", { name: "desktop.pets.refresh" }));
    await waitFor(() => expect(custom.isConnected).toBe(false));
    const size = screen.getByRole("button", { name: "desktop.pets.sizes.small" });
    fireEvent.click(size);
    await waitFor(() => expect(size.getAttribute("aria-pressed")).toBe("true"));
    expect(h.addOverlay).not.toHaveBeenCalled();
  });
  it("keeps worker skins independent from the lead and preserves stage settings", async () => {
    fixture();
    const skin = await screen.findByRole("button", { name: "装扮为 Iris" });
    expect(screen.queryByRole("switch", { name: "舞台快捷控队" })).toBeNull();
    const lock = screen.getByRole("switch", { name: "锁定位置" });
    const before = lock.getAttribute("aria-checked");
    fireEvent.click(lock);
    await waitFor(() => expect(lock.getAttribute("aria-checked")).toBe(String(before !== "true")));
    fireEvent.click(skin);
    await waitFor(() => expect(skin.getAttribute("aria-pressed")).toBe("true"));
    fireEvent.click(screen.getByRole("button", { name: "Worker 1" }));
    expect(skin.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(skin);
    await waitFor(() => expect(skin.getAttribute("aria-pressed")).toBe("true"));
    fireEvent.click(screen.getByRole("button", { name: "跟随预设" }));
    await waitFor(() => expect(skin.getAttribute("aria-pressed")).toBe("false"));
    fireEvent.click(screen.getByRole("button", { name: /负责人/ }));
    expect(skin.getAttribute("aria-pressed")).toBe("true");
    expect(lock.getAttribute("aria-checked")).toBe(String(before !== "true"));
  });
});
