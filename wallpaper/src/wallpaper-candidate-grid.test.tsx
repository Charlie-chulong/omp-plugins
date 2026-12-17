// @vitest-environment jsdom
import React, { createRef } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PluginClientContext, PluginSettingsPageProps } from "@omp-desktop/plugin";
import type { WallpaperCandidate, WallpaperMediaDescriptor } from "@omp-desktop/protocol/desktop-wallpaper";
import { WallpaperController } from "./controller.js";
import { WallpaperControllerContext } from "./context.js";
import { WallpaperCandidateGrid, type WallpaperCandidateGridHandle } from "./wallpaper-candidate-grid";
import { WallpaperSettings } from "./settings.js";
import { DEFAULT_WALLPAPER_CONFIGURATION, type WallpaperConfiguration } from "./source.js";
import { enqueueWallpaperThumbnail, type WallpaperThumbnailHandle, type WallpaperThumbnailResult } from "./wallpaper-thumbnail-queue";

const candidates: WallpaperCandidate[] = Array.from({ length: 6 }, (_, index) => ({
  candidateId: `0199ef80-5ff5-7000-8000-00000000000${index}`,
  directory: "C:/wallpapers",
  path: `C:/wallpapers/candidate-${index}.${index === 1 ? "mp4" : "png"}`,
  name: `candidate-${index}.${index === 1 ? "mp4" : "png"}`,
  kind: index === 1 ? "video" : "image",
}));
const captures: Array<{
  media: WallpaperMediaDescriptor;
  publish: (result: WallpaperThumbnailResult) => void;
  handle: WallpaperThumbnailHandle;
}> = [];
let firstRow: number;

// jsdom has no layout. Supply a window of rows while exercising the real
// grid's refs, document focus, lease reconciliation and rendered results.
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ estimateSize }: { estimateSize: () => number }) => {
    const size = estimateSize();
    return {
      scrollOffset: firstRow * size,
      getVirtualItems: () => Array.from({ length: 3 }, (_, offset) => {
        const index = firstRow + offset;
        return { key: index, index, size, start: index * size, end: (index + 1) * size };
      }),
      measure: vi.fn(),
      scrollToIndex: vi.fn(),
      getTotalSize: () => candidates.length * size,
    };
  },
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("./wallpaper-thumbnail-queue", () => ({ enqueueWallpaperThumbnail: vi.fn() }));

beforeEach(() => {
  firstRow = 0;
  captures.length = 0;
  vi.stubGlobal("React", React);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  Object.defineProperty(document, "fonts", { configurable: true, value: new EventTarget() });
  vi.mocked(enqueueWallpaperThumbnail).mockImplementation((_document, media, _priority, publish) => {
    const handle = { release: vi.fn(), setPriority: vi.fn() };
    captures.push({ media, publish, handle });
    return handle;
  });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(document, "fonts");
  vi.unstubAllGlobals();
});

function nativeFixture(initial = DEFAULT_WALLPAPER_CONFIGURATION, selected = true, gates: { get?: Promise<void>; patch?: Promise<void> } = {}) {
  const writes: Partial<WallpaperConfiguration>[] = [];
  const listeners = new Map<string, () => void>();
  let configuration = initial;
  let revision = 1;
  const available = new Map<string, WallpaperMediaDescriptor>();
  const invoke = vi.fn(async (operation: string, input: { candidateId?: string | null; candidateIds?: string[] } = {}) => {
    switch (operation) {
      case "wallpaper:getContext":
        return { ok: true, data: { epoch: "test-document" } };
      case "wallpaper:getLibrary":
        return { ok: true, data: { version: 1, revision: 1, items: candidates } };
      case "wallpaper:selection":
        return selected;
      case "wallpaper:setBackground": {
        if (!input.candidateId) return { ok: true, data: { media: null } };
        const media = available.get(input.candidateId);
        return media
          ? { ok: true, data: { media: { ...media, scope: { ...media.scope, purpose: "background" } } } }
          : { ok: false, code: "not-found", message: "Wallpaper is unavailable." };
      }
      case "wallpaper:setPreviews": {
        const media: WallpaperMediaDescriptor[] = [];
        const rejected = [];
        for (const candidateId of input.candidateIds!) {
          const descriptor = available.get(candidateId);
          if (descriptor) media.push(descriptor);
          else rejected.push({ candidateId, code: "not-found", message: "Wallpaper is unavailable." });
        }
        return { ok: true, data: { media, rejected } };
      }
      default:
        throw new Error(`Unexpected call: ${operation}`);
    }
  });
  const client = {
    installation: { id: "wallpaper", generation: 1 },
    signal: new AbortController().signal,
    storage: {
      async get() { await gates.get; return { revision, values: configuration }; },
      async patch(fields: Partial<WallpaperConfiguration>, expected: number) {
        await gates.patch;
        if (expected !== revision) throw new Error("Configuration revision conflict.");
        writes.push(fields);
        configuration = { ...configuration, ...fields };
        return { revision: ++revision, values: configuration };
      },
    },
    native: { invoke, subscribe(event: string, listener: () => void) {
      listeners.set(event, listener);
      return () => listeners.delete(event);
    } },
  } as unknown as PluginClientContext;
  return {
    context: { controller: new WallpaperController(client), client },
    invoke,
    writes,
    select(value: boolean) { selected = value; listeners.get("plugins:changed")?.(); },
    setAvailable(index: number, id: string | null) {
      const candidate = candidates[index];
      if (id === null) {
        available.delete(candidate.candidateId);
      } else {
        available.set(candidate.candidateId, {
          ...candidate, id, uri: `omp-desktop://app/wallpaper-media?id=${id}`,
          scope: { installationId: "wallpaper", generation: 1, epoch: "test-document", purpose: "previews" },
        });
      }
    },
  };
}

function fixture(managing = false, native = nativeFixture()) {
  const { context } = native;
  const ref = createRef<WallpaperCandidateGridHandle>();
  const activate = vi.fn();
  const renderGrid = () => (
    <WallpaperControllerContext.Provider value={context}>
      <WallpaperCandidateGrid
        ref={ref}
        items={candidates}
        currentId={null}
        appliedId={null}
        managing={managing}
        selectedIds={new Set()}
        disabled={false}
        onActivate={activate}
        onEmptyFocus={vi.fn()}
        appearance={{ gap: 12, nameGap: 4, fontSize: 16, fontFamily: "sans-serif", radius: 6, smallRadius: 3 }}
      />
    </WallpaperControllerContext.Provider>
  );
  const view = render(renderGrid());
  return {
    ...native,
    activate,
    unmount: view.unmount,
    moveWindow(index: number) {
      firstRow = index;
      view.rerender(renderGrid());
    },
    refresh(id: string, index = 0) {
      native.setAvailable(index, id);
      act(() => ref.current!.refreshPreview(candidates[index].candidateId));
    },
  };
}

function card(index: number): HTMLElement {
  return screen.getByRole("button", { name: name => name.includes(candidates[index].name) });
}

function renderSettings(context: { controller: WallpaperController; client: PluginClientContext }, enabled = true) {
    const { controller, client } = context;
    const detach = controller.attach(client);
    const deactivate = enabled ? controller.activate(client) : null;
    const props: PluginSettingsPageProps = {
      installation: { id: "wallpaper", packageId: "wallpaper", owner: "desktop", version: "0.7.10", generation: 1, enabled, declaredCapabilities: [], grantedCapabilities: [] },
      theme: { colors: { surface0: "white", foreground: "black", foregroundMuted: "gray", accent: "blue", accentForeground: "white", statusDanger: "red" } },
      host: { id: "desktop", label: "Desktop" },
      layout: { compact: false, platform: "web" },
      mode: "active",
    };
    const view = render(
      <WallpaperControllerContext.Provider value={context}>
        <WallpaperSettings {...props} />
      </WallpaperControllerContext.Provider>,
    );
    return () => {
      view.unmount();
      deactivate?.();
      detach();
      controller.dispose();
    };
}

function radio(source: string) {
  return screen.getByRole("radio", { name: `settings.appearance.wallpaper.source.${source}` });
}

describe("wallpaper candidate grid", () => {
  it("activates on the first Space only and keeps repeated arrow navigation", async () => {
    const f = fixture(true);
    await waitFor(() => expect(card(0).textContent).toContain("previewUnavailable"));
    act(() => card(0).focus());
    fireEvent.keyDown(card(0), { key: " " });
    expect(fireEvent.keyDown(card(0), { key: " ", repeat: true })).toBe(false);
    expect(f.activate.mock.calls).toEqual([[candidates[0].candidateId]]);

    fireEvent.keyDown(card(0), { key: "ArrowRight" });
    expect(document.activeElement).toBe(card(1));
    fireEvent.keyDown(card(1), { key: "ArrowRight", repeat: true });
    expect(document.activeElement).toBe(card(2));
  });

  it("does not activate from the container after the focused card unmounts", async () => {
    const f = fixture();
    await waitFor(() => expect(card(0).textContent).toContain("previewUnavailable"));
    act(() => card(0).focus());
    await act(async () => f.moveWindow(3));
    const grid = screen.getByRole("grid");
    expect(document.activeElement).toBe(grid);
    expect(fireEvent.keyDown(grid, { key: "Enter" })).toBe(false);
    expect(fireEvent.keyDown(grid, { key: " " })).toBe(false);
    expect(f.activate).not.toHaveBeenCalled();

    fireEvent.keyDown(grid, { key: "ArrowRight" });
    expect(document.activeElement).toBe(card(4));
    fireEvent.keyDown(card(4), { key: "Enter" });
    expect(f.activate.mock.calls).toEqual([[candidates[4].candidateId]]);

    fireEvent.keyDown(card(4), { key: "End" });
    expect(document.activeElement).toBe(card(5));
    fireEvent.keyDown(card(5), { key: "Home" });
    expect(document.activeElement).toBe(grid);
    await act(async () => f.moveWindow(0));
    expect(document.activeElement).toBe(card(0));
    expect(f.activate).toHaveBeenCalledOnce();
  });

  it("retries rejected and undecodable media only on new leases and discards obsolete captures", async () => {
    const f = fixture();
    await waitFor(() => expect(card(0).textContent).toContain("previewUnavailable"));
    expect(captures).toHaveLength(0);

    f.refresh("corrupt");
    await waitFor(() => expect(captures[0]?.media.id).toBe("corrupt"));
    act(() => captures[0].publish({ url: null, failed: true }));
    expect(captures[0].handle.release).toHaveBeenCalledOnce();
    expect(card(0).textContent).toContain("previewUnavailable");
    expect(f.invoke.mock.calls.filter(([command]) => command === "wallpaper:setPreviews")).toHaveLength(2);

    f.refresh("superseded");
    await waitFor(() => expect(captures[1]?.media.id).toBe("superseded"));
    f.refresh("recovered");
    await waitFor(() => expect(captures[2]?.media.id).toBe("recovered"));
    expect(captures[1].handle.release).toHaveBeenCalledOnce();
    act(() => captures[1].publish({ url: "blob:obsolete", failed: false }));
    expect(card(0).querySelector("img")).toBeNull();
    act(() => captures[2].publish({ url: "blob:recovered", failed: false }));
    expect(card(0).querySelector("img")?.getAttribute("src")).toBe("blob:recovered");

    f.refresh("replaced");
    await waitFor(() => expect(captures[3]?.media.id).toBe("replaced"));
    expect(card(0).querySelector("img")?.getAttribute("src")).toBe("blob:recovered");
    act(() => captures[3].publish({ url: "blob:replaced", failed: false }));
    expect(card(0).querySelector("img")?.getAttribute("src")).toBe("blob:replaced");
    expect(captures[2].handle.release).toHaveBeenCalledOnce();
    f.unmount();
    expect(captures[3].handle.release).toHaveBeenCalledOnce();
    await waitFor(() => expect(f.invoke).toHaveBeenLastCalledWith("wallpaper:setPreviews", expect.objectContaining({ candidateIds: [] })));
  });

  it("reuses completed overlap on scroll, recaptures unfinished items and clears rejected overlap", async () => {
    const native = nativeFixture();
    native.setAvailable(1, "completed");
    native.setAvailable(2, "pending");
    const f = fixture(false, native);
    await waitFor(() => expect(captures.map(({ media }) => media.id)).toEqual(["completed", "pending"]));
    act(() => captures[0].publish({ url: "blob:completed", failed: false }));

    native.setAvailable(1, "overlap");
    native.setAvailable(2, "reissued");
    native.setAvailable(3, "added");
    await act(async () => f.moveWindow(1));
    expect(captures.map(({ media }) => media.id)).toEqual(["completed", "pending", "reissued", "added"]);
    expect(captures[1].handle.release).toHaveBeenCalledOnce();
    expect(captures[0].handle.release).not.toHaveBeenCalled();
    expect(card(1).querySelector("img")?.getAttribute("src")).toBe("blob:completed");
    act(() => captures[2].publish({ url: "blob:reissued", failed: false }));

    f.refresh("explicit", 1);
    await waitFor(() => expect(captures.map(({ media }) => media.id).slice(4)).toEqual(["explicit", "added"]));
    expect(card(2).querySelector("img")?.getAttribute("src")).toBe("blob:reissued");

    native.setAvailable(1, null);
    await act(async () => f.moveWindow(0));
    expect(captures[0].handle.release).toHaveBeenCalledOnce();
    expect(captures[4].handle.release).toHaveBeenCalledOnce();
    expect(card(1).querySelector("img")).toBeNull();
    expect(card(1).textContent).toContain("previewUnavailable");
    expect(card(2).querySelector("img")?.getAttribute("src")).toBe("blob:reissued");
    expect(captures).toHaveLength(6);
  });

  it("keeps the final source and focus when reversing direction before storage responds", async () => {
    const gate = Promise.withResolvers<void>();
    const { context, writes, invoke } = nativeFixture({
      ...DEFAULT_WALLPAPER_CONFIGURATION, candidateId: candidates[0].candidateId,
    }, true, { patch: gate.promise });
    const dispose = renderSettings(context);
    try {
      await waitFor(() => expect(card(0).textContent).toContain("previewUnavailable"));
      const none = radio("none");
      act(() => none.focus());
      fireEvent.keyDown(none, { key: "ArrowRight" });
      fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
      await act(async () => { gate.resolve(); });
      expect(writes).toEqual([{ source: "file" }, { source: "none" }]);
      expect(context.controller.getSnapshot().configuration.source).toBe("none");
      expect(none.getAttribute("aria-checked")).toBe("true");
      expect(none.tabIndex).toBe(0);
      expect(document.activeElement).toBe(none);
      expect(invoke.mock.calls.filter(([op]) => op === "wallpaper:setPreviews")).toHaveLength(1);
    } finally { dispose(); }
  });

  it("saves and refreshes only once when file is clicked twice during a pending save", async () => {
    const gate = Promise.withResolvers<void>();
    const { context, writes, invoke, setAvailable } = nativeFixture({
      ...DEFAULT_WALLPAPER_CONFIGURATION, candidateId: candidates[0].candidateId,
    }, true, { patch: gate.promise });
    const dispose = renderSettings(context);
    try {
      await waitFor(() => expect(card(0).textContent).toContain("previewUnavailable"));
      setAvailable(0, "restored");
      const file = radio("file");
      fireEvent.click(file);
      fireEvent.click(file);
      await act(async () => { gate.resolve(); });
      await waitFor(() => expect(captures[0]?.media.id).toBe("restored"));
      expect(writes).toEqual([{ source: "file" }]);
      expect(invoke.mock.calls.filter(([op]) => op === "wallpaper:setPreviews")).toHaveLength(2);
    } finally { dispose(); }
  });

  it("disables all source options until the initial storage read completes", async () => {
    const gate = Promise.withResolvers<void>();
    const { context } = nativeFixture(DEFAULT_WALLPAPER_CONFIGURATION, true, { get: gate.promise });
    const dispose = renderSettings(context);
    try {
      const options = screen.getAllByRole("radio");
      expect(options.map(button => button.hasAttribute("disabled"))).toEqual([true, true, true]);
      await act(async () => { gate.resolve(); });
      expect(options.map(button => button.hasAttribute("disabled"))).toEqual([false, false, false]);
    } finally { dispose(); }
  });

  it("leaves modified source navigation keys to the host", async () => {
    const { context } = nativeFixture();
    const patch = vi.spyOn(context.controller, "patch");
    const dispose = renderSettings(context);
    try {
      await waitFor(() => expect(context.controller.getSnapshot().loading).toBe(false));
      const none = radio("none");
      act(() => none.focus());
      expect(fireEvent.keyDown(none, { key: "ArrowLeft", altKey: true })).toBe(true);
      expect(fireEvent.keyDown(none, { key: "ArrowRight", ctrlKey: true })).toBe(true);
      expect(fireEvent.keyDown(none, { key: "ArrowLeft", metaKey: true })).toBe(true);
      expect(document.activeElement).toBe(none);
      expect(patch).not.toHaveBeenCalled();
    } finally { dispose(); }
  });

  it("changes sources by click and roving keyboard focus without saving an active option twice", async () => {
    const { context } = nativeFixture();
    const { controller } = context;
    const patch = vi.spyOn(controller, "patch");
    const dispose = renderSettings(context);
    try {
      await waitFor(() => expect(controller.getSnapshot().loading).toBe(false));
      expect(screen.getByRole("radiogroup", { name: "settings.appearance.wallpaper.source.label" })).toBeTruthy();
      for (const source of ["file", "url", "none"]) {
        fireEvent.click(radio(source));
        await waitFor(() => expect(controller.getSnapshot().configuration.source).toBe(source));
        fireEvent.click(radio(source));
      }
      expect(patch.mock.calls).toEqual([[{ source: "file" }], [{ source: "url" }], [{ source: "none" }]]);
      act(() => radio("none").focus());
      for (const [key, source] of [["ArrowLeft", "url"], ["ArrowRight", "none"], ["ArrowDown", "file"],
        ["ArrowUp", "none"], ["End", "url"], ["Home", "none"]]) {
        fireEvent.keyDown(document.activeElement!, { key });
        await waitFor(() => expect(controller.getSnapshot().configuration.source).toBe(source));
        expect(document.activeElement).toBe(radio(source));
        expect(screen.getAllByRole("radio").filter(button => button.tabIndex === 0)).toEqual([radio(source)]);
        expect(radio(source).getAttribute("aria-checked")).toBe("true");
      }
    } finally { dispose(); }
  });

  it("summarizes the remote video and its provider status instead of the theme or retained file", async () => {
    const url = "https://example.org/clip.mp4?quality=hd";
    const { context, select } = nativeFixture({
      ...DEFAULT_WALLPAPER_CONFIGURATION, source: "url", candidateId: candidates[0].candidateId, url,
    }, false);
    const dispose = renderSettings(context);
    try {
      const summary = () => screen.getByTestId("wallpaper-current-summary").textContent;
      await screen.findByTestId("wallpaper-provider-unselected");
      expect(summary()).toContain(url);
      expect(summary()).toMatch(/video/i);
      expect(summary()).toMatch(/unselected/i);
      expect(summary()).not.toContain(candidates[0].name);

      act(() => select(true));
      await waitFor(() => expect(context.controller.getBackgroundSnapshot()?.source.uri).toBe(url));
      act(() => context.controller.getBackgroundSnapshot()!.onReady());
      expect(summary()).toMatch(/ready|applied/i);
      expect(summary()).not.toMatch(/unselected/i);
      expect(summary()).toContain(url);
    } finally { dispose(); }
  });

  it("keeps the saved URL when an unsupported draft loses focus and accepts a correction", async () => {
    const url = "https://example.org/saved.png";
    const { context, writes } = nativeFixture({ ...DEFAULT_WALLPAPER_CONFIGURATION, source: "url", url });
    const dispose = renderSettings(context);
    try {
      const input = await screen.findByDisplayValue(url);
      act(() => input.focus());
      fireEvent.change(input, { target: { value: "file:///C:/wallpaper.png" } });
      await act(async () => input.blur());
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(writes).toEqual([]);
      expect(context.controller.getBackgroundSnapshot()?.source.uri).toBe(url);

      const corrected = "https://example.org/corrected.jpg";
      act(() => input.focus());
      fireEvent.change(input, { target: { value: corrected } });
      await act(async () => input.blur());
      expect(input.getAttribute("aria-invalid")).not.toBe("true");
      expect(writes).toEqual([{ url: corrected }]);
    } finally { dispose(); }
  });

  it("commits URL on Enter and Apply, ignoring unchanged blur and duplicate in-flight clicks", async () => {
    const gate = Promise.withResolvers<void>();
    const { context, writes } = nativeFixture({ ...DEFAULT_WALLPAPER_CONFIGURATION, source: "url" }, true, { patch: gate.promise });
    const dispose = renderSettings(context);
    try {
      const input = await screen.findByTestId("wallpaper-url-input");
      const url = "https://example.org/photo.png";
      act(() => input.focus());
      fireEvent.change(input, { target: { value: ` ${url} ` } });
      fireEvent.keyDown(input, { key: "Enter" });
      act(() => input.blur());
      await act(async () => { gate.resolve(); });
      act(() => input.focus());
      await act(async () => input.blur());
      expect(writes).toEqual([{ url }]);
      fireEvent.change(input, { target: { value: "" } });
      await act(async () => { fireEvent.click(screen.getByTestId("wallpaper-url-apply")); });
      expect(writes).toEqual([{ url }, { url: null }]);
    } finally { dispose(); }
  });

  it("persists exact opacity presets including zero", async () => {
    const { context, writes } = nativeFixture();
    const dispose = renderSettings(context);
    try {
      const slider = await screen.findByRole("slider") as HTMLInputElement;
      await waitFor(() => expect(slider.disabled).toBe(false));
      for (const value of [0, 50, 85, 100]) {
        fireEvent.click(screen.getByTestId(`wallpaper-opacity-preset-${value}`));
        await waitFor(() => expect(slider.valueAsNumber).toBe(value));
      }
      expect(writes).toEqual([{ opacity: 0 }, { opacity: .5 }, { opacity: .85 }, { opacity: 1 }]);
    } finally { dispose(); }
  });

  it("combines path and type filters without reordering or writing candidates", async () => {
    const { context, writes } = nativeFixture();
    const dispose = renderSettings(context);
    try {
      const search = await screen.findByTestId("wallpaper-search-input");
      fireEvent.change(search, { target: { value: "WALLPAPERS/candidate-1" } });
      expect(card(1).dataset.candidateIndex).toBe("0");
      fireEvent.click(screen.getByTestId("wallpaper-filter-image"));
      expect(screen.queryByTestId("wallpaper-library-empty")).toBeNull();
      expect(screen.queryByRole("grid")).toBeNull();
      fireEvent.click(screen.getByTestId("wallpaper-clear-filters"));
      expect(card(0).dataset.candidateId).toBe(candidates[0].candidateId);
      fireEvent.click(screen.getByTestId("wallpaper-filter-video"));
      expect(card(1).dataset.candidateIndex).toBe("0");
      fireEvent.click(screen.getByTestId("wallpaper-filter-image"));
      expect(card(2).dataset.candidateIndex).toBe("1");
      fireEvent.click(screen.getByTestId("wallpaper-filter-all"));
      expect(card(1).dataset.candidateIndex).toBe("1");
      expect(writes).toEqual([]);
    } finally { dispose(); }
  });

  it("keeps the configured file visible without an applied mark when disabled", async () => {
    const { context } = nativeFixture({ ...DEFAULT_WALLPAPER_CONFIGURATION, source: "file", candidateId: candidates[0].candidateId });
    const dispose = renderSettings(context, false);
    try {
      await waitFor(() => expect(card(0).dataset.configured).toBe("true"));
      expect(card(0).dataset.applied).toBe("false");
      const summary = screen.getByTestId("wallpaper-current-summary");
      expect(summary.textContent).toContain(candidates[0].name);
      expect(summary.textContent).toContain("status.disabled");
      expect(screen.queryByTestId("wallpaper-provider-unselected")).toBeNull();
    } finally { dispose(); }
  });

  it("returns focus to remove-selected without removing the selection on Escape", async () => {
    const { context } = nativeFixture();
    const remove = vi.spyOn(context.controller, "remove");
    const dispose = renderSettings(context);
    try {
      await waitFor(() => expect(card(0).textContent).toContain("previewUnavailable"));
      fireEvent.click(screen.getByTestId("wallpaper-manage"));
      fireEvent.click(card(0));
      const trigger = screen.getByTestId("wallpaper-remove-selected");
      fireEvent.click(trigger);
      const dialog = screen.getByRole("alertdialog");
      expect(dialog).toBe(screen.getByTestId("wallpaper-remove-confirm"));
      expect(document.activeElement).toBe(dialog.querySelector("button"));
      const confirm = screen.getByTestId("wallpaper-confirm-remove");
      act(() => confirm.focus());
      expect(fireEvent.keyDown(confirm, { key: "Escape" })).toBe(false);
      await waitFor(() => expect(document.activeElement).toBe(trigger));
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(card(0).getAttribute("aria-pressed")).toBe("true");
      expect(remove).not.toHaveBeenCalled();
    } finally { dispose(); }
  });

  it.each(["file", "url"] as const)("shows an unselected %s provider until Desktop selects it", async source => {
    const url = "https://example.org/media.png";
    const { context, select, setAvailable, invoke } = nativeFixture({
      ...DEFAULT_WALLPAPER_CONFIGURATION, source, candidateId: candidates[0].candidateId, url,
    }, false);
    setAvailable(0, "selected");
    const dispose = renderSettings(context);
    try {
      const hint = await screen.findByTestId("wallpaper-provider-unselected");
      expect(context.controller.getBackgroundSnapshot()).toBeNull();
      expect(card(0).dataset.configured).toBe(String(source === "file"));
      expect(card(0).dataset.applied).toBe("false");
      fireEvent.click(hint.querySelector("button")!);
      await waitFor(() => expect(invoke.mock.calls.filter(([op]) => op === "wallpaper:selection")).toHaveLength(2));
      act(() => select(true));
      await waitFor(() => expect(context.controller.getBackgroundSnapshot()?.source.uri).toBe(
        source === "url" ? url : "omp-desktop://app/wallpaper-media?id=selected"));
      expect(screen.queryByTestId("wallpaper-provider-unselected")).toBeNull();
      expect(card(0).dataset.applied).toBe("false");
      act(() => context.controller.getBackgroundSnapshot()!.onReady());
      expect(card(0).dataset.applied).toBe(String(source === "file"));
      act(() => select(false));
      await screen.findByTestId("wallpaper-provider-unselected");
      expect(card(0).dataset.configured).toBe(String(source === "file"));
      expect(card(0).dataset.applied).toBe("false");
    } finally { dispose(); }
  });

  it("refreshes the retained candidate when switching the source back to file", async () => {
    const { context, invoke, setAvailable } = nativeFixture({
      ...DEFAULT_WALLPAPER_CONFIGURATION, source: "file", candidateId: candidates[0].candidateId,
    });
    const { controller } = context;
    const dispose = renderSettings(context);
    try {
      await waitFor(() => {
        expect(card(0).textContent).toContain("previewUnavailable");
        expect(controller.getSnapshot().loadStatus).toBe("error");
      });
      fireEvent.click(radio("none"));
      await waitFor(() => expect(controller.getSnapshot().loadStatus).toBe("idle"));
      expect(invoke.mock.calls.filter(([command]) => command === "wallpaper:setPreviews")).toHaveLength(1);

      setAvailable(0, "restored");
      fireEvent.click(radio("file"));
      await waitFor(() => {
        expect(captures[0]?.media.id).toBe("restored");
        expect(controller.getBackgroundSnapshot()?.source.kind).toBe("image");
      });
      act(() => {
        controller.getBackgroundSnapshot()!.onReady();
        captures[0].publish({ url: "blob:restored", failed: false });
      });
      expect(controller.getSnapshot().loadStatus).toBe("ready");
      expect(card(0).querySelector("img")?.getAttribute("src")).toBe("blob:restored");
      expect(invoke.mock.calls.filter(([command]) => command === "wallpaper:setPreviews")).toHaveLength(2);
    } finally {
      dispose();
    }
  });
});
