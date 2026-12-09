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
  path: `C:/wallpapers/candidate-${index}.png`,
  name: `candidate-${index}.png`,
  kind: "image",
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

function nativeFixture(initial = DEFAULT_WALLPAPER_CONFIGURATION) {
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
        return true;
      case "wallpaper:migrationStatus":
        return { reason: null, pending: false };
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
      async get() { return { revision, values: configuration }; },
      async patch(fields: Partial<WallpaperConfiguration>, expected: number) {
        if (expected !== revision) throw new Error("Configuration revision conflict.");
        configuration = { ...configuration, ...fields };
        return { revision: ++revision, values: configuration };
      },
    },
    native: { invoke, subscribe: () => () => {} },
  } as unknown as PluginClientContext;
  return {
    context: { controller: new WallpaperController(client), client },
    invoke,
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
        managing={managing}
        selectedIds={new Set()}
        disabled={false}
        onActivate={activate}
        onEmptyFocus={vi.fn()}
        appearance={{ gap: 12, nameGap: 4, fontSize: 16, fontFamily: "sans-serif", primary: "blue",
          foreground: "black", muted: "grey", border: "grey", surface0: "white", surface2: "white",
          radius: 6, smallRadius: 3 }}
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
  return screen.getByRole("button", { name: new RegExp(`candidate-${index}\\.png`) });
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

  it("refreshes the retained candidate when switching the source back to file", async () => {
    const { context, invoke, setAvailable } = nativeFixture({
      ...DEFAULT_WALLPAPER_CONFIGURATION, source: "file", candidateId: candidates[0].candidateId,
    });
    const { controller, client } = context;
    const detach = controller.attach(client);
    const deactivate = controller.activate(client);
    const props: PluginSettingsPageProps = {
      installation: { id: "wallpaper", packageId: "wallpaper", owner: "desktop", version: "0.7.8", generation: 1, enabled: true, declaredCapabilities: [], grantedCapabilities: [] },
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
    try {
      const source = screen.getByRole("combobox");
      await waitFor(() => {
        expect(card(0).textContent).toContain("previewUnavailable");
        expect(controller.getSnapshot().loadStatus).toBe("error");
      });
      fireEvent.change(source, { target: { value: "none" } });
      await waitFor(() => expect(controller.getSnapshot().loadStatus).toBe("idle"));
      expect(invoke.mock.calls.filter(([command]) => command === "wallpaper:setPreviews")).toHaveLength(1);

      setAvailable(0, "restored");
      fireEvent.change(source, { target: { value: "file" } });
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
      view.unmount();
      deactivate();
      detach();
      controller.dispose();
    }
  });
});
