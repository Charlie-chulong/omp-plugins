import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type Ref,
} from "react";
import { useTranslation } from "react-i18next";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { VirtualItem } from "@tanstack/react-virtual";
import { WallpaperCandidateCell, type WallpaperGridAppearance } from "./wallpaper-candidate-cell";
import type { WallpaperCandidate } from "@omp-desktop/protocol/desktop-wallpaper";
import { useWallpaperViewContext } from "./context.js";
import {
  enqueueWallpaperThumbnail,
  type WallpaperThumbnailHandle,
  type WallpaperThumbnailResult,
} from "./wallpaper-thumbnail-queue";

interface PreviewEntry {
  pending: WallpaperThumbnailHandle | null;
  displayed: WallpaperThumbnailHandle | null;
  result: WallpaperThumbnailResult | null;
  needsRefresh: boolean;
}

const FAILED_PREVIEW: WallpaperThumbnailResult = { url: null, failed: true };
const MIN_CARD_WIDTH = 136;
const COVER_HEIGHT = 88;

function previewPriority(visible: boolean, entry: PreviewEntry): number {
  return (visible ? 0 : 2) + (entry.displayed ? 1 : 0);
}

function useWindowThumbnails(
  ids: readonly string[],
  visible: ReadonlySet<string>,
  refresh: { candidateId: string } | null,
) {
  const { controller, client } = useWallpaperViewContext();
  const [state] = useState(() => ({
    entries: new Map<string, PreviewEntry>(),
    generation: 0,
    mounted: true,
    lease: null as { release: () => void } | null,
  }));
  const [results, setResults] = useState<ReadonlyMap<string, WallpaperThumbnailResult>>(
    () => new Map(),
  );
  const published = useRef(results);
  const handledRefresh = useRef(refresh);
  const signature = JSON.stringify(ids);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  useEffect(() => {
    state.mounted = true;
    return () => {
      state.mounted = false;
      state.generation++;
      state.lease?.release();
      state.lease = null;
      for (const entry of state.entries.values()) {
        entry.pending?.release();
        entry.displayed?.release();
      }
      state.entries.clear();
    };
  }, [state]);

  useEffect(() => {
    const windowIds = JSON.parse(signature) as string[];
    const wanted = new Set(windowIds);
    const currentGeneration = ++state.generation;
    // Resource handles stay imperative; memoized rendering needs immutable result snapshots.
    const publishResults = () => {
      const previous = published.current;
      let count = 0;
      let changed = false;
      for (const [id, entry] of state.entries) {
        if (!entry.result) continue;
        count++;
        if (previous.get(id) !== entry.result) changed = true;
      }
      if (!changed && previous.size === count) return;
      const next = new Map<string, WallpaperThumbnailResult>();
      for (const [id, entry] of state.entries) {
        if (entry.result) next.set(id, entry.result);
      }
      published.current = next;
      setResults(next);
    };
    // Each native acquisition revokes the preceding preview URLs and returns
    // new ones, even for overlapping IDs. Cancel unfinished captures, but
    // completed blobs are independent of their native leases.
    for (const [id, entry] of state.entries) {
      entry.pending?.release();
      entry.pending = null;
      if (!wanted.has(id)) {
        entry.displayed?.release();
        state.entries.delete(id);
      }
    }
    for (const id of windowIds) {
      if (!state.entries.has(id)) {
        state.entries.set(id, { pending: null, displayed: null, result: null, needsRefresh: false });
      }
    }
    if (refresh !== handledRefresh.current) {
      handledRefresh.current = refresh;
      // Keep the target marked until a result, even if scrolling supersedes this lease.
      const entry = refresh && state.entries.get(refresh.candidateId);
      if (entry) entry.needsRefresh = true;
    }
    publishResults();
    const lease = controller.acquirePreviews(windowIds, client);
    const previousLease = state.lease;
    state.lease = lease;
    previousLease?.release();
    const isCurrent = () => state.mounted && state.generation === currentGeneration;
    const publishFailure = (entry: PreviewEntry) => {
      entry.displayed?.release();
      entry.displayed = null;
      entry.needsRefresh = false;
      entry.result = FAILED_PREVIEW;
    };
    const load = async () => {
      let acquired: Awaited<typeof lease.result>;
      try {
        acquired = await lease.result;
      } catch {
        if (!isCurrent()) return;
        for (const entry of state.entries.values()) publishFailure(entry);
        publishResults();
        return;
      }
      if (!isCurrent()) return;
      for (const { candidateId } of acquired.rejected) {
        const entry = state.entries.get(candidateId);
        if (entry) publishFailure(entry);
      }
      for (const descriptor of acquired.media) {
        const id = descriptor.candidateId;
        const entry = state.entries.get(id);
        if (!entry || (entry.displayed && !entry.needsRefresh)) continue;
        const handle = enqueueWallpaperThumbnail(
          document,
          descriptor,
          previewPriority(visibleRef.current.has(id), entry),
          (result) => {
            if (!isCurrent() || entry.pending !== handle) return;
            entry.pending = null;
            if (result.failed) {
              handle.release();
              publishFailure(entry);
            } else {
              entry.needsRefresh = false;
              entry.displayed?.release();
              entry.displayed = handle;
              entry.result = result;
            }
            publishResults();
          },
        );
        entry.pending = handle;
      }
      publishResults();
    };
    void load();
  }, [signature, refresh, state, controller, client]);

  useEffect(() => {
    for (const [id, entry] of state.entries) {
      entry.pending?.setPriority(previewPriority(visible.has(id), entry));
    }
  }, [visible, state]);
  return results;
}

export interface WallpaperCandidateGridHandle {
  focusNearest: (index: number) => void;
  refreshPreview: (candidateId: string) => void;
}

interface Props {
  items: readonly WallpaperCandidate[];
  currentId: string | null;
  appliedId: string | null;
  managing: boolean;
  selectedIds: ReadonlySet<string>;
  disabled: boolean;
  onActivate: (candidateId: string) => void;
  onEmptyFocus: () => void;
}

interface GridRowProps extends Props {
  row: VirtualItem;
  columns: number;
  stride: number;
  gap: number;
  tabId: string | null | undefined;
  previews: ReadonlyMap<string, WallpaperThumbnailResult>;
  refFor: (id: string) => (node: HTMLButtonElement | null) => void;
  onFocus: (id: string) => void;
}

function WallpaperCandidateRow({
  row,
  columns,
  stride,
  gap,
  tabId,
  previews,
  refFor,
  onFocus,
  items,
  currentId,
  appliedId,
  managing,
  selectedIds,
  disabled,
  onActivate,
}: GridRowProps) {
  const rowStyle = useMemo<CSSProperties>(
    () => ({
      position: "absolute",
      top: row.start,
      left: 0,
      height: stride,
      display: "grid",
      width: "100%",
      gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
      columnGap: gap,
    }),
    [row.start, stride, columns, gap],
  );
  const cells = items.slice(row.index * columns, (row.index + 1) * columns);
  return (
    <div role="row" aria-rowindex={row.index + 1} style={rowStyle}>
      {cells.map((item, column) => (
        <WallpaperCandidateCell
          key={item.candidateId}
          item={item}
          index={row.index * columns + column}
          column={column}
          preview={previews.get(item.candidateId)}
          configured={currentId === item.candidateId}
          applied={appliedId === item.candidateId}
          selected={selectedIds.has(item.candidateId)}
          managing={managing}
          disabled={disabled}
          tabbable={tabId === item.candidateId}
          buttonRef={refFor(item.candidateId)}
          onFocus={onFocus}
          onActivate={onActivate}
        />
      ))}
    </div>
  );
}

interface ThemedGridProps extends Props {
  appearance: WallpaperGridAppearance;
  gridRef: Ref<WallpaperCandidateGridHandle>;
}

function WallpaperCandidateGridBase({
  items,
  currentId,
  appliedId,
  managing,
  selectedIds,
  disabled,
  onActivate,
  onEmptyFocus,
  appearance,
  gridRef,
}: ThemedGridProps) {
  const { t } = useTranslation();
  const scroller = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const nodes = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocus = useRef<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(items[0]?.candidateId ?? null);
  const gap = appearance.gap;
  const [layout, setLayout] = useState({
    columns: 1,
    stride: COVER_HEIGHT + appearance.nameGap + 16 + gap,
    textHeight: 16,
  });
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const anchor = useRef<{ id: string; offset: number } | null>(null);
  const rowCount = Math.ceil(items.length / layout.columns);
  const height = Math.min(320, rowCount * layout.stride);
  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scroller.current,
    estimateSize: () => layout.stride,
    getItemKey: (row) => items[row * layout.columns]?.candidateId ?? row,
    overscan: 1,
    useAnimationFrameWithResizeObserver: true,
  });
  const rows = virtualizer.getVirtualItems();
  const windowIds: string[] = [];
  const visibleIds = new Set<string>();
  const scrollTop = virtualizer.scrollOffset ?? 0;
  for (const row of rows) {
    for (let column = 0; column < layout.columns; column++) {
      const item = items[row.index * layout.columns + column];
      if (!item) break;
      windowIds.push(item.candidateId);
      if (row.end > scrollTop && row.start < scrollTop + height) visibleIds.add(item.candidateId);
    }
  }
  const [previewRefresh, setPreviewRefresh] = useState<{ candidateId: string } | null>(null);
  const previews = useWindowThumbnails(windowIds, visibleIds, previewRefresh);
  const firstVisibleId = visibleIds.values().next().value as string | undefined;
  const tabId = focusId && windowIds.includes(focusId) ? focusId : firstVisibleId;
  const windowMembers = useRef<ReadonlySet<string>>(new Set());
  windowMembers.current = new Set(windowIds);
  const nodeRefs = useRef(new Map<string, (node: HTMLButtonElement | null) => void>());
  const refFor = useCallback((id: string) => {
    let callback = nodeRefs.current.get(id);
    if (!callback) {
      callback = (node) => {
        const old = nodes.current.get(id);
        if (node) nodes.current.set(id, node);
        else {
          if (old && document.activeElement === old) {
            if (windowMembers.current.has(id)) pendingFocus.current = id;
            scroller.current?.focus({ preventScroll: true });
          }
          nodes.current.delete(id);
        }
      };
      nodeRefs.current.set(id, callback);
    }
    return callback;
  }, []);
  const windowSignature = JSON.stringify(windowIds);
  useLayoutEffect(() => {
    const wanted = new Set(JSON.parse(windowSignature) as string[]);
    for (const id of nodeRefs.current.keys()) if (!wanted.has(id)) nodeRefs.current.delete(id);
  }, [windowSignature]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () => {
      const old = layoutRef.current;
      const columns = Math.max(
        1,
        Math.min(6, Math.floor((element.clientWidth + gap) / (MIN_CARD_WIDTH + gap))),
      );
      const textHeight = Math.ceil(probe.current?.getBoundingClientRect().height ?? 16);
      const stride = COVER_HEIGHT + appearance.nameGap + textHeight + gap;
      if (columns === old.columns && stride === old.stride && textHeight === old.textHeight) return;
      const oldRow = Math.floor(element.scrollTop / old.stride);
      const item = itemsRef.current[oldRow * old.columns];
      anchor.current = item
        ? {
            id: item.candidateId,
            offset: element.scrollTop - oldRow * old.stride,
          }
        : null;
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && element.contains(focused)) {
        pendingFocus.current =
          focused.closest<HTMLButtonElement>("button[data-candidate-id]")?.dataset.candidateId ??
          null;
      }
      layoutRef.current = { columns, stride, textHeight };
      setLayout(layoutRef.current);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (probe.current) observer.observe(probe.current);
    document.fonts.addEventListener("loadingdone", measure);
    measure();
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", measure);
    };
  }, [gap, appearance.nameGap, appearance.fontSize, appearance.fontFamily]);

  useLayoutEffect(() => {
    virtualizer.measure();
    const element = scroller.current;
    if (!element) return;
    const saved = anchor.current;
    anchor.current = null;
    if (saved) {
      const index = items.findIndex((item) => item.candidateId === saved.id);
      if (index >= 0)
        element.scrollTop = Math.floor(index / layout.columns) * layout.stride + saved.offset;
    }
    element.scrollTop = Math.max(
      0,
      Math.min(element.scrollTop, rowCount * layout.stride - element.clientHeight),
    );
    if (pendingFocus.current) {
      const index = items.findIndex((item) => item.candidateId === pendingFocus.current);
      if (index >= 0)
        virtualizer.scrollToIndex(Math.floor(index / layout.columns), {
          align: "auto",
        });
    }
  }, [layout, items, rowCount, virtualizer]);

  const focusIndex = useCallback(
    (index: number) => {
      const boundedIndex = Math.max(0, Math.min(items.length - 1, index));
      const item = items[boundedIndex];
      if (!item) {
        onEmptyFocus();
        return;
      }
      pendingFocus.current = item.candidateId;
      setFocusId(item.candidateId);
      // Preserve a focus owner while waiting for an offscreen target to mount.
      scroller.current?.focus({ preventScroll: true });
      virtualizer.scrollToIndex(Math.floor(boundedIndex / layout.columns), {
        align: "auto",
      });
      nodes.current.get(item.candidateId)?.focus({ preventScroll: true });
    },
    [items, layout.columns, onEmptyFocus, virtualizer],
  );
  useImperativeHandle(gridRef, () => ({
    focusNearest: focusIndex,
    refreshPreview: (candidateId) => {
      if (windowMembers.current.has(candidateId)) setPreviewRefresh({ candidateId });
    },
  }), [focusIndex]);

  useLayoutEffect(() => {
    const id = pendingFocus.current;
    if (!id) return;
    const node = nodes.current.get(id);
    if (node) {
      pendingFocus.current = null;
      node.focus({ preventScroll: true });
    }
  });

  const previousItems = useRef(items);
  useLayoutEffect(() => {
    const previous = previousItems.current;
    previousItems.current = items;
    if (focusId && !items.some((item) => item.candidateId === focusId)) {
      const oldIndex = previous.findIndex((item) => item.candidateId === focusId);
      setFocusId(items[Math.min(Math.max(0, oldIndex), items.length - 1)]?.candidateId ?? null);
      if (document.activeElement === scroller.current) focusIndex(oldIndex);
    }
  }, [items, focusId, focusIndex]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (disabled) return;
      const button = event.target instanceof Element
        ? event.target.closest<HTMLButtonElement>("button[data-candidate-id]")
        : null;
      const id = button?.dataset.candidateId;
      const ownedId = id && nodes.current.get(id) === button ? id : undefined;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        // The grid can own focus while a card is unmounted. Its navigation
        // anchor is not an activation target.
        if (!event.repeat && ownedId && event.currentTarget.ownerDocument.activeElement === button) {
          onActivate(ownedId);
        }
        return;
      }
      const index = Math.max(
        0,
        items.findIndex((item) => item.candidateId === (ownedId ?? firstVisibleId)),
      );
      let target = index;
      switch (event.key) {
        case "ArrowLeft":
          target--;
          break;
        case "ArrowRight":
          target++;
          break;
        case "ArrowUp":
          target -= layout.columns;
          break;
        case "ArrowDown":
          target += layout.columns;
          break;
        case "Home":
          target = 0;
          break;
        case "End":
          target = items.length - 1;
          break;
        default:
          return;
      }
      event.preventDefault();
      focusIndex(Math.max(0, Math.min(items.length - 1, target)));
    },
    [disabled, items, firstVisibleId, layout.columns, onActivate, focusIndex],
  );
  const containerStyle = useMemo<CSSProperties>(
    () => ({
      position: "relative",
      height,
      maxHeight: 320,
      overflowY: "auto",
      overflowX: "hidden",
      scrollbarGutter: "stable",
      overscrollBehavior: "contain",
      "--wp-cover-height": `${COVER_HEIGHT}px`,
      "--wp-cover-radius": `${appearance.radius}px`,
      "--wp-badge-radius": `${appearance.smallRadius}px`,
      "--wp-name-gap": `${appearance.nameGap}px`,
      "--wp-name-height": `${layout.textHeight}px`,
      outlineColor: "var(--wp-accent)",
      fontFamily: appearance.fontFamily,
      fontSize: appearance.fontSize,
      color: "var(--wp-fg)",
    }),
    [height, appearance, layout.textHeight],
  );
  const probeStyle = useMemo<CSSProperties>(
    () => ({
      position: "absolute",
      visibility: "hidden",
      pointerEvents: "none",
      fontFamily: appearance.fontFamily,
      fontSize: appearance.fontSize,
      lineHeight: "1.25",
    }),
    [appearance.fontFamily, appearance.fontSize],
  );
  const totalSize = virtualizer.getTotalSize();
  const contentStyle = useMemo<CSSProperties>(
    () => ({
      position: "relative",
      height: totalSize,
      width: "100%",
    }),
    [totalSize],
  );
  return (
    <div>
      <span ref={probe} aria-hidden style={probeStyle}>
        Ag
      </span>
      <div
        ref={scroller}
        role="grid"
        aria-label={t("settings.appearance.wallpaper.library.title")}
        aria-rowcount={rowCount}
        aria-colcount={layout.columns}
        aria-multiselectable={managing || undefined}
        data-testid="wallpaper-candidate-grid"
        data-columns={layout.columns}
        data-row-stride={layout.stride}
        tabIndex={tabId ? -1 : 0}
        onKeyDown={handleKeyDown}
        style={containerStyle}
      >
        <div style={contentStyle}>
          {rows.map((row) => (
            <WallpaperCandidateRow
              key={row.key}
              row={row}
              columns={layout.columns}
              stride={layout.stride}
              gap={gap}
              tabId={tabId}
              previews={previews}
              refFor={refFor}
              onFocus={setFocusId}
              items={items}
              currentId={currentId}
              appliedId={appliedId}
              managing={managing}
              selectedIds={selectedIds}
              disabled={disabled}
              onActivate={onActivate}
              onEmptyFocus={onEmptyFocus}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export const WallpaperCandidateGrid = forwardRef<WallpaperCandidateGridHandle, Props & { appearance: WallpaperGridAppearance }>(
  function WallpaperCandidateGrid(props, ref) {
    return <WallpaperCandidateGridBase {...props} gridRef={ref} />;
  },
);
