import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import type { PluginSettingsPageProps } from "@omp-desktop/plugin";
import { useWallpaperController, useWallpaperSnapshot } from "./context.js";
import { WallpaperCandidateGrid, type WallpaperCandidateGridHandle } from "./wallpaper-candidate-grid.js";
import type { WallpaperGridAppearance } from "./wallpaper-candidate-cell.js";
import { parseRemoteWallpaperSource, type WallpaperConfiguration } from "./source.js";
import { WALLPAPER_STYLES } from "./styles.js";

const SOURCES = ["none", "file", "url"] as const;

const appearance: WallpaperGridAppearance = {
  gap: 12, nameGap: 6, fontSize: "inherit", fontFamily: "inherit", radius: 10, smallRadius: 6,
};

export function WallpaperSettings({ theme, layout, installation }: PluginSettingsPageProps) {
  const { t, i18n } = useTranslation();
  const text = (key: string, zh: string, en: string) => t(`settings.appearance.wallpaper.${key}`, {
    defaultValue: i18n?.language?.startsWith("zh") ? zh : en,
  });
  const controller = useWallpaperController();
  const state = useWallpaperSnapshot();
  const config = state.configuration;
  const [operationError, setOperationError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"adding" | "removing" | null>(null);
  const [managing, setManaging] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [rejections, setRejections] = useState<Array<{ path: string; message: string }>>([]);
  const [draftUrl, setDraftUrl] = useState(config.url ?? "");
  const [draftOpacity, setDraftOpacity] = useState<number | null>(null);
  const urlEditing = useRef(false);
  const savingUrl = useRef<{ url: string | null } | null>(null);
  const opacitySeq = useRef(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "image" | "video">("all");
  const items = useMemo(() => {
    const search = query.trim().toLowerCase();
    const all = state.library?.items ?? [];
    if (!search && filter === "all") return all;
    return all.filter(item => (filter === "all" || item.kind === filter) &&
      (item.name.toLowerCase().includes(search) || item.path.toLowerCase().includes(search)));
  }, [state.library, filter, query]);
  const latestOpacity = useRef<number | null>(null);
  const pendingSource = useRef<{ value: WallpaperConfiguration["source"] | null; count: number; seq: number }>({
    value: null, count: 0, seq: 0,
  });
  const mounted = useRef(true);
  const busyRef = useRef(false);
  const grid = useRef<WallpaperCandidateGridHandle>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [focusRequest, setFocusRequest] = useState<number | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; controller.previewOpacity(null); };
  }, [controller]);
  useEffect(() => {
    if (!urlEditing.current && (!savingUrl.current || savingUrl.current.url === config.url)) setDraftUrl(config.url ?? "");
  }, [config.url]);
  useEffect(() => {
    const members = new Set(state.library?.items.map(item => item.candidateId));
    setSelected(previous => new Set([...previous].filter(id => members.has(id))));
    if (state.library?.items.length === 0) { setQuery(""); setFilter("all"); }
  }, [state.library]);
  useLayoutEffect(() => {
    if (!confirming) return;
    if (!selected.size && !busy) { setConfirming(false); setFocusRequest(0); return; }
    cancelButton.current?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (!busyRef.current) setConfirming(false);
    };
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("keydown", escape, true);
      removeButton.current?.focus();
    };
  }, [confirming, selected.size, busy]);
  useEffect(() => {
    if (focusRequest === null || confirming || busy) return;
    const frame = requestAnimationFrame(() => {
      if (items.length) grid.current?.focusNearest(focusRequest);
      else if (searchInput.current) searchInput.current.focus();
      else addButton.current?.focus();
      setFocusRequest(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusRequest, confirming, busy, items]);
  const fail = useCallback((error: unknown) => {
    if (mounted.current) setOperationError(error instanceof Error ? error.message : String(error));
  }, []);
  const patch = useCallback(async (fields: Partial<WallpaperConfiguration>) => {
    setOperationError(null);
    const pending = pendingSource.current;
    if (fields.source !== undefined) {
      pending.value = fields.source;
      pending.count++;
      pending.seq++;
    }
    try {
      await controller.patch(fields);
      return true;
    } catch (error) {
      fail(error);
      return false;
    } finally {
      if (fields.source !== undefined && --pending.count === 0) pending.value = null;
    }
  }, [controller, fail]);
  const handleSourceChange = useCallback(async (source: WallpaperConfiguration["source"]) => {
    const pending = pendingSource.current;
    const activeTarget = pending.count > 0 ? pending.value : controller.getSnapshot().configuration.source;
    if (source === activeTarget) return;
    const save = patch({ source });
    const seq = pending.seq;
    if (!(await save) || source !== "file" || seq !== pending.seq) return;
    const saved = controller.getSnapshot().configuration;
    if (saved.source === "file" && saved.candidateId) grid.current?.refreshPreview(saved.candidateId);
  }, [patch, controller]);
  const handleApply = useCallback(async (candidateId: string) => {
    const retry = config.source === "file" && config.candidateId === candidateId;
    const save = patch({ source: "file", candidateId });
    const seq = pendingSource.current.seq;
    if (await save && seq === pendingSource.current.seq) {
      if (retry) controller.retry();
      grid.current?.refreshPreview(candidateId);
    }
  }, [config.source, config.candidateId, patch, controller]);
  const retryWallpaper = useCallback(() => {
    controller.retry();
    if (config.source === "file" && config.candidateId) grid.current?.refreshPreview(config.candidateId);
  }, [controller, config.source, config.candidateId]);
  const handleActivate = useCallback((id: string) => {
    if (busyRef.current) return;
    if (!managing) { void handleApply(id); return; }
    setSelected(previous => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }, [managing, handleApply]);
  const handleAdd = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true; setBusy("adding"); setOperationError(null); setResult(null); setRejections([]);
    try {
      const response = await controller.add({ title: t("settings.appearance.wallpaper.library.pickerTitle"),
        mediaLabel: t("settings.appearance.wallpaper.library.mediaFilter"), imageLabel: t("settings.appearance.wallpaper.library.imageFilter"),
        videoLabel: t("settings.appearance.wallpaper.library.videoFilter") });
      if (!mounted.current || response.cancelled) return;
      setResult(t("settings.appearance.wallpaper.library.addResult", { added: response.added.length, duplicates: response.duplicates.length, failed: response.rejected.length }));
      setRejections(response.rejected);
    } catch (error) { fail(error); }
    finally { busyRef.current = false; if (mounted.current) setBusy(null); }
  }, [controller, t, fail]);
  const handleRemove = useCallback(async () => {
    if (busyRef.current || !selected.size) return;
    const nearest = items.findIndex(item => selected.has(item.candidateId));
    busyRef.current = true; setBusy("removing"); setOperationError(null);
    try {
      const response = await controller.remove([...selected]);
      if (!mounted.current) return;
      setSelected(new Set()); setConfirming(false); setRejections([]);
      setResult(t("settings.appearance.wallpaper.library.removed", { count: response.removedCandidateIds.length }));
      setFocusRequest(Math.max(0, nearest));
    } catch (error) { fail(error); }
    finally { busyRef.current = false; if (mounted.current) setBusy(null); }
  }, [selected, items, controller, t, fail]);
  const commitOpacity = useCallback(() => {
    const value = latestOpacity.current;
    if (value === null) return;
    latestOpacity.current = null;
    const seq = ++opacitySeq.current;
    void patch({ opacity: value }).finally(() => {
      if (mounted.current && seq === opacitySeq.current && latestOpacity.current === null) {
        setDraftOpacity(null);
        controller.previewOpacity(null);
      }
    });
  }, [patch, controller]);
  const percent = Math.round((draftOpacity ?? config.opacity) * 100);
  const draftMedia = parseRemoteWallpaperSource(draftUrl);
  const invalidUrl = !!draftUrl.trim() && !draftMedia;
  const commitUrl = async () => {
    const url = draftUrl.trim() || null;
    const previous = savingUrl.current ? savingUrl.current.url : controller.getSnapshot().configuration.url;
    if (invalidUrl || state.loading || url === previous) return;
    const request = { url };
    savingUrl.current = request;
    try { await patch(request); }
    finally { if (savingUrl.current === request) savingUrl.current = null; }
  };
  const colors = theme.colors;
  const rootStyle = {
    "--wp-surface": colors.surface0, "--wp-fg": colors.foreground, "--wp-muted": colors.foregroundMuted,
    "--wp-accent": colors.accent, "--wp-accent-fg": colors.accentForeground, "--wp-danger": colors.statusDanger,
  } as CSSProperties;
  const current = config.source === "file" ? state.library?.items.find(item => item.candidateId === config.candidateId) : null;
  const error = operationError ?? state.error ?? state.cleanupError;
  const remote = config.source === "url" ? parseRemoteWallpaperSource(config.url) : null;
  const kind = remote?.kind ?? current?.kind;
  const applied = !!kind && installation.enabled && state.selected === true && state.loadStatus === "ready";
  const providerUnselected = installation.enabled && state.selected === false && !!kind &&
    !state.loading && !state.error && state.loadStatus !== "error" && (!!remote || !state.libraryError);
  const failed = state.loadStatus === "error" || !!state.error || (config.source === "file" && !!state.libraryError);
  const status = !installation.enabled ? text("status.disabled", "插件已停用", "Plugin disabled")
    : state.loading ? text("status.loading", "加载中", "Loading")
    : failed ? text("status.failed", "加载失败", "Load failed")
    : !kind ? text("status.none", "未启用壁纸", "No wallpaper")
    : providerUnselected ? text("status.unselected", "未设为背景提供者", "Not selected as background provider")
    : applied ? text("status.ready", "已生效", "Applied") : text("status.loading", "加载中", "Loading");
  if (layout.platform !== "web") return <p role="alert">{t("settings.appearance.wallpaper.library.previewUnavailable")}</p>;
  return <section className="wp-root" style={rootStyle} aria-label={t("settings.appearance.wallpaper.title")} data-testid="wallpaper-settings">
    <style>{WALLPAPER_STYLES}</style>
    <div className="wp-card wp-summary">
      <div className="wp-stack" data-testid="wallpaper-current-summary" aria-live="polite">
        <div className="wp-row">
          <strong>{applied ? text("current", "当前生效", "Current background")
            : kind ? text("configured", "已选定（尚未生效）", "Configured (not active)") : t("settings.appearance.wallpaper.title")}</strong>
          <span className={`wp-badge ${applied ? "wp-primary" : failed ? "wp-danger" : ""}`}>{status}</span>
        </div>
        <div className="wp-actions">
          {kind && <span className="wp-badge">{t(`settings.appearance.wallpaper.library.${kind}`)}</span>}
          <span className="wp-value">{remote ? config.url : current ? current.name : config.source === "url"
            ? text("url.missing", "未配置有效链接", "No valid URL") : t("settings.appearance.wallpaper.library.theme")}</span>
        </div>
        {current && <small>{current.path}</small>}
      </div>
      {providerUnselected && <div className="wp-notice" role="status" data-testid="wallpaper-provider-unselected">
        <p>{text("providerHint", "配置已保存。请点击上方的「设为当前背景」，或在「外观 → 背景提供者」中选择壁纸插件。",
          "Settings saved. Choose Set as current background above or select Wallpaper under Appearance → Background provider.")}</p>
        <button type="button" onClick={retryWallpaper}>{t("settings.appearance.wallpaper.library.retry")}</button>
      </div>}
      {installation.enabled && state.loadStatus === "error" && <div className="wp-notice wp-danger" role="alert">
        <p>{t("settings.appearance.wallpaper.loadError")} {state.loadError}</p>
        <button type="button" onClick={retryWallpaper}>{t("settings.appearance.wallpaper.library.retry")}</button>
      </div>}
      {error && !confirming && <div className="wp-notice wp-danger" role="alert">
        <p>{t("settings.appearance.wallpaper.library.operationError", { message: error })}</p>
        {state.error && <button type="button" onClick={() => { setOperationError(null); void controller.reloadConfiguration(); }}>{t("settings.appearance.wallpaper.library.retry")}</button>}
      </div>}
    </div>
    <div className="wp-card">
      <h3>{text("display", "显示设置", "Display settings")}</h3>
      <div className="wp-row">
      <span id="wallpaper-source-label">{t("settings.appearance.wallpaper.source.label")}</span>
      <div className="wp-segments" role="radiogroup" aria-labelledby="wallpaper-source-label" data-testid="wallpaper-source-group">
        {SOURCES.map((source, index) => {
          const active = config.source === source;
          return <button key={source} type="button" role="radio" aria-checked={active} tabIndex={active ? 0 : -1}
            data-source={source} data-testid={`wallpaper-source-${source}`} disabled={state.loading}
            onClick={() => void handleSourceChange(source)}
            onKeyDown={event => {
              if (event.altKey || event.ctrlKey || event.metaKey) return;
              let next: number;
              switch (event.key) {
                case "ArrowLeft": case "ArrowUp": next = (index + SOURCES.length - 1) % SOURCES.length; break;
                case "ArrowRight": case "ArrowDown": next = (index + 1) % SOURCES.length; break;
                case "Home": next = 0; break;
                case "End": next = SOURCES.length - 1; break;
                default: return;
              }
              event.preventDefault();
              event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
              void handleSourceChange(SOURCES[next]);
            }}>{t(`settings.appearance.wallpaper.source.${source}`)}</button>;
        })}
      </div>
    </div>
      {config.source === "url" && <div className="wp-stack">
        <div className="wp-actions">
          <label htmlFor="wallpaper-url">{t("settings.appearance.wallpaper.url.label")}</label>
          {draftMedia && <span className="wp-badge">{t(`settings.appearance.wallpaper.library.${draftMedia.kind}`)}</span>}
        </div>
        <div className="wp-actions">
          <input id="wallpaper-url" type="url" value={draftUrl} data-testid="wallpaper-url-input" disabled={state.loading}
            placeholder="https://" aria-invalid={invalidUrl} aria-describedby="wallpaper-url-hint"
            onFocus={() => { urlEditing.current = true; }} onChange={event => setDraftUrl(event.currentTarget.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); void commitUrl(); }
            }}
            onBlur={() => { urlEditing.current = false; void commitUrl(); }} />
          <button className="wp-primary" type="button" data-testid="wallpaper-url-apply" disabled={state.loading || invalidUrl}
            onClick={() => void commitUrl()}>{text("url.apply", "应用", "Apply")}</button>
        </div>
        <small id="wallpaper-url-hint" role={invalidUrl ? "alert" : undefined}>{invalidUrl
          ? text("url.invalid", "请输入有效的 HTTP 或 HTTPS 链接。", "Enter a valid HTTP or HTTPS URL.")
          : t("settings.appearance.wallpaper.url.hint")}</small>
      </div>}
      <div className="wp-stack wp-opacity">
        <div className="wp-row">
          <label htmlFor="wallpaper-opacity">{t("settings.appearance.wallpaper.opacity.label")}</label>
          <output htmlFor="wallpaper-opacity">{percent}%</output>
        </div>
        <input id="wallpaper-opacity" type="range" min={0} max={100} step={1} disabled={state.loading} value={percent}
          style={{ "--wp-fill": `${percent}%` } as CSSProperties}
          onChange={event => { const opacity = event.currentTarget.valueAsNumber / 100; latestOpacity.current = opacity; setDraftOpacity(opacity); controller.previewOpacity(opacity); }}
          onPointerUp={commitOpacity} onKeyUp={commitOpacity} onBlur={commitOpacity} />
        <div className="wp-row">
          <small>{t("settings.appearance.wallpaper.opacity.hint")}</small>
          <div className="wp-actions wp-chips">
            {[0, 50, 85, 100].map(value => <button key={value} type="button" disabled={state.loading}
              data-testid={`wallpaper-opacity-preset-${value}`} aria-pressed={percent === value}
              onClick={() => { latestOpacity.current = value / 100; commitOpacity(); }}>{value}%</button>)}
          </div>
        </div>
      </div>
    </div>
    <div className="wp-card" data-testid="wallpaper-library">
      <div className="wp-row">
        <h3>{t("settings.appearance.wallpaper.library.title")} <span className="wp-badge">{state.library?.items.length ?? 0}</span></h3>
        <div className="wp-actions">
          <button type="button" className="wp-primary" ref={addButton} data-testid="wallpaper-add-files" disabled={!!busy || confirming || state.loading || !!state.libraryError} onClick={() => void handleAdd()}>{t(`settings.appearance.wallpaper.library.${busy === "adding" ? "adding" : "add"}`)}</button>
          <button type="button" data-testid="wallpaper-manage" disabled={!!busy || confirming || (!managing && !state.library?.items.length)} onClick={() => { setManaging(value => !value); setSelected(new Set()); }}>{t(`settings.appearance.wallpaper.library.${managing ? "done" : "manage"}`)}</button>
          {managing && <>
            <button type="button" ref={removeButton} className="wp-danger" data-testid="wallpaper-remove-selected" disabled={!!busy || !selected.size} onClick={() => { setOperationError(null); setConfirming(true); }}>{t("settings.appearance.wallpaper.library.remove", { count: selected.size })}</button>
            <button type="button" disabled={!!busy || confirming || !selected.size} onClick={() => setSelected(new Set())}>{text("clearSelection", "清空选择", "Clear selection")}</button>
          </>}
        </div>
      </div>
      {confirming && <div className="wp-stack wp-confirm" role="alertdialog" aria-labelledby="wp-remove-title" aria-describedby="wp-remove-body" data-testid="wallpaper-remove-confirm">
        <h3 id="wp-remove-title">{t("settings.appearance.wallpaper.library.removeTitle", { count: selected.size })}</h3>
        <p id="wp-remove-body">{t("settings.appearance.wallpaper.library.removeMessage")}</p>
        {error && <p role="alert">{error}</p>}
        <div className="wp-actions">
          <button type="button" ref={cancelButton} disabled={!!busy} onClick={() => setConfirming(false)}>{t("settings.appearance.wallpaper.library.cancel")}</button>
          <button type="button" className="wp-danger" data-testid="wallpaper-confirm-remove" disabled={!!busy} onClick={() => void handleRemove()}>{t("settings.appearance.wallpaper.library.confirmRemove")}</button>
        </div>
      </div>}
      {state.libraryError && <div className="wp-notice" role="alert"><p>{t("settings.appearance.wallpaper.library.loadError")} {state.libraryError}</p><button type="button" onClick={() => void controller.reloadLibrary()}>{t("settings.appearance.wallpaper.library.retry")}</button></div>}
      {result && <p aria-live="polite" data-testid="wallpaper-batch-result">{result}</p>}
      {!!rejections.length && <div className="wp-rejections">{rejections.map((failure, index) => <p key={`${failure.path}:${index}`}>{failure.path}: {failure.message}</p>)}</div>}
      {!state.libraryError && state.library?.items.length === 0 && <p className="wp-empty" data-testid="wallpaper-library-empty">{t("settings.appearance.wallpaper.library.empty")}</p>}
      {!!state.library?.items.length && <>
        <div className="wp-actions">
          <input type="text" ref={searchInput} data-testid="wallpaper-search-input" value={query}
            aria-label={text("search", "搜索文件名或路径", "Search name or path")} placeholder={text("search", "搜索文件名或路径", "Search name or path")}
            onChange={event => setQuery(event.currentTarget.value)} />
          {query && <button type="button" aria-label={text("clearSearch", "清空搜索", "Clear search")} onClick={() => { setQuery(""); searchInput.current?.focus(); }}>×</button>}
          <div className="wp-actions wp-chips">
            {(["all", "image", "video"] as const).map(value => <button type="button" key={value} data-testid={`wallpaper-filter-${value}`}
              aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === "all" ? text("all", "全部", "All") : t(`settings.appearance.wallpaper.library.${value}`)}</button>)}
          </div>
        </div>
        {items.length ? <WallpaperCandidateGrid ref={grid} items={items} currentId={current?.candidateId ?? null}
          appliedId={applied && current ? current.candidateId : null} managing={managing} selectedIds={selected}
          disabled={!!busy || confirming} onActivate={handleActivate} onEmptyFocus={() => addButton.current?.focus()} appearance={appearance} />
          : <div className="wp-empty">
            <p>{text("noMatches", "没有符合筛选条件的壁纸", "No matching wallpapers")}</p>
            <button type="button" data-testid="wallpaper-clear-filters" onClick={() => { setQuery(""); setFilter("all"); searchInput.current?.focus(); }}>{text("clearFilters", "清除筛选", "Clear filters")}</button>
          </div>}
      </>}
    </div>
  </section>;
}
