// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { chromium } from "playwright";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PET_ACTIVITY, DEFAULT_PET_THEME } from "./activity.js";
import { derivePetSessionView } from "./session-model.js";
import { PET_STAGE_HTML } from "./stage-html.js";
import { computeStageWindowSize } from "./stage-geometry.js";
import type { DesktopPetTask, DesktopPetTeam, PetBubbleStyle, PetSize } from "./types.js";

const parse = () => new DOMParser().parseFromString(PET_STAGE_HTML, "text/html");

function petAsset(id: string) {
  const manifest = JSON.parse(readFileSync(join(__dirname, "../assets/pets", id, "pet.json"), "utf8"));
  return { ...manifest, id, builtIn: true };
}

const originalAnimation = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "animate");
afterEach(() => {
  vi.restoreAllMocks();
  if (originalAnimation) Object.defineProperty(HTMLCanvasElement.prototype, "animate", originalAnimation);
  else Reflect.deleteProperty(HTMLCanvasElement.prototype, "animate");
});

function renderer(reduced = false, size: PetSize = "medium") {
  const doc = parse();
  const ink = {
    clearRect: vi.fn(), setTransform: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(),
    stroke: vi.fn(), fill: vi.fn(), save: vi.fn(), restore: vi.fn(), bezierCurveTo: vi.fn(), strokeText: vi.fn(), fillText: vi.fn(),
    arc: vi.fn(), ellipse: vi.fn(), translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(), fillRect: vi.fn(), drawImage: vi.fn(),
    quadraticCurveTo: vi.fn(), createLinearGradient: () => ({ addColorStop: vi.fn() }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ink as unknown as CanvasRenderingContext2D);
  const hits: HTMLCanvasElement[] = [];
  Object.defineProperty(HTMLCanvasElement.prototype, "animate", {
    configurable: true, value(this: HTMLCanvasElement) { hits.push(this); return { cancel: vi.fn() }; },
  });
  doc.elementFromPoint = () => null;
  let update!: (value: unknown) => void;
  let point!: (value: { x: number; y: number }) => void;
  let assets!: (list: unknown[]) => void;
  const tasks: DesktopPetTask[] = [];
  const bridge = {
    onState: (fn: typeof update) => { update = fn; }, onAssets: (fn: typeof assets) => { assets = fn; }, onToast: vi.fn(),
    onPointer: (fn: typeof point) => { point = fn; },
    ready: vi.fn(async () => {}), setInteractive: vi.fn(), setStageCollapsed: vi.fn(),
    beginDrag: vi.fn(), dragMove: vi.fn(), endDrag: vi.fn(), showMenu: vi.fn(),
    hideMenu: vi.fn(), showSessionMenu: vi.fn(),
    openAgent: vi.fn(async () => {}), openApp: vi.fn(async () => {}),
    teamCommand: vi.fn(async () => ({ ok: true })),
  };
  let now = 0;
  runInNewContext(doc.scripts[0].textContent!, {
    window: { ompPetStage: bridge, addEventListener: doc.addEventListener.bind(doc) },
    document: doc, innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1,
    addEventListener: vi.fn(), setTimeout: vi.fn(), clearTimeout: vi.fn(), performance: { now: () => now },
    Image: class { naturalWidth = 640; }, Math: Object.assign(Object.create(Math), { random: () => 0 }),
    matchMedia: () => ({ matches: reduced }),
  });
  doc.dispatchEvent(new Event("DOMContentLoaded"));
  const members = ["lead", "worker", "worker", "reviewer"].map((role, index) => ({
    id: String(index), role, name: `${role} ${index}`, phase: "running", petStatus: "running", reviewVerdict: "",
  }));
  const team = {
    cycleNumber: 1, phase: "ready", updatedAt: 0, completedCount: 1, totalCount: 3,
    serverId: "local", leadId: "0", title: "Test", members, canApprove: true,
    messages: [{ seq: 1, text: "<img src=x>", senderId: "0", to: "1", senderName: "lead", toName: "worker 1" }],
    approvals: [{ serverId: "local", agentId: "1", requestId: "req", kind: "question", title: "Choose",
      summary: "<b>literal</b>", options: [{ id: "fast", label: "Fast" }] }],
  };
  const styles = Object.fromEntries(members.map(({ id }) => [id, {
    scale: 1, accent: "#fc92bc", pettedLines: ["Petted " + id], workLines: ["Working " + id],
  }]));
  const theme = { ...DEFAULT_PET_THEME };
  const settings = { bubbleStyle: "capsule" as PetBubbleStyle, showInlineApprovals: true, showTeamMessages: true,
    positionLocked: false, clickThroughEmpty: false };
  function render(time: number, collapsed = false, bubblePreviewSeq = 0) {
    now = time;
    const current = team as unknown as DesktopPetTeam;
    const view = derivePetSessionView([current], tasks, current, collapsed);
    update({
      team, collapsed, labels: DEFAULT_PET_ACTIVITY.labels, petId: "iris", connected: true, tasks: view.tasks, overview: view.overview, theme, settings: { ...settings },
      styles, bubblePreviewSeq,
      metrics: computeStageWindowSize({ size, mode: collapsed ? "single" : "stage", memberCount: members.length, bubbleStyle: settings.bubbleStyle,
        hasSessionSwitcher: true,
        hasApprovals: settings.showInlineApprovals && team.approvals.length > 0 }),
    });
  }
  return { doc, bridge, hits, ink, team, render, styles, theme, settings, point, assets, tasks };
}

function standbyRenderer(size: PetSize = "medium") {
  const view = renderer(false, size);
  view.team.approvals.length = 0;
  for (const member of view.team.members) member.petStatus = member.phase = "idle";
  return view;
}

describe("Team Stage document", () => {
  it("keeps session actions interactive when locked and separate from actor drag and urgent solo alerts", () => {
    const { doc, settings, bridge, tasks, render, point } = renderer();
    settings.clickThroughEmpty = settings.positionLocked = true;
    tasks.push({ serverId: "remote", agentId: "0", title: "处理请求", status: "needs_input", updatedAt: 1 });
    for (const collapsed of [true, false]) {
      render(0, collapsed);
      const picker = doc.getElementById("sessionPicker")!, badge = doc.getElementById("sessionBadge")!;
      expect(badge.textContent).toBe("+1");
      expect(badge.classList.contains("pending")).toBe(true);
      expect(picker.title).toContain("1 个待确认");
      doc.elementFromPoint = () => badge;
      point({ x: 1, y: 1 });
      expect(bridge.setInteractive).toHaveBeenLastCalledWith(true);
      badge.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      badge.click();
      expect(bridge.showSessionMenu).toHaveBeenCalled();
      expect(bridge.hideMenu).not.toHaveBeenCalled();
      const open = doc.getElementById("sessionOpen")!, toggle = doc.getElementById("expand")!;
      expect(open.hidden || toggle.hidden).toBe(false);
      expect(toggle.textContent).toBe(collapsed ? "展开 4人" : "收起");
      open.click();
      expect(bridge.openAgent).toHaveBeenLastCalledWith("local", "0");
      toggle.click();
      expect(bridge.setStageCollapsed).toHaveBeenLastCalledWith(!collapsed);
    }
    expect(bridge.beginDrag).not.toHaveBeenCalled();
  });

  it("shows the compact bar below actors and subtitles without displacing a small pet", async () => {
    const browser = await chromium.launch({ channel: "chromium" });
    try {
      const page = await browser.newPage({ reducedMotion: "reduce" });
      const { team, settings, theme, styles } = renderer();
      team.members.length = 3;
      team.approvals.length = team.messages.length = 0;
      team.title = "修复 <img> 桌面登录".repeat(15);
      settings.bubbleStyle = "subtitle";
      const current = team as unknown as DesktopPetTeam;
      const tasks: DesktopPetTask[] = [{ serverId: "remote", agentId: "0", title: "处理请求", status: "needs_input", updatedAt: 1 }];
      await page.evaluate(() => {
        Object.assign(window, { ompPetStage: {
          onState: (fn: unknown) => Object.assign(window, { update: fn }), onAssets() {}, onPointer() {}, onToast() {},
          async ready() {}, setInteractive() {},
        } });
      });
      await page.setContent(PET_STAGE_HTML);
      let bubblePreviewSeq = 0;
      for (const collapsed of [true, false]) {
        let firstFoot;
        for (const hasSessionSwitcher of [false, true]) {
          const { overview, tasks: effective } = derivePetSessionView([current], tasks, current, collapsed);
          const metrics = computeStageWindowSize({ size: "small", mode: collapsed ? "single" : "stage", memberCount: 3,
            bubbleStyle: "subtitle", hasApprovals: false, hasSessionSwitcher });
          await page.setViewportSize({ width: metrics.width, height: metrics.height });
          await page.evaluate(state => Reflect.get(window, "update")(state), {
            team, styles, settings, theme, metrics, overview: hasSessionSwitcher ? overview : null, collapsed, tasks: effective, labels: DEFAULT_PET_ACTIVITY.labels,
            connected: true, bubblePreviewSeq: ++bubblePreviewSeq,
          });
          const actor = (await page.locator(collapsed ? ".actor" : ".lead").boundingBox())!;
          const foot = [actor.x + actor.width / 2, actor.y + actor.height];
          if (firstFoot) expect(foot).toEqual(firstFoot);
          else firstFoot = foot;
          if (!hasSessionSwitcher) {
            expect(await page.locator("#sessions").isVisible()).toBe(false);
            continue;
          }
          const dock = (await page.locator("#sessions").boundingBox())!;
          const caption = (await page.locator(".subtitle").first().boundingBox())!;
          expect(dock.y).toBeGreaterThan(foot[1]);
          expect(dock.x).toBeGreaterThanOrEqual(0);
          expect(dock.x + dock.width).toBeLessThanOrEqual(metrics.width);
          expect(dock.y + dock.height).toBeLessThanOrEqual(metrics.height);
          expect(dock.height).toBe(28);
          expect(caption.y + caption.height).toBeLessThan(dock.y);
          if (!collapsed) {
            const names = await page.locator(".name").evaluateAll(nodes => nodes.map(el => el.getBoundingClientRect().bottom));
            expect(Math.max(...names)).toBeLessThan(caption.y);
          }
          expect(await page.locator("#sessionTitle img").count()).toBe(0);
          expect(await page.locator("#sessionTitle").evaluate(el => el.clientWidth)).toBeGreaterThan(20);
          expect(await page.locator("#sessionStatus").textContent()).toBe(collapsed ? "1/3" : "第1轮 · 1/3");
        }
      }
    } finally { await browser.close(); }
  }, 20_000);

  it("shows each real name once and uses the team name or badge rather than the task as speaker", () => {
    const { doc, team, styles, render, settings } = renderer(true);
    Object.assign(team.members[0], { teamName: "基米王", name: "开发桌宠" });
    Object.assign(team.members[1], { name: "小青龙" });
    Object.assign(styles[0], { badgeText: "基米王" });
    Object.assign(styles[1], { badgeText: "小青龙" });
    settings.bubbleStyle = "comic";
    render(0, false, 1);
    expect(doc.querySelector(".lead .name span")!.textContent).toBe("基米王");
    expect(doc.querySelector(".lead .name b")!.textContent).toBe("开发桌宠");
    expect(doc.querySelector(".lead .speaker")!.textContent).toBe("基米王");
    const worker = doc.querySelector(".actor:not(.lead) .name")!;
    expect(worker.textContent).toBe("小青龙");
    expect(worker.querySelector("i")).not.toBeNull();
    expect(worker.querySelector("b")).toBeNull();
    team.members[1].name = "修复气泡";
    settings.bubbleStyle = "subtitle";
    render(400, false, 2);
    render(850, false, 2);
    expect([...doc.querySelectorAll(".subtitle b")].map(b => b.textContent)).toEqual(["基米王", "小青龙"]);
    team.members[0].name = "基米王";
    render(900);
    expect(doc.querySelector(".lead .name b")).toBeNull();
    settings.bubbleStyle = "comic";
    render(1000, true, 3);
    expect(doc.querySelector(".speaker")!.textContent).toBe("基米王");
  });

  it("dismisses a popup before a press on a control and never drags the control", () => {
    const { doc, render, bridge } = renderer();
    render(0);
    const control = doc.querySelector(".name b")!;
    doc.elementFromPoint = () => control;
    control.addEventListener("pointerdown", e => e.stopPropagation());
    control.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    expect(bridge.hideMenu).toHaveBeenCalledOnce();
    const approval = doc.querySelector("#choices button")!;
    doc.elementFromPoint = () => approval;
    for (const type of ["pointerdown", "pointermove", "pointerup"]) {
      approval.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: type === "pointerdown" ? 0 : 12 }));
    }
    expect(bridge.beginDrag).not.toHaveBeenCalled();
    expect(doc.querySelector(".speech:not([hidden])")).toBeNull();
  });

  it.each(["pointerup", "pointercancel", "mouseup", "pointermove", "Escape", "lock"])("keeps dragging after capture loss until %s", end => {
    const { doc, render, bridge, point, settings } = renderer();
    settings.clickThroughEmpty = true;
    render(0);
    const deck = doc.querySelector(".deck")!;
    doc.elementFromPoint = () => deck;
    doc.querySelector(".sprite")!.setPointerCapture = vi.fn();
    const send = (type: string, clientX: number, buttons = 1) =>
      deck.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX, buttons, screenX: clientX }), { pointerId: 1, pointerType: "mouse" }));
    send("pointerdown", 0);
    send("pointermove", 4);
    send("lostpointercapture", 4);
    doc.elementFromPoint = () => null;
    point({ x: -10, y: -10 });
    expect(bridge.setInteractive).toHaveBeenLastCalledWith(true);
    expect(bridge.endDrag).not.toHaveBeenCalled();
    send("pointermove", 12);
    expect(bridge.dragMove).toHaveBeenLastCalledWith({ clientX: 12, screenX: 12, clientY: 0, screenY: 0 });
    if (end === "lock") { settings.positionLocked = true; render(1); }
    else if (end === "Escape") doc.dispatchEvent(new KeyboardEvent("keydown", { key: end }));
    else send(end, 12, 0);
    expect(doc.querySelector(".dragging")).toBeNull();
    expect(bridge.endDrag).toHaveBeenCalledTimes(1);
    expect(doc.querySelector(".speech:not([hidden])")).toBeNull();
    expect(bridge.setInteractive).toHaveBeenLastCalledWith(false);
  });

  it.each([".sprite", ".deck", ".ground", ".halo"])("starts a touch drag on %s with frozen screen coordinates and no capture", selector => {
    const { doc, render, bridge } = renderer();
    render(0);
    const surface = doc.querySelector(".lead " + selector)!;
    doc.elementFromPoint = () => surface;
    for (const clientX of [0, 3, 4, 7]) {
      surface.dispatchEvent(Object.assign(new MouseEvent(clientX ? "pointermove" : "pointerdown",
        { bubbles: true, clientX, button: -1 }), { pointerId: 2, pointerType: "touch" }));
    }
    expect(bridge.beginDrag).toHaveBeenCalledWith({ clientX: 4, clientY: 0, screenX: 0, screenY: 0, pointerType: "touch" });
    expect(bridge.dragMove).toHaveBeenLastCalledWith({ clientX: 7, clientY: 0, screenX: 0, screenY: 0 });
  });

  it("accepts first touch without hover even on an empty single-pet canvas", () => {
    const { doc, render, bridge, point } = renderer();
    render(0, true);
    point({ x: -1, y: -1 });
    expect(bridge.setInteractive).toHaveBeenLastCalledWith(true);
    const canvas = doc.querySelector(".sprite")!;
    doc.elementFromPoint = () => canvas;
    for (const clientX of [0, 4]) {
      canvas.dispatchEvent(Object.assign(new MouseEvent(clientX ? "pointermove" : "pointerdown",
        { bubbles: true, clientX }), { pointerId: 4, pointerType: "touch" }));
    }
    expect(bridge.beginDrag).toHaveBeenCalledTimes(1);
    expect(doc.getElementById("bubble")!.hidden).toBe(false);
    canvas.dispatchEvent(Object.assign(new MouseEvent("pointerup", { bubbles: true }), { pointerId: 4, pointerType: "touch" }));
    render(4500, true);
    expect(doc.getElementById("bubble")!.hidden).toBe(true);
  });

  it("gives idle single-pet touches a temporary heart and a read-only caption", () => {
    const { doc, render, settings, bridge } = standbyRenderer();
    settings.bubbleStyle = "subtitle";
    render(0, true);
    const canvas = doc.querySelector(".sprite")!;
    expect(doc.querySelector(".micro:not([hidden])")).toBeNull();
    doc.elementFromPoint = () => canvas;
    for (const type of ["pointerdown", "pointerup"]) {
      canvas.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true }), { pointerId: 5, pointerType: "touch" }));
    }
    expect(doc.querySelector(".micro:not([hidden])")?.textContent).toBe("♥");
    doc.querySelector<HTMLElement>(".subtitle")!.click();
    expect(bridge.openAgent).not.toHaveBeenCalled();
    render(900, true);
    render(1200, true);
    expect(doc.querySelector(".micro:not([hidden])")).toBeNull();
    expect(doc.querySelector(".subtitle")).not.toBeNull();
    render(4500, true);
    expect(doc.querySelector(".subtitle")).toBeNull();
  });

  it("updates theme and drag policy without disabling the context menu", () => {
    const { doc, render, settings, theme, bridge } = renderer();
    render(0);
    const deck = doc.querySelector(".deck")!;
    doc.elementFromPoint = () => deck;
    const drag = () => {
      for (const type of ["pointerdown", "pointermove", "pointerup"]) {
        deck.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, buttons: type === "pointerup" ? 0 : 1,
          screenX: type === "pointerdown" ? 0 : 20 }), { pointerId: 1, pointerType: "mouse" }));
      }
    };
    drag();
    expect(bridge.beginDrag).toHaveBeenCalledTimes(1);
    settings.positionLocked = true;
    theme.mode = "light";
    theme.surface = "#fffaf8";
    render(1);
    expect(doc.documentElement.style.getPropertyValue("--surface")).toBe("#fffaf8");
    expect(doc.documentElement.style.colorScheme).toBe("light");
    drag();
    expect(bridge.beginDrag).toHaveBeenCalledTimes(1);
    deck.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    expect(bridge.showMenu).toHaveBeenCalledTimes(1);
  });

  it("distinguishes working members from the roster total across pages", () => {
    const { doc, team, render, styles } = renderer();
    for (let i = 4; i < 13; i++) {
      team.members.push({ ...team.members[1], id: String(i), name: `worker ${i}` });
      styles[i] = styles[1];
    }
    team.members[0].petStatus = "idle";
    render(0, true);
    expect(doc.getElementById("expand")!.title).toContain("12人干活");
    render(1);
    const page = doc.getElementById("roster")!;
    expect(page.hidden).toBe(false);
    expect(page.textContent).toContain("第 1/2 页 · 共 13 人");
    expect(doc.querySelectorAll(".sprite")).toHaveLength(12);
    const leadPosition = () => {
      const { left, top } = doc.querySelector<HTMLElement>(".lead")!.style;
      return { left, top };
    };
    const initial = leadPosition();
    page.click();
    expect(page.textContent).toContain("第 2/2 页 · 共 13 人");
    expect(doc.querySelectorAll(".sprite")).toHaveLength(2);
    expect(leadPosition()).toEqual(initial);
  });

  it("reflects delegated work on the single pet but opens the lead only from the dock", () => {
    const { doc, render, ink, assets, team, bridge, settings, tasks } = standbyRenderer();
    Object.assign(team.members[1], { phase: "completed", petStatus: "ready" });
    Object.assign(team.members[2], { phase: "running", petStatus: "running" });
    const iris = JSON.parse(readFileSync(join(__dirname, "../assets/pets/iris/pet.json"), "utf8"));
    assets([{ ...iris, id: "iris", builtIn: true }]);
    render(0, true);
    expect(doc.getElementById("bubble")!.textContent).toBe(DEFAULT_PET_ACTIVITY.labels.running);
    expect(ink.drawImage.mock.lastCall![2]).toBe(iris.animations.running.row * iris.frameHeight);
    render(6000, true);
    expect(doc.getElementById("bubble")!.hidden).toBe(true);
    render(30_000, true);
    expect(doc.getElementById("bubble")!.hidden).toBe(false);
    expect(ink.drawImage.mock.lastCall![2]).toBe(iris.animations.running.row * iris.frameHeight);
    settings.bubbleStyle = "subtitle";
    tasks.push({ serverId: "local", agentId: "0", status: "ready", title: "Lead", updatedAt: 0 });
    render(30_001, true);
    expect(doc.querySelector<HTMLElement>(".micro:not([hidden])")?.dataset.status).toBe("running");
    const sprite = doc.querySelector(".sprite")!;
    doc.elementFromPoint = () => sprite;
    sprite.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(bridge.openAgent).not.toHaveBeenCalled();
    doc.getElementById("sessionOpen")!.click();
    expect(bridge.openAgent).toHaveBeenCalledWith("local", "0");
    Object.assign(team.members[2], { phase: "completed", petStatus: "ready" });
    render(30_002, true);
    expect(doc.querySelector<HTMLElement>(".micro")!.dataset.status).toBe("ready");
    expect(doc.querySelector(".subtitle span")?.textContent).toBe(DEFAULT_PET_ACTIVITY.labels.ready);
  });

  it.each(["queued", "starting", "running", "waiting_children"])("drives persona speech for a %s member without a main task", phase => {
    const { doc, render, assets, team } = standbyRenderer();
    team.members[1].phase = phase;
    const manifest = JSON.parse(readFileSync(join(__dirname, "../assets/pets/persona-codex/pet.json"), "utf8"));
    assets([{ ...manifest, id: "iris" }]);
    render(0, true);
    const rule = manifest.bubble.states.running;
    render(rule.delayMs, true);
    expect(doc.getElementById("bubble")!.title).toBe(rule.messages[0]);
  });

  it("keeps urgent alerts ahead of collapsed team work without turning their micro states into navigation", () => {
    const { doc, render, team, tasks, settings, bridge } = standbyRenderer();
    settings.bubbleStyle = "subtitle";
    team.phase = "running";
    render(0, true);
    const status = doc.querySelector<HTMLElement>(".micro")!;
    expect(status.dataset.status).toBe("running");
    Object.assign(team, { reviewGate: { state: "blocked" } });
    render(1, true);
    expect(status.dataset.status).toBe("blocked");
    tasks.push({ serverId: "other", agentId: "0", status: "needs_input", title: "Other", updatedAt: 1 });
    render(2, true);
    expect(status.dataset.status).toBe("needs_input");
    status.click();
    expect(bridge.openAgent).not.toHaveBeenCalled();
    tasks.length = 0;
    team.members[1].petStatus = "needs_input";
    render(3, true);
    status.click();
    expect(bridge.openAgent).not.toHaveBeenCalled();
    expect(status.dataset.status).toBe("needs_input");
  });

  it("keeps typing on the running atlas row while a work caption is showing", () => {
    const { doc, ink, render, assets, tasks } = standbyRenderer();
    tasks.push({ status: "running", agentId: "solo", serverId: "local", title: "Solo", updatedAt: 0 });
    assets([{ id: "iris", builtIn: true, frameWidth: 160, frameHeight: 160,
      animations: { running: { row: 1, frames: 4, fps: 6 }, ready: { row: 3, frames: 4, fps: 4 } } }]);
    render(0, true);
    const bubble = doc.getElementById("bubble")!;
    const status = bubble.textContent;
    render(30_000, true);
    expect(bubble.hidden).toBe(false);
    expect(bubble.textContent).not.toBe(status);
    expect(ink.drawImage.mock.lastCall![2]).toBe(160);
    render(35_000, true);
    expect(bubble.classList.contains("leaving")).toBe(true);
    render(35_250, true);
    expect(bubble.hidden).toBe(true);
  });

  it("pets the lead on repeat clicks, keeps speech interactive for hover, and opens only the member name", async () => {
    const browser = await chromium.launch({ channel: "chromium" });
    try {
      const { team, styles, theme, settings } = renderer();
      team.members.length = 3;
      team.approvals.length = 0;
      settings.clickThroughEmpty = true;
      const metrics = computeStageWindowSize({ size: "small", mode: "stage", memberCount: 3, hasApprovals: false });
      const page = await browser.newPage({ viewport: { width: metrics.width, height: metrics.height } });
      await page.clock.install();
      const opened: string[][] = [], interactive: boolean[] = [];
      await page.exposeFunction("openAgent", (...args: string[]) => opened.push(args));
      await page.exposeFunction("setInteractive", (value: boolean) => interactive.push(value));
      await page.evaluate(state => {
        Object.assign(window, { ompPetStage: {
          onState: (update: (value: typeof state) => void) => update(state),
          onAssets() {}, onPointer() {}, onToast() {}, hideMenu() {}, async ready() {},
          openAgent: Reflect.get(window, "openAgent"), setInteractive: Reflect.get(window, "setInteractive"),
        } });
      }, { team, styles, theme, settings, metrics, labels: {}, tasks: [] });
      await page.setContent(PET_STAGE_HTML);
      const sprite = page.locator(".lead .sprite");
      await sprite.hover();
      await page.clock.fastForward(1000);
      expect(await page.locator("#bar, #inspect, #drawer").count()).toBe(0);
      expect(interactive.at(-1)).toBe(true);
      await page.mouse.move(1, 1);
      await expect.poll(() => interactive.at(-1)).toBe(false);
      await sprite.click();
      expect(await page.locator(".lead .speech:visible").textContent()).toBe("Petted 0");
      expect(opened).toEqual([]);
      await sprite.dblclick();
      await page.mouse.move(1, 1);
      await expect.poll(() => interactive.at(-1)).toBe(false);
      const speech = page.locator(".lead .speech");
      await speech.hover();
      await expect.poll(() => interactive.at(-1)).toBe(true);
      expect(await speech.evaluate(el => getComputedStyle(el).cursor)).toBe("default");
      await speech.dblclick();
      await page.locator(".name").filter({ hasText: "worker 2" }).click();
      await expect.poll(() => opened).toEqual([["local", "2"]]);
    } finally {
      await browser.close();
    }
  }, 20_000);

  it("clamps both viewport edges but keeps each rendered pointer directly above its speaker", async () => {
    const browser = await chromium.launch({ channel: "chromium" });
    try {
      const { team, styles, theme, settings } = renderer();
      team.members.length = 3;
      team.approvals.length = 0;
      const metrics = computeStageWindowSize({ size: "small", mode: "stage", memberCount: 3, hasApprovals: false });
      const page = await browser.newPage({ viewport: { width: metrics.width, height: metrics.height }, reducedMotion: "reduce" });
      await page.evaluate(() => {
        Object.assign(window, { ompPetStage: {
          onState: (update: unknown) => Object.assign(window, { update }),
          onAssets() {}, onPointer() {}, onToast() {}, setInteractive() {}, async ready() {},
        } });
      });
      await page.setContent(PET_STAGE_HTML);
      const state = { team, styles, theme, settings, metrics, labels: DEFAULT_PET_ACTIVITY.labels, tasks: [] };
      await page.evaluate(state => Reflect.get(window, "update")(state), state);
      for (const style of ["capsule", "comic"] as const) {
        settings.bubbleStyle = style;
        const text = "这条很长的消息需要截断，完整内容仍然应该保留在提示里。".repeat(5);
        const seq = team.messages.at(-1)!.seq + 1;
        team.messages = ["1", "2"].map((senderId, i) => ({ ...team.messages[0], seq: seq + i, senderId, text }));
        await page.evaluate(state => Reflect.get(window, "update")(state), state);
        const panes = await page.locator(".speech:visible").evaluateAll(nodes => nodes.map(el => {
          const rect = el.getBoundingClientRect();
          const sprite = el.parentElement!.querySelector(".sprite")!.getBoundingClientRect();
          const path = el.querySelector("path")!;
          const length = path.getTotalLength();
          let tip = path.getPointAtLength(0);
          for (let i = 0; i < length; i += 0.2) {
            const p = path.getPointAtLength(i);
            if (p.y > tip.y) tip = p;
          }
          return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.top + tip.y,
            spriteTop: sprite.top, delta: rect.left + tip.x - sprite.left - sprite.width / 2,
            title: el.getAttribute("title"), overflow: getComputedStyle(el.querySelector(".line")!).overflow };
        }));
        expect(panes).toHaveLength(2);
        expect(panes[0].left).toBeCloseTo(6);
        expect(panes[1].right).toBeCloseTo(metrics.width - 6);
        for (const p of panes) {
          expect(Math.abs(p.delta)).toBeLessThan(0.5);
          expect(p.top).toBeGreaterThan(0);
          expect(p.bottom).toBeLessThan(p.spriteTop);
          expect(p.title).toBe(text);
          expect(p.overflow).toBe("hidden");
        }
      }
    } finally {
      await browser.close();
    }
  }, 20_000);

  it("allows only the nonce script and local sprite sources, without network or nested content", () => {
    const doc = parse();
    const csp = doc.querySelector<HTMLMetaElement>('meta[http-equiv="Content-Security-Policy"]')!.content;
    const directives = Object.fromEntries(csp.split(";").map((rule) => {
      const [key, ...values] = rule.trim().split(/\s+/);
      return [key, values];
    }));
    for (const key of ["default-src", "connect-src", "object-src", "frame-src", "form-action", "base-uri"]) {
      expect(directives[key]).toEqual(["'none'"]);
    }
    expect(doc.scripts).toHaveLength(1);
    expect(doc.scripts[0].nonce).toBeTruthy();
    expect(directives["script-src"]).toEqual([`'nonce-${doc.scripts[0].nonce}'`]);
    expect(directives["img-src"]).toEqual(["data:"]);
  });

  it("switches from one pet to a team and responds through only the exposed bridge", () => {
    const { doc, render, bridge } = renderer();
    render(0, true);
    expect(doc.querySelectorAll(".sprite")).toHaveLength(1);
    expect(doc.getElementById("approval")!.hidden).toBe(true);
    doc.getElementById("expand")!.click();
    expect(bridge.setStageCollapsed).toHaveBeenCalledWith(false);
    render(1);
    expect(doc.querySelectorAll(".sprite")).toHaveLength(4);
    expect(doc.getElementById("approval")!.hidden).toBe(false);
    expect(doc.getElementById("request")!.textContent).toContain("<b>literal</b>");
    doc.querySelector<HTMLButtonElement>("#choices button")!.click();
    expect(bridge.teamCommand).toHaveBeenCalledWith({ kind: "agent.respondPermission", serverId: "local", agentId: "1",
      requestId: "req", optionId: "fast", allow: true });
    expect(doc.querySelector<HTMLButtonElement>("#choices button")!.disabled).toBe(true);
    doc.querySelector<HTMLButtonElement>("#approval > button")!.click();
    expect(bridge.openAgent).toHaveBeenCalledWith("local", "1");
  });

  it("centers the lead between two full-sized workers in a compact small stage", () => {
    const { doc, team, render } = renderer(false, "small");
    team.members.length = 3;
    team.approvals.length = 0;
    render(0);
    const actors = [...doc.querySelectorAll<HTMLElement>(".actor")];
    expect(actors.map(box => box.classList.contains("lead"))).toEqual([false, true, false]);
    expect(actors.map(box => parseFloat(box.style.width))).toEqual([112, 112, 112]);
    expect(actors.map(box => parseFloat(box.style.left) + parseFloat(box.style.width) / 2)).toEqual([92, 252, 412]);
  });

  it("keeps Iris silent between task changes, notices a new first task and replays only on a new sequence", () => {
    const { doc, tasks, render } = standbyRenderer();
    render(0, true);
    const bubble = doc.getElementById("bubble")!;
    expect(bubble.hidden).toBe(true);
    tasks.push({ status: "running", agentId: "a", serverId: "local", title: "A", updatedAt: 0 });
    render(100, true);
    expect(bubble.hidden).toBe(false);
    expect(bubble.textContent).toBe(DEFAULT_PET_ACTIVITY.labels.running);
    tasks[0].title = "Renamed";
    render(4400, true);
    expect(bubble.classList.contains("leaving")).toBe(true);
    render(4600, true);
    expect(bubble.hidden).toBe(true);
    tasks[0].agentId = "b";
    render(4700, true);
    expect(bubble.hidden).toBe(false);
    tasks[0].status = "blocked";
    render(4800, true);
    expect(bubble.title).toBe(DEFAULT_PET_ACTIVITY.labels.blocked);
    render(4900, true, 1);
    expect(bubble.title).not.toBe(DEFAULT_PET_ACTIVITY.labels.blocked);
    render(9700, true, 1);
    expect(bubble.hidden).toBe(true);
    render(9800, true, 2);
    expect(bubble.hidden).toBe(false);
  });

  it.each(["persona-claude", "persona-gemini", "persona-codex"])("applies %s appearance and timing to single speech", id => {
    const { assets, doc, render } = standbyRenderer("small");
    const manifest = JSON.parse(readFileSync(join(__dirname, "../assets/pets", id, "pet.json"), "utf8"));
    const { appearance, states } = manifest.bubble;
    assets([{ ...manifest, id: "iris" }]);
    render(0, true);
    const bubble = doc.getElementById("bubble")!;
    expect(bubble.hidden).toBe(true);
    render(states.idle.delayMs, true);
    expect(bubble.hidden).toBe(false);
    expect(bubble.title).toBe(states.idle.messages[0]);
    expect(bubble.dataset.shape).toBe(appearance.shape);
    for (const key of ["border", "background", "foreground"]) {
      expect(bubble.style.getPropertyValue(`--bubble-${key}`)).toBe(appearance[key]);
    }
    expect(parseFloat(bubble.style.maxWidth)).toBe(204);
    render(states.idle.delayMs + states.idle.durationMs, true);
    render(states.idle.delayMs + states.idle.durationMs + 250, true);
    expect(bubble.hidden).toBe(true);
  });

  it("previews the lead then one member even when messages are off; switching styles cancels the old reply", () => {
    const { doc, render, settings } = renderer();
    settings.showTeamMessages = false;
    render(0);
    render(5, false, 1);
    expect(doc.querySelector(".lead .speech:not([hidden])")?.textContent).toBe("Working 0");
    expect(doc.querySelectorAll(".speech:not([hidden])")).toHaveLength(1);
    settings.bubbleStyle = "subtitle";
    render(250, false, 2);
    render(405, false, 2);
    expect(doc.querySelectorAll(".speech:not([hidden])")).toHaveLength(0);
    expect(doc.querySelectorAll("#subtitles .subtitle")).toHaveLength(1);
    render(650, false, 2);
    expect([...doc.querySelectorAll("#subtitles .subtitle span")].map(el => el.textContent)).toEqual(["Working 0", "Working 1"]);
    render(5400, false, 2);
    expect(doc.querySelectorAll(".subtitle")).toHaveLength(0);
  });

  it("keeps the newest two subtitles and fades them without clearing live micro states", () => {
    const { doc, render, team, bridge, settings } = renderer();
    settings.bubbleStyle = "subtitle";
    team.members[1].petStatus = "needs_input";
    team.members[2].petStatus = "blocked";
    team.members[3].petStatus = "ready";
    render(0);
    expect([...doc.querySelectorAll(".micro:not([hidden])")].map(el => el.textContent)).toEqual(["?", "•••", "!", "✓"]);
    for (let i = 0; i < 3; i++) {
      Object.assign(team.messages[0], { seq: i + 2, text: "Line " + i, senderId: String(i) });
      render(100 + i * 100);
    }
    const rows = [...doc.querySelectorAll<HTMLElement>("#subtitles .subtitle")];
    expect(rows.map(el => el.querySelector("span")!.textContent)).toEqual(["Line 1", "Line 2"]);
    rows[0].click();
    expect(bridge.openAgent).not.toHaveBeenCalled();
    render(4400);
    expect(rows[0].classList.contains("leaving")).toBe(true);
    expect(rows[1].classList.contains("leaving")).toBe(false);
    render(4800);
    expect(doc.querySelector(".subtitle")).toBeNull();
    expect(doc.querySelectorAll(".micro:not([hidden])")).toHaveLength(4);
  });

  it.each([false, true])("keeps voice content readable but inert with pass-through on (collapsed=%s)", collapsed => {
    const { doc, settings, render, point, bridge } = renderer();
    settings.clickThroughEmpty = true;
    for (const [style, selectors] of [
      ["capsule", [collapsed ? "#bubble" : ".lead .speech"]],
      ["subtitle", [".micro", ".subtitle"]],
    ] as const) {
      settings.bubbleStyle = style;
      render(0, collapsed, style === "capsule" ? 1 : 2);
      for (const selector of selectors) {
        const voice = doc.querySelector<HTMLElement>(selector)!;
        expect(voice.hidden).toBe(false);
        expect(voice.title).toBeTruthy();
        expect(voice.matches("button, [role=button], [tabindex]")).toBe(false);
        doc.elementFromPoint = () => null;
        point({ x: 0, y: 0 });
        expect(bridge.setInteractive).toHaveBeenLastCalledWith(false);
        const child = voice.querySelector<HTMLElement>("span,i") ?? voice;
        doc.elementFromPoint = () => child;
        point({ x: 1, y: 1 });
        expect(bridge.setInteractive).toHaveBeenLastCalledWith(true);
        for (const type of ["pointerdown", "pointermove", "pointerup", "click", "dblclick"]) {
          child.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: type === "pointerdown" ? 0 : 20 }));
        }
      }
    }
    expect(bridge.openAgent).not.toHaveBeenCalled();
    expect(bridge.openApp).not.toHaveBeenCalled();
    expect(bridge.beginDrag).not.toHaveBeenCalled();
  });

  it("types complete graphemes, keeps the full title, and suppresses PASS until the reviewer's words have faded", () => {
    const { doc, render, settings, team, ink } = renderer();
    settings.bubbleStyle = "comic";
    team.members[3].reviewVerdict = "pass";
    render(0);
    ink.fillText.mockClear();
    Object.assign(team.messages[0], { seq: 2, senderId: "3", text: "A\u0301确认!" });
    render(100);
    const pane = doc.querySelector<HTMLElement>(".comic:not([hidden])")!;
    const line = pane.querySelector(".line")!;
    expect(pane.title).toBe("A\u0301确认!");
    expect(line.textContent).toBe("A\u0301");
    render(138);
    expect(line.textContent).toBe("A\u0301确");
    render(300);
    expect(line.textContent).toBe(pane.title);
    expect(ink.fillText).not.toHaveBeenCalled();
    render(3300);
    expect(pane.classList.contains("leaving")).toBe(true);
    render(3600);
    expect(pane.hidden).toBe(true);
    expect(ink.fillText).toHaveBeenCalledWith(expect.stringContaining("PASS"), expect.any(Number), expect.any(Number));
  });

  it("shows the final comic line immediately when motion is reduced", () => {
    const { doc, render, settings, team } = renderer(true);
    settings.bubbleStyle = "comic";
    render(0);
    team.messages[0].seq++;
    render(1);
    expect(doc.querySelector(".comic .line")?.textContent).toBe(team.messages[0].text);
  });

  it("animates a new cycle's first message without carrying over old flights", () => {
    const { doc, render, team, ink } = renderer();
    render(0);
    team.messages[0].seq = 5;
    render(10);
    expect(doc.querySelector(".speech:not([hidden])")?.textContent).toBe("<img src=x>");
    expect(doc.querySelector(".speech img")).toBeNull();
    team.cycleNumber = 2;
    team.messages[0].seq = 1;
    team.messages[0].text = "Second cycle";
    ink.arc.mockClear();
    render(20);
    expect(doc.querySelector(".speech:not([hidden])")?.textContent).toBe("Second cycle");
    expect(ink.arc).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])("draws a free hand from the first review and block frames (reduced=%s)", reduced => {
    const { render, team, assets, ink } = renderer(reduced);
    const iris = petAsset("iris");
    assets([iris]);
    for (const [verdict, start, period] of [["", 0, 1800], ["block", 1800, 1200]] as const) {
      team.members[3].reviewVerdict = verdict;
      const frames = new Set<number>();
      for (const step of [0, .15, .28, .4, .48, .85]) {
        render(start + step * period);
        const [, x, y] = ink.drawImage.mock.lastCall!;
        expect(y).toBe(iris.animations.needs_input.row * iris.frameHeight);
        frames.add(x);
      }
      expect(frames.size === 1).toBe(reduced);
    }
  });

  it.each([false, true])("makes the target cower before the first frame, then restores its own pose on interaction and pass (reduced=%s)", reduced => {
    const { render, team, assets, ink, doc, styles } = renderer(reduced);
    const target = petAsset("persona-gemini");
    const reviewer = petAsset("persona-reviewer");
    assets([{ ...target, spriteUrl: "target" }, { ...reviewer, spriteUrl: "reviewer" }]);
    Object.assign(styles[1], { descriptorId: target.id });
    Object.assign(styles[3], { descriptorId: reviewer.id });
    Object.assign(team.members[1], { phase: "completed", petStatus: "ready" });
    team.members.splice(2, 1);
    const row = (id: string) => ink.drawImage.mock.calls.findLast(([image]) => image.src === id)![2] / target.frameHeight;
    const touch = (selector: string) => {
      const sprite = doc.querySelector(selector)!;
      doc.elementFromPoint = () => sprite;
      for (const type of ["pointerdown", "pointerup"]) {
        sprite.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true }), { pointerId: 5, pointerType: "touch" }));
      }
      doc.elementFromPoint = () => null;
    };
    render(0);
    expect(row("target")).toBe(target.animations.blocked.row);
    touch(".actor:has(.name[title^='worker']) .sprite");
    expect(row("target")).toBe(target.animations.ready.row);
    render(900);
    expect(row("target")).toBe(target.animations.blocked.row);
    touch(".actor:has(.name[title^='reviewer']) .sprite");
    expect(row("reviewer")).toBe(reviewer.animations.ready.row);
    expect(row("target")).toBe(target.animations.ready.row);
    render(1800);
    expect(row("reviewer")).toBe(reviewer.animations.needs_input.row);
    expect(row("target")).toBe(target.animations.blocked.row);
    team.members[2].reviewVerdict = "pass";
    render(1900);
    expect(row("target")).toBe(target.animations.ready.row);
  });

  it("uses a distinct ready or idle pose for a custom skin sharing its input and running row", () => {
    const { render, assets, ink } = renderer();
    const custom = { ...petAsset("iris"), builtIn: false };
    const { running, ready, idle } = custom.animations;
    custom.animations.needs_input = running;
    assets([custom]);
    render(0);
    expect(ink.drawImage.mock.lastCall![2]).toBe(ready.row * custom.frameHeight);
    custom.animations.ready = running;
    assets([custom]);
    render(400);
    expect(ink.drawImage.mock.lastCall![2]).toBe(idle.row * custom.frameHeight);
  });

  it.each([
    ["single-row reviewer", true, false, 1],
    ["single-row target", false, true, 1],
    ["both single-row", true, true, 1],
    ["both sharing two rows", true, true, 2],
  ] as const)("keeps the swing and the worker's flinch with %s", (_, useReviewer, useTarget, rows) => {
    const { render, team, styles, assets, hits, ink, doc } = renderer();
    const shared = { row: 0, frames: 1, fps: 1 };
    const custom = {
      ...petAsset("iris"), builtIn: false,
      animations: { idle: shared, running: shared, needs_input: shared, ready: { ...shared, row: rows - 1 }, blocked: shared },
    };
    assets([petAsset("iris"), { ...custom, id: "worker", spriteUrl: "worker" }, { ...custom, id: "reviewer", spriteUrl: "reviewer" }]);
    team.members.splice(2, 1);
    Object.assign(team.members[1], { phase: "completed", petStatus: "ready" });
    if (useTarget) Object.assign(styles[1], { descriptorId: "worker" });
    if (useReviewer) Object.assign(styles[3], { descriptorId: "reviewer" });
    render(0);
    render(900);
    expect(hits).toEqual([doc.querySelector(".actor:has(.name[title^='worker']) .sprite")]);
    expect(ink.fillText).toHaveBeenCalled();
    if (rows === 2) {
      const row = (id: string) => ink.drawImage.mock.calls.findLast(([image]) => image.src === id)![2] / custom.frameHeight;
      expect(row("worker")).toBe(0);
      expect(row("reviewer")).toBe(1);
    }
  });

  it("rotates whip impacts between workers, speeds up when blocked, then stops on pass", () => {
    const { render, hits, team, ink, assets } = renderer();
    assets([petAsset("iris")]);
    render(0);
    render(900);
    render(910);
    render(2700);
    expect(hits.map((canvas) => canvas.parentElement!.querySelector(".name")!.textContent)).toEqual(["worker 1", "worker 2"]);
    team.members[3].reviewVerdict = "block";
    render(3000);
    render(3600);
    expect(hits).toHaveLength(3);
    team.members[3].reviewVerdict = "pass";
    ink.bezierCurveTo.mockClear();
    render(3700);
    render(4300);
    expect(ink.bezierCurveTo).not.toHaveBeenCalled();
    expect(ink.fillText).toHaveBeenLastCalledWith(expect.stringContaining("PASS"), expect.any(Number), expect.any(Number));
  });

  it("retains a static review indicator without impacts under reduced motion", () => {
    const { render, hits, ink, assets } = renderer(true);
    assets([petAsset("iris")]);
    render(0);
    render(900);
    expect(ink.fillText).toHaveBeenCalled();
    expect(hits).toEqual([]);
  });

  it("paints whip phases and verdicts above the actors and resets leaning on interruption", async () => {
    const browser = await chromium.launch({ channel: "chromium" });
    try {
      const page = await browser.newPage({ deviceScaleFactor: 2 });
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
      const { team, styles, theme, settings } = renderer();
      const metrics = computeStageWindowSize({ size: "medium", mode: "stage", memberCount: team.members.length,
        hasApprovals: false });
      const spriteUrl = "data:image/png;base64," + readFileSync(join(__dirname, "../assets/pets/iris/sprites.png")).toString("base64");
      await page.evaluate(descriptor => {
        Object.assign(window, { ompPetStage: {
          onState: (update: unknown) => Object.assign(window, { update }),
          onAssets: (load: (assets: unknown[]) => void) => load([descriptor]), onToast() {}, onPointer() {}, setInteractive() {}, async ready() {},
        } });
      }, { ...petAsset("iris"), spriteUrl });
      await page.setContent(PET_STAGE_HTML);
      const state = { team, styles, theme, settings, metrics, labels: {}, tasks: [], petId: "iris" };
      const frame = (now: number) => page.evaluate(({ state, now }) => {
        performance.now = () => now;
        if (!("update" in window) || typeof window.update !== "function") throw new Error("Stage not ready");
        window.update(state);
        const fx = document.querySelector<HTMLCanvasElement>("#actors + #fx")!;
        const data = fx.getContext("2d")!.getImageData(0, 0, fx.width, fx.height).data;
        let pixels = 0, hash = 0;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i]) pixels++;
          hash = (Math.imul(hash, 31) + data[i]) | 0;
        }
        const sprite = document.querySelector<HTMLElement>('.actor:has(.name[title^="reviewer"]) .sprite');
        return { pixels, hash, lean: sprite?.style.transform };
      }, { state, now });
      await frame(0);
      await page.waitForFunction(() => {
        const sprite = document.querySelector<HTMLCanvasElement>(".lead .sprite")!;
        return sprite.getContext("2d")!.getImageData(sprite.width / 2, sprite.height / 2, 1, 1).data[3] > 0;
      });
      const tearfulWorkers = () => page.evaluate(() => {
        const workers = document.querySelectorAll<HTMLCanvasElement>('.actor:has(.name[title^="worker"]) .sprite');
        return Array.from(workers, canvas => {
          // Look for a bright blue drop at both outer eye corners, not the blue eyes themselves.
          const unit = canvas.width / 160;
          const ctx = canvas.getContext("2d")!;
          return [58, 91].every(x => {
            const { data } = ctx.getImageData((x - 5) * unit, 66 * unit, 10 * unit, 11 * unit);
            for (let i = 0; i < data.length; i += 4) {
              if (data[i + 2] > 225 && data[i + 1] > data[i] + 70 && data[i + 3] > 200) return true;
            }
            return false;
          });
        });
      });
      expect(await tearfulWorkers()).toEqual([true, false]);
      const fx = page.locator("#actors + #fx");
      expect(await fx.evaluate(el => getComputedStyle(el).pointerEvents)).toBe("none");
      expect(await fx.evaluate(el => el.getAttribute("width"))).toBe(String(metrics.width * 2));
      const phases = [];
      for (const phase of [.15, .40, .54, .85]) {
        const result = await frame(phase * 1800);
        expect(result.pixels).toBeGreaterThan(0);
        expect(result.lean).not.toBe("");
        phases.push(result.hash);
      }
      expect(new Set(phases).size).toBe(4);
      const reviewer = team.members[3];
      reviewer.reviewVerdict = "pass";
      const pass = await frame(1600);
      expect(pass.pixels).toBeGreaterThan(0);
      expect(pass.lean).toBe("");
      expect(await tearfulWorkers()).toEqual([false, false]);
      reviewer.reviewVerdict = "";
      await frame(1700);
      expect((await frame(2000)).lean).not.toBe("");
      reviewer.phase = "idle";
      expect(await frame(2100)).toMatchObject({ pixels: 0, lean: "" });
      const sprite = await page.locator('.actor:has(.name[title^="reviewer"]) .sprite').elementHandle();
      reviewer.phase = "running";
      await frame(2150);
      await frame(2250);
      team.members.pop();
      expect((await frame(2270)).pixels).toBe(0);
      expect(await sprite!.evaluate(el => el.getAttribute("style"))).not.toContain("rotate");
      team.members.push(reviewer);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const still = await frame(2300);
      expect(still.pixels).toBeGreaterThan(0);
      expect(still.lean).toBe("");
      expect(await frame(4100)).toEqual(still);
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  }, 20_000);
});
