import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image, Pressable, Text, View, StyleSheet } from "react-native";
import { useUnistyles } from "react-native-unistyles";
import type { PluginClientContext, PluginSettingsPageProps, PluginStorageSnapshot } from "@omp-desktop/plugin";
import { DEFAULT_PET_CONFIG, PET_BUBBLE_STYLES, PetConfigSchema } from "./config.js";
import { resolvePetTheme } from "./activity.js";
import { useTranslation } from "react-i18next";
import { PetHostActivityDirectory, usePetHosts } from "./client-host.js";
import type { PetConnectedHost, PetHostActivity } from "./client-host.js";
import { deriveDesktopPetTasks, DORMANT_TASK_MS } from "./model.js";
import { deriveDesktopPetTeams, nextTeamRetentionDelayMs } from "./team-model.js";
import { BUILT_IN_ROSTER_PRESETS, PERSONA_DEFINITIONS } from "./presets.js";
import { startPetCommandPoller } from "./client-commands.js";
import { petActivityRpc, petImportRpc, petListRpc } from "./rpc.js";
import type { DesktopPetActivity, DesktopPetSettings, PetDescriptor, PetSize } from "./types.js";
export default function setup(ctx: PluginClientContext) {
  const Settings = (props: PluginSettingsPageProps) => <DesktopPetSettingsPage {...props} context={ctx} />;
  ctx.addSettingsPage({ id: "settings", title: "Desktop pet", icon: "paw-print", Component: Settings });
  if (ctx.mode === "active") ctx.addOverlay({ id: "pet", Component: () => <DesktopPetActivitySync context={ctx} /> });
}
function usePetConfiguration(ctx: PluginClientContext) {
  const [snapshot, setSnapshot] = useState<PluginStorageSnapshot<DesktopPetSettings>>({ revision: -1, values: DEFAULT_PET_CONFIG });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const current = useRef(snapshot);
  current.current = snapshot;
  useEffect(() => {
    let disposed = false;
    const load = async () => {
      const raw = await ctx.storage.get();
      const next = { revision: raw.revision, values: PetConfigSchema.parse(raw.values) };
      if (!disposed && next.revision >= current.current.revision) { current.current = next; setSnapshot(next); setError(null); }
    };
    const reportError = (error: unknown) => { if (!disposed) setError(`${t("desktop.settings.loadFailed")} ${error instanceof Error ? error.message : String(error)}`); };
    const remove = ctx.native.subscribe("plugins:changed", () => { void load().catch(reportError); });
    void load().catch(reportError).finally(() => { if (!disposed) setLoading(false); });
    return () => { disposed = true; void remove(); };
  }, [ctx, t]);
  const patch = async (values: Partial<DesktopPetSettings>) => {
    setSaving(true);
    try { const raw = await ctx.storage.patch(values, current.current.revision); const next = { revision: raw.revision, values: PetConfigSchema.parse(raw.values) }; current.current = next; setSnapshot(next); setError(null); }
    catch (error) { setError(`${t("desktop.settings.saveFailed")} ${error instanceof Error ? error.message : String(error)}`); }
    finally { setSaving(false); }
  };
  return { config: snapshot.values, loading: loading || snapshot.revision < 0, saving, patch, error };
}
function DesktopPetSettingsPage({ context: ctx, theme }: PluginSettingsPageProps & { context: PluginClientContext }) {
  const { t } = useTranslation();
  const { config, loading, saving, patch, error } = usePetConfiguration(ctx);
  const [message, setMessage] = useState<string | null>(null);
  const [pets, setPets] = useState<PetDescriptor[]>([]);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const refresh = async () => { setBusy(true); try { setPets(await ctx.rpc(petListRpc, {})); setLoadError(null); } catch (error) { setLoadError(error instanceof Error ? error.message : String(error)); } finally { setBusy(false); } };
  useEffect(() => { void refresh(); }, [ctx]);
  const disabled = loading || saving || busy;
  const importPet = async () => {
    setBusy(true);
    try {
      const directory = await ctx.native.invoke<string | null>("dialog.open", { title: t("desktop.pets.importTitle"), directory: true, multiple: false });
      if (!directory) return;
      await ctx.rpc(petImportRpc, { directory });
      setPets(await ctx.rpc(petListRpc, {}));
      setMessage(t("desktop.pets.imported"));
    } catch (error) { setLoadError(t("desktop.pets.importFailed", { message: error instanceof Error ? error.message : String(error) })); }
    finally { setBusy(false); }
  };
  return <View style={[styles.page, { backgroundColor: theme.colors.surface0 }]}>
    <View style={styles.row}><Text style={[styles.title, { color: theme.colors.foreground }]}>{t("desktop.pets.size")}</Text><View style={styles.actions}>{(["small", "medium", "large"] as PetSize[]).map((size) => <Action key={size} title={t(`desktop.pets.sizes.${size}`)} selected={config.size === size} disabled={disabled} onPress={() => { void patch({ size }); }} color={theme.colors.foreground} accent={theme.colors.accent} />)}</View></View>
    <View style={styles.row}>
      <Text style={[styles.title, { color: theme.colors.foreground }]}>气泡风格</Text>
      <View style={styles.actions}>{PET_BUBBLE_STYLES.map(([bubbleStyle, title]) =>
        <Action key={bubbleStyle} title={title} selected={config.bubbleStyle === bubbleStyle} disabled={disabled}
          onPress={() => { void patch({ bubbleStyle }); }} color={theme.colors.foreground} accent={theme.colors.accent} />
      )}</View>
    </View>
    {error || loadError ? <Text accessibilityRole="alert" style={{ color: theme.colors.statusDanger }}>{error ?? loadError}</Text> : null}
    {message ? <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.foreground }}>{message}</Text> : null}
    <View style={styles.gallery}>{pets.map((pet) => <Pressable key={pet.id} disabled={disabled} onPress={() => { void patch({ selectedId: pet.id }); }} accessibilityRole="button" accessibilityLabel={t("desktop.pets.selectPet", { name: pet.name })} accessibilityState={{ selected: config.selectedId === pet.id, disabled }} style={[styles.petCard, { borderColor: config.selectedId === pet.id ? theme.colors.accent : theme.colors.foregroundMuted }]}>
      <Image source={{ uri: pet.previewUrl }} resizeMode="contain" accessibilityIgnoresInvertColors style={styles.preview} />
      <Text style={[styles.title, { color: theme.colors.foreground }]}>{pet.name}</Text><Text numberOfLines={2} style={{ color: theme.colors.foregroundMuted }}>{pet.description}</Text><Text style={{ color: theme.colors.foregroundMuted }}>{t(config.selectedId === pet.id ? "desktop.pets.selected" : pet.builtIn ? "desktop.pets.builtIn" : "desktop.pets.custom")}</Text>
    </Pressable>)}</View>
    <View style={styles.actions}><Action title={t(busy ? "desktop.pets.importing" : "desktop.pets.import")} disabled={disabled} onPress={() => { void importPet(); }} color={theme.colors.foreground} accent={theme.colors.accent} /><Action title={t("desktop.pets.refresh")} disabled={disabled} onPress={() => { void refresh(); }} color={theme.colors.foreground} accent={theme.colors.accent} /></View>
    <TeamStageSettings theme={theme} config={config} pets={pets} disabled={disabled} patch={patch} />
  </View>;
}
function Action({ title, selected = false, disabled, onPress, color, accent }: { title: string; selected?: boolean; disabled: boolean; onPress(): void; color: string; accent: string }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress} style={[styles.button, { borderColor: selected ? accent : color, opacity: disabled ? 0.45 : 1 }]}><Text style={{ color: selected ? accent : color }}>{title}</Text></Pressable>;
}
const SKIN_ROLES = [
  ["lead", `${PERSONA_DEFINITIONS.iris.displayName} (负责人)`],
  ["reviewer", `${PERSONA_DEFINITIONS.reviewer.displayName} (审查员)`],
  ["claude", PERSONA_DEFINITIONS.claude.displayName], ["codex", PERSONA_DEFINITIONS.codex.displayName],
  ["gemini", PERSONA_DEFINITIONS.gemini.displayName],
  ["deepseek", PERSONA_DEFINITIONS.deepseek.displayName],
  [0, "Worker 1"], [1, "Worker 2"], [2, "Worker 3"], [3, "Worker 4"],
] as const;
type SkinRole = typeof SKIN_ROLES[number][0];

function TeamStageSettings({ theme, config, pets, disabled, patch }: {
  theme: PluginSettingsPageProps["theme"];
  config: DesktopPetSettings;
  pets: readonly PetDescriptor[];
  disabled: boolean;
  patch(values: Partial<DesktopPetSettings>): Promise<void>;
}) {
  const { t } = useTranslation();
  const [role, setRole] = useState<SkinRole>("lead");
  const { foreground, foregroundMuted, accent, accentForeground } = theme.colors;
  const action = { color: foreground, accent, disabled };
  const skins = config.roleSkins;
  const skin = typeof role === "number" ? skins.workerSlots?.[role] : skins[role];
  const assign = (id?: string) => {
    const roleSkins = { ...skins };
    if (typeof role === "number") {
      const slots = { ...skins.workerSlots };
      if (id) slots[role] = id;
      else delete slots[role];
      roleSkins.workerSlots = slots;
    } else if (id) roleSkins[role] = id;
    else delete roleSkins[role];
    void patch({ roleSkins });
  };
  const toggle = (label: string, checked: boolean, values: Partial<DesktopPetSettings>) =>
    <Pressable key={label} accessibilityRole="switch" accessibilityLabel={label}
      accessibilityState={{ checked, disabled }} disabled={disabled} onPress={() => { void patch(values); }}
      style={[teamStyles.toggle, { opacity: disabled ? 0.45 : 1 }]}>
      <Text style={{ color: foreground }}>{label}</Text>
      <View style={[teamStyles.indicator, { backgroundColor: checked ? accent : foregroundMuted }]}>
        <Text style={{ color: checked ? accentForeground : theme.colors.surface0 }}>{checked ? "开" : "关"}</Text>
      </View>
    </Pressable>;
  return <View style={teamStyles.section}>
    <Text accessibilityRole="header" style={[styles.title, { color: foreground }]}>团队舞台与默认编队</Text>
    <View style={styles.actions}>{BUILT_IN_ROSTER_PRESETS.map((preset) => {
      const selected = preset.id === config.rosterPreset;
      const title = t(preset.titleKey, { defaultValue: preset.defaultTitle });
      return <Pressable key={preset.id} accessibilityRole="button" accessibilityLabel={title}
        accessibilityState={{ selected, disabled }} disabled={disabled}
        onPress={() => { void patch({ rosterPreset: preset.id }); }}
        style={[teamStyles.preset, { borderColor: selected ? accent : foregroundMuted, opacity: disabled ? 0.45 : 1 }]}>
        <Text style={[styles.title, { color: selected ? accent : foreground }]}>{title}</Text>
        <Text style={{ color: foregroundMuted }}>{preset.defaultDescription}</Text>
      </Pressable>;
    })}</View>
    <View style={styles.actions}>
      <Action {...action} title="自动随团队展开" selected={config.teamStageMode === "auto"} onPress={() => { void patch({ teamStageMode: "auto" }); }} />
      <Action {...action} title="始终单宠紧凑" selected={config.teamStageMode === "compact"} onPress={() => { void patch({ teamStageMode: "compact" }); }} />
    </View>
    <View style={styles.actions}>
      {toggle("始终置顶", config.alwaysOnTop, { alwaysOnTop: !config.alwaysOnTop })}
      {toggle("锁定位置", config.positionLocked, { positionLocked: !config.positionLocked })}
      {toggle("空白区穿透", config.clickThroughEmpty, { clickThroughEmpty: !config.clickThroughEmpty })}
      {toggle("派工与协作连线", config.showTeamLinks, { showTeamLinks: !config.showTeamLinks })}
      {toggle("协作消息气泡", config.showTeamMessages, { showTeamMessages: !config.showTeamMessages })}
      {toggle("内联一键审批", config.showInlineApprovals, { showInlineApprovals: !config.showInlineApprovals })}
    </View>
    <Text style={[styles.title, { color: foreground }]}>角色装扮</Text>
    <Text style={{ color: foregroundMuted }}>先选角色，再选宠物。Worker 槽位优先于模型装扮；「一群小Iris」不使用模型装扮。</Text>
    <View style={styles.actions}>{SKIN_ROLES.map(([id, title]) =>
      <Action key={id} {...action} title={title} selected={role === id} onPress={() => setRole(id)} />
    )}</View>
    <View style={styles.actions}>
      <Action {...action} title="跟随预设" selected={!skin} onPress={() => assign()} />
      {pets.map((pet) => <Pressable key={pet.id} accessibilityRole="button" accessibilityLabel={`装扮为 ${pet.name}`}
        accessibilityState={{ selected: pet.id === skin, disabled }} disabled={disabled} onPress={() => assign(pet.id)}
        style={[styles.button, teamStyles.skin, { borderColor: pet.id === skin ? accent : foregroundMuted, opacity: disabled ? 0.45 : 1 }]}>
        <Image source={{ uri: pet.previewUrl }} resizeMode="contain" accessibilityIgnoresInvertColors style={teamStyles.icon} />
        <Text numberOfLines={1} style={{ color: pet.id === skin ? accent : foreground, flexShrink: 1 }}>{pet.name}</Text>
      </Pressable>)}
    </View>
    {skin && !pets.some((pet) => pet.id === skin) ? <Text style={{ color: foregroundMuted }}>未安装：{skin}</Text> : null}
    {toggle("自定义编队自动轮换 Worker 装扮", skins.autoRotateWorkers !== false, { roleSkins: { ...skins, autoRotateWorkers: skins.autoRotateWorkers === false } })}
  </View>;
}
const teamStyles = StyleSheet.create({
  section: { gap: 10, paddingTop: 16 },
  preset: { flexGrow: 1, flexBasis: 190, borderWidth: 1, borderRadius: 10, padding: 12, gap: 6 },
  toggle: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 36, paddingRight: 12 },
  indicator: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 2 },
  skin: { flexDirection: "row", alignItems: "center", maxWidth: 192, gap: 6 },
  icon: { width: 28, height: 28 },
});
function DesktopPetActivitySync({ context: ctx }: { context: PluginClientContext }) {
  const { t } = useTranslation();
  const { theme, rt } = useUnistyles();
  const hosts = usePetHosts(ctx);
  const canControl = ctx.installation.grantedCapabilities.includes("agents.prompt");
  const canApprove = ctx.installation.grantedCapabilities.includes("agents.permissions");
  const activeHosts = useRef(hosts);
  useEffect(() => { activeHosts.current = hosts; }, [hosts]);
  const [snapshot, setSnapshot] = useState<readonly PetHostActivity[]>([]);
  const [retentionTick, setRetentionTick] = useState(0);
  const [senderId, setSenderId] = useState<number | null>(null);
  const directories = useRef(new Map<string, { connection: PetConnectedHost["connection"]; directory: PetHostActivityDirectory }>());
  const connectionKey = useRef(0);
  const revalidations = useRef(new Map<string, string>());
  const reportError = useCallback((error: unknown) => { if (!ctx.signal.aborted) console.error(t("desktop.pets.activityFailed"), error); }, [ctx, t]);
  useEffect(() => {
    let disposed = false;
    void ctx.native.invoke<{ senderId: number }>("client.identity").then(({ senderId }) => { if (!disposed) setSenderId(senderId); }).catch(reportError);
    return () => { disposed = true; };
  }, [ctx, reportError]);
  useEffect(() => {
    if (senderId === null || (!canControl && !canApprove)) return;
    return startPetCommandPoller({ ctx, senderId, getHosts: () => activeHosts.current, onError: reportError });
  }, [ctx, senderId, canControl, canApprove, reportError]);
  useEffect(() => {
    const publish = () => { if (!ctx.signal.aborted) setSnapshot([...directories.current.values()].map(({ directory }) => directory.snapshot())); };
    for (const [id, entry] of directories.current) {
      if (!hosts.some((host) => host.id === id && host.connection === entry.connection)) { entry.directory.dispose(); directories.current.delete(id); }
    }
    for (const host of hosts) {
      if (directories.current.has(host.id)) continue;
      const directory = new PetHostActivityDirectory(host.connection.omp, String(++connectionKey.current), publish);
      directories.current.set(host.id, { connection: host.connection, directory });
      void directory.start().catch(reportError);
    }
    publish();
  }, [ctx, hosts, reportError]);
  useEffect(() => () => { for (const { directory } of directories.current.values()) directory.dispose(); directories.current.clear(); }, [ctx]);
  const { colors, fontFamily: fonts } = theme as { colors?: Record<string, unknown>; fontFamily?: { ui?: string } };
  const fontFamily = fonts?.ui ?? "Segoe UI";
  const themeName = rt?.themeName;
  const palette = useMemo(() => resolvePetTheme(colors, themeName), [colors, themeName]);
  const now = useMemo(() => Date.now(), [snapshot, retentionTick]);
  const activity = useMemo<DesktopPetActivity>(() => {
    const serverIds = new Set(snapshot.map(({ serverId }) => serverId));
    const untitledLabel = t("desktop.pets.untitledTask");
    const tasks = snapshot.flatMap((host) => deriveDesktopPetTasks(host.agents, serverIds, untitledLabel, host.serverId, host.resolveAgentLabel, now));
    const teams = snapshot.flatMap((host) => deriveDesktopPetTeams({
      serverId: host.serverId, agents: host.agents, teamViews: host.teamViews, teamActivities: host.teamActivities,
      resolveLabel: host.resolveAgentLabel, untitledLabel, canControl, canApprove, now,
    }));
    const revisions = Object.fromEntries(snapshot.map((host) => [host.serverId, host.revision]));
    return { tasks, teams, revisions, connected: snapshot.length > 0, serverIds: [...serverIds], fontFamily, theme: palette, labels: { idle: t("desktop.pets.activity.idle"), offline: t("desktop.pets.activity.offline"), running: t("desktop.pets.activity.running"), needs_input: t("desktop.pets.activity.needsInput"), ready: t("desktop.pets.activity.ready"), blocked: t("desktop.pets.activity.blocked"), openApp: t("desktop.pets.activity.openApp"), openTask: t("desktop.pets.activity.openTask"), hide: t("desktop.pets.activity.hide"), resetPosition: t("desktop.pets.activity.resetPosition"), taskCount: t("desktop.pets.activity.taskCount") } };
  }, [snapshot, now, fontFamily, palette, t, canControl, canApprove]);
  useEffect(() => {
    let next = Infinity;
    for (const { agents, teamViews } of snapshot) {
      const delay = nextTeamRetentionDelayMs({ agents, teamViews, now });
      if (delay !== null) next = Math.min(next, now + delay);
    }
    for (const task of activity.tasks) {
      if (task.status === "ready" || task.status === "blocked") {
        next = Math.min(next, task.updatedAt + DORMANT_TASK_MS + 1);
      }
    }
    if (!Number.isFinite(next)) return;
    // Re-arm even if the timer woke before the wall clock advanced.
    const delay = Math.min(2_147_483_647, Math.max(1, next - Date.now()));
    const timer = setTimeout(() => setRetentionTick((n) => n + 1), delay);
    return () => clearTimeout(timer);
  }, [snapshot, now, activity.tasks, retentionTick]);
  useEffect(() => {
    if (senderId === null) return;
    let disposed = false;
    void ctx.rpc(petActivityRpc, { senderId, activity }).then(async ({ revalidate }) => {
      for (const { serverId, generation } of revalidate) {
        if (disposed || ctx.signal.aborted) return;
        const entry = directories.current.get(serverId);
        if (!entry) continue;
        const fingerprint = JSON.stringify([generation, activity.revisions[serverId], entry.directory.connectionKey]);
        if (revalidations.current.get(serverId) === fingerprint) continue;
        revalidations.current.set(serverId, fingerprint);
        await entry.directory.refresh(generation);
      }
    }).catch((error) => { if (!disposed) reportError(error); });
    return () => { disposed = true; };
  }, [activity, ctx, senderId, reportError]);
  return null;
}
const styles = StyleSheet.create({ page: { padding: 16, gap: 16 }, row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }, title: { fontSize: 15, fontWeight: "600" }, actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 }, button: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 }, gallery: { flexDirection: "row", flexWrap: "wrap", gap: 12 }, petCard: { width: 168, padding: 12, borderWidth: 1, borderRadius: 10, gap: 6 }, preview: { width: "100%", height: 96 } });
