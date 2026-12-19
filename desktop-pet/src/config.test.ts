import { describe, expect, it } from "vitest";
import { PetConfigSchema } from "./config.js";

describe("desktop pet settings", () => {
  it("normalizes missing and retired session settings without accepting unknown styles or preview state", () => {
    const settings = PetConfigSchema.parse({ showTeamControls: false });
    expect(settings).toMatchObject({ showTeamControls: false, bubbleStyle: "capsule", sessionViewStyle: "bar" });
    expect(PetConfigSchema.parse({ ...settings, sessionViewStyle: "pill" })).toEqual(settings);
    expect(PetConfigSchema.safeParse({ ...settings, sessionViewStyle: "panel" }).success).toBe(false);
    expect(PetConfigSchema.safeParse({ ...settings, bubbleStyle: "panel" }).success).toBe(false);
    expect(PetConfigSchema.safeParse({ ...settings, bubblePreviewSeq: 1 }).success).toBe(false);
  });

  it("preserves window preferences across unrelated patches and reloads", () => {
    const original = PetConfigSchema.parse({ selectedId: "iris" });
    expect(original).toMatchObject({ alwaysOnTop: true, positionLocked: false, clickThroughEmpty: false });
    const saved = PetConfigSchema.parse({ ...original, alwaysOnTop: false, positionLocked: true, clickThroughEmpty: true,
      showTeamControls: false, sessionViewStyle: "bar" });
    const next = PetConfigSchema.parse({ ...JSON.parse(JSON.stringify(saved)), size: "large" });
    expect(next).toMatchObject({ alwaysOnTop: false, positionLocked: true, clickThroughEmpty: true,
      showTeamControls: false, sessionViewStyle: "bar", size: "large" });
  });

  it("migrates retired skin IDs and role overrides without overwriting an explicit Gemini override", () => {
    const migrated = PetConfigSchema.parse({
      selectedId: "persona-antigravity",
      roleSkins: { antigravity: "fox", workerSlots: { 1: "persona-antigravity" } },
    });
    expect(migrated.selectedId).toBe("persona-gemini");
    expect(migrated.roleSkins).toEqual({ gemini: "fox", workerSlots: { 1: "persona-gemini" } });
    expect(PetConfigSchema.parse({ roleSkins: { antigravity: "fox", gemini: "cat" } }).roleSkins)
      .toEqual({ gemini: "cat" });
  });
});
