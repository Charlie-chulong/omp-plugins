// @vitest-environment jsdom
import { runInNewContext } from "node:vm";
import { expect, it, onTestFinished, vi } from "vitest";
import { DEFAULT_PET_THEME } from "./activity.js";
import { PET_MENU_HTML } from "./menu-html.js";
import type { PetMenuItem } from "./menu-window.js";

type Item = Omit<PetMenuItem, "run">;

function renderer() {
  // DOMParser produces an inert document: focus needs a live browsing context.
  const parsed = new DOMParser().parseFromString(PET_MENU_HTML, "text/html");
  const frame = document.createElement("iframe");
  document.body.append(frame);
  onTestFinished(() => frame.remove());
  const doc = frame.contentDocument!;
  doc.body.append(parsed.querySelector("main")!);
  let update!: (state: unknown) => void;
  const send = vi.fn();
  const petMenu = { send, onState: (callback: typeof update) => { update = callback; } };
  runInNewContext(parsed.scripts[0].textContent!, { document: doc, window: { petMenu } });
  doc.dispatchEvent(new Event("DOMContentLoaded"));
  let revision = 0;
  const render = (groups: Item[][], sessionVisit?: number) => update({
    theme: DEFAULT_PET_THEME, fontFamily: "", revision: ++revision, sessionVisit, groups,
  });
  const key = (key: string) => {
    doc.dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true }));
    return doc.activeElement?.getAttribute("data-id");
  };
  const button = (id: string) => doc.querySelector<HTMLButtonElement>(`button[data-id="${id}"]`)!;
  return { doc, send, render, key, button };
}

const bubbles = (selected: string): Item[] => [
  { id: "capsule", label: "气泡：毛玻璃胶囊", shortLabel: "胶囊" },
  { id: "comic", label: "气泡：漫画打字机", shortLabel: "漫画" },
].map(item => ({ ...item, segment: "气泡", radio: true, checked: item.id === selected }));

it("merges adjacent radio options only within one group and keeps labels literal", () => {
  const { doc, render, button } = renderer();
  const plain = { id: "top", label: "置顶", checked: true };
  const extra = { id: "extra", segment: "气泡", label: "<img src=x>", radio: true, checked: false };
  render([[...bubbles("comic"), plain, extra], [{ ...extra, id: "next" }]]);
  const rows = doc.querySelectorAll('[role="radiogroup"][aria-label="气泡"]');
  expect([...rows].map(row => row.querySelectorAll('[role="menuitemradio"]').length)).toEqual([2, 1, 1]);
  expect(button("top").getAttribute("role")).toBe("menuitemcheckbox");
  expect(button("top").closest('[role="radiogroup"]')).toBeNull();
  expect(button("extra").textContent).toBe(extra.label);
  expect(doc.querySelector("img")).toBeNull();
});

it("uses full accessible names and reflects the new selection on reopen, including a replay click", () => {
  const { render, button, send } = renderer();
  render([bubbles("capsule")]);
  expect(button("comic").textContent).toBe("漫画");
  expect(button("comic").title).toBe("气泡：漫画打字机");
  expect(button("comic").getAttribute("aria-label")).toBe(button("comic").title);
  expect(button("comic").getAttribute("aria-checked")).toBe("false");
  button("comic").click();
  expect(send).toHaveBeenLastCalledWith("select", "comic", 1);
  render([bubbles("comic")]);
  expect(button("capsule").getAttribute("aria-checked")).toBe("false");
  expect(button("comic").getAttribute("aria-checked")).toBe("true");
  button("comic").click();
  expect(send).toHaveBeenLastCalledWith("select", "comic", 2);
});

it("navigates across three radio rows and wraps through the ordinary actions", () => {
  const { doc, render, key, send } = renderer();
  render([[
    { id: "iris", label: "小Iris", segment: "编队", checked: true },
    { id: "small", label: "小", segment: "尺寸", checked: true },
    ...bubbles("capsule"),
  ], [{ id: "close", label: "关闭", danger: true }]]);
  expect([...doc.querySelectorAll('[role="radiogroup"]')].map(row => row.querySelector('[aria-checked="true"]')?.getAttribute("data-id")))
    .toEqual(["iris", "small", "capsule"]);
  expect(key("Home")).toBe("iris");
  expect(key("ArrowRight")).toBe("small");
  expect(key("ArrowDown")).toBe("capsule");
  expect(key("ArrowLeft")).toBe("small");
  expect(key("ArrowUp")).toBe("iris");
  expect(key("ArrowUp")).toBe("close");
  expect(key("ArrowDown")).toBe("iris");
  expect(key("End")).toBe("close");
  key("Tab");
  key("Escape");
  expect(send.mock.calls.slice(-2)).toEqual([["hide", 1], ["hide", 1]]);
});

it("restores session dots, details and focused identity across a picker reorder", () => {
  const { render, doc, key, button } = renderer();
  render([bubbles("capsule")]);
  const a = { id: "a", label: "A", checked: true, dot: "#468", detail: "工作中" };
  const b = { ...a, id: "b", label: "B", checked: false };
  render([[a, b]], 2);
  key("End");
  render([[b, a]], 2);
  expect(doc.activeElement).toBe(button("b"));
  expect(button("a").querySelector("i")).not.toBeNull();
  expect(button("a").querySelector("small")?.textContent).toBe(a.detail);
  expect(button("a").getAttribute("aria-checked")).toBe("true");
});
