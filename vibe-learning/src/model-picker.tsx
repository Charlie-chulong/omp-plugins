import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { OmpProviderSnapshotResult } from "@omp-desktop/client";
import type { PluginClientContext } from "@omp-desktop/plugin";

export interface ModelChoice { id: string; label: string }
type Model = NonNullable<OmpProviderSnapshotResult["entries"][number]["models"]>[number];
type Catalog = { state: "idle" | "loading" } | { state: "error"; message: string } | { state: "ready"; models: Model[] };

const providerLabel = (model: Model) => {
  const name = model.metadata?.providerName;
  return typeof name === "string" && name.trim() ? name.trim() : model.id.split("/", 1)[0];
};

export function ModelPicker({ ctx, directory, value, disabled, onChange }: {
  ctx: PluginClientContext;
  directory: string | null;
  value: ModelChoice | null;
  disabled: boolean;
  onChange: (model: ModelChoice | null) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [catalog, setCatalog] = useState<Catalog>({ state: "idle" });
  const [query, setQuery] = useState("");
  const [request, setRequest] = useState(0);

  useEffect(() => {
    if (!request || !directory) return;
    let current = true;
    setCatalog({ state: "loading" });
    void (async () => {
      try {
        const providers = ctx.omp.providers;
        if (request > 1) await providers.refresh({ cwd: directory, providers: ["omp"] });
        const result = await providers.waitForReady({ cwd: directory });
        const entry = result.entries.find((provider) => provider.provider === "omp");
        if (!entry?.enabled) throw new Error("本机 Desktop 没有启用 OMP 模型。");
        if (entry.status !== "ready") throw new Error(entry.error ?? "本机 Desktop 模型目录不可用。");
        const models = [...new Map((entry.models ?? []).filter((model) => model.isSelectable !== false).map((model) => [model.id, model])).values()];
        if (current && !ctx.signal.aborted) setCatalog({ state: "ready", models });
      } catch (error) {
        if (current && !ctx.signal.aborted) setCatalog({ state: "error", message: error instanceof Error ? error.message : String(error) });
      }
    })();
    return () => { current = false; };
  }, [ctx, directory, request]);

  useEffect(() => {
    if (disabled && popup.current?.matches(":popover-open")) popup.current.hidePopover();
  }, [disabled]);

  const models = catalog.state === "ready" ? catalog.models : [];
  const defaultModel = models.find((model) => model.isDefault);
  const label = value?.label ?? defaultModel?.label ?? "Desktop 默认模型";
  const needle = query.trim().toLowerCase();
  const visible = needle ? models.filter((model) => `${model.label} ${model.id} ${providerLabel(model)}`.toLowerCase().includes(needle)) : models;
  const selectedUnavailable = value && catalog.state === "ready" && !models.some(({ id }) => id === value.id);

  function choose(model: ModelChoice | null) {
    onChange(model);
    popup.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const { key, currentTarget, target } = event;
    if (key === "Enter" && (target === search.current || event.nativeEvent.isComposing)) {
      event.preventDefault();
      return;
    }
    if (key !== "ArrowDown" && key !== "ArrowUp") return;
    const options = Array.from(currentTarget.querySelectorAll<HTMLButtonElement>(".vl-model-option"));
    if (!options.length) return;
    event.preventDefault();
    const index = options.indexOf(target as HTMLButtonElement);
    if (key === "ArrowUp" && index === 0) { search.current?.focus(); return; }
    const next = index < 0 ? (key === "ArrowDown" ? 0 : options.length - 1) : (index + (key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
    options[next].focus();
  }

  return <div className="vl-model">
    <button className="vl-model-trigger" ref={trigger} type="button" popoverTarget={id} disabled={disabled || !directory} aria-haspopup="dialog"
      aria-label={`选择模型：${label}`} title={value?.id ?? "使用本机 Desktop 的默认模型"}>
      <span>{label}</span>
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m4 6 4 4 4-4" strokeLinecap="round" strokeLinejoin="round"/></svg>
    </button>
    <div ref={popup} id={id} className="vl-model-popover" role="dialog" aria-label="选择模型" popover="auto"
      onBeforeToggle={(event) => {
        if (event.newState !== "open" || !trigger.current) return;
        const rect = trigger.current.getBoundingClientRect();
        const viewport = trigger.current.ownerDocument.documentElement;
        const width = Math.min(340, viewport.clientWidth - 16);
        Object.assign(event.currentTarget.style, {
          width: `${width}px`, left: `${Math.max(8, Math.min(rect.left, viewport.clientWidth - width - 8))}px`,
          bottom: `${viewport.clientHeight - rect.top + 8}px`, maxHeight: `${Math.min(350, rect.top - 16)}px`,
        });
        setQuery("");
        if (catalog.state === "idle") setRequest((n) => n + 1);
      }}
      onToggle={(event) => { if (event.newState === "open") search.current?.focus({ preventScroll: true }); }}
      onKeyDown={navigate}>
      <div className="vl-model-search"><input ref={search} type="search" aria-label="搜索模型" placeholder="搜索模型…" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
      <div className="vl-model-list">
        {!needle && <button type="button" className="vl-model-option" aria-pressed={!value} onClick={() => choose(null)}>
          <span><strong>Desktop 默认模型</strong>{defaultModel && <small>{defaultModel.label}</small>}</span>{!value && <span aria-hidden="true">✓</span>}
        </button>}
        {catalog.state === "idle" || catalog.state === "loading" ? <div className="vl-model-message" role="status">正在读取模型…</div>
          : catalog.state === "error" ? <div className="vl-model-message" title={catalog.message}>无法读取模型列表。 <button type="button" onClick={() => setRequest((n) => n + 1)}>重试</button></div>
          : !visible.length ? <div className="vl-model-message" role="status">{needle ? "没有匹配的模型" : "本机 Desktop 未提供可选模型"}</div> : null}
        {selectedUnavailable && !needle && <div className="vl-model-message" role="status">所选模型已不可用，请重新选择。</div>}
        {visible.map((model) => <button type="button" className="vl-model-option" key={model.id} aria-pressed={value?.id === model.id}
          title={model.id} onClick={() => choose({ id: model.id, label: model.label })}>
          <span><strong>{model.label}</strong><small>{providerLabel(model)}</small></span>{value?.id === model.id && <span aria-hidden="true">✓</span>}
        </button>)}
      </div>
    </div>
  </div>;
}
