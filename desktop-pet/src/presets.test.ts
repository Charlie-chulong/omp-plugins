import { describe, expect, it } from "vitest";
import { BUILT_IN_ROSTER_PRESETS, detectAgentPersona, identifyModelFamily, PERSONA_DEFINITIONS, resolveMemberVisualStyle } from "./presets.js";
import type { PetDescriptor, PetRoleSkinMap, PetRosterPresetId, PetTeamMemberRole } from "./types.js";

describe("model recognition", () => {
  it.each([
    ["my-relay/anthropic/claude-sonnet-4-5", "claude"],
    ["anthropic/claude-opus-4-6", "claude"],
    ["relay/sonnet-4.5", "claude"],
    ["bedrock/us.anthropic.claude-opus-4-6-v1:0", "claude"],
    ["openai-compatible/vertex/anthropic.claude-opus-4", "claude"],
    ["oneapi:HAIKU-4.5", "claude"],
    ["openrouter/google/gemini-2.5-flash", "gemini"],
    ["vertex/projects/demo/publishers/google/models/gemini-2.5-flash", "gemini"],
    ["vertex/gemini-4-neon", "gemini"],
    ["oneapi/google/gemma-3-27b", "gemini"],
    ["gemini-4-neon", "gemini"],
    ["google/neon", "gemini"],
    ["custom/gpt-6.3-astra", "codex"],
    ["openai-codex/gpt-6.3-astra", "codex"],
    ["openrouter/openai/gpt-5.3-codex", "codex"],
    ["azure-openai/gpt-4o", "codex"],
    ["custom/astra", "codex"],
    ["proxy/codex-mini", "codex"],
    ["azure/o3-mini", "codex"],
    ["siliconflow/Pro/deepseek-ai/DeepSeek-R1-0528", "deepseek"],
    ["proxy/deepseek-reasoner", "deepseek"],
    ["oneapi/ds-r1", "deepseek"],
    ["volcengine/ds-v3", "deepseek"],
    ["proxy/agy", "gemini"],
    ["agy/custom/ChatGPT-5", "codex"],
    ["antigravity/claude-opus-4", "claude"],
    ["agy/deepseek-reasoner", "deepseek"],
  ])("recognizes %s across roles despite conflicting provider and name", (modelId, expected) => {
    expect(identifyModelFamily({ provider: "custom", modelId })).toBe(expected);
    for (const role of ["lead", "worker", "reviewer"] as const) {
      expect(detectAgentPersona({ role, modelId, provider: "antigravity", name: "Claude" })).toBe(expected);
    }
  });

  it.each([
    { provider: "openai-compatible", modelId: "qwen-2.5-coder" },
    { provider: "custom", modelId: "openai-compatible/glm-4.5" },
  ])("does not infer a vendor from the compatibility protocol for $modelId", (input) => {
    expect(detectAgentPersona({ ...input, role: "worker" })).toBe("iris");
    expect(detectAgentPersona({ ...input, role: "reviewer" })).toBe("reviewer");
  });

  it.each(["antigravity", "AGY"])("defaults %s to Gemini across roles when no model is recognized", (provider) => {
    for (const role of ["lead", "worker", "reviewer"] as const) {
      expect(detectAgentPersona({ role, provider, modelId: null, name: "Claude" })).toBe("gemini");
      expect(detectAgentPersona({ role, provider, modelId: "relay/unknown" })).toBe("gemini");
    }
  });

  it("uses name as a last resort for Workers but not Reviewers", () => {
    expect(detectAgentPersona({ role: "worker", provider: "omp", name: "Claude" })).toBe("claude");
    for (const modelId of [null, "relay/notgpt/legacy/megaclauDe/ds-tools"]) {
      expect(identifyModelFamily({ provider: "custom", modelId })).toBeNull();
      expect(detectAgentPersona({ role: "worker", provider: "custom", modelId })).toBe("iris");
      expect(detectAgentPersona({ role: "reviewer", modelId, provider: "custom", name: "Gemini" })).toBe("reviewer");
    }
  });
});

const frame = { row: 0, frames: 1, fps: 1 };
const library: PetDescriptor[] = ["iris", "cat", "fox", "persona-claude", "persona-reviewer"].map((id) => ({
  id, name: id, description: "", builtIn: id === "iris" || id.startsWith("persona-"),
  spriteUrl: id, previewUrl: id, frameWidth: 1, frameHeight: 1, sheetWidth: 1, sheetHeight: 1,
  animations: { idle: frame, running: frame, ready: frame, blocked: frame, needs_input: frame },
}));

function style(rosterPreset: PetRosterPresetId, role: PetTeamMemberRole, slotIndex = 0, roleSkins: PetRoleSkinMap = {}) {
  return resolveMemberVisualStyle({ role, slotIndex, persona: "claude" }, { rosterPreset, selectedId: "cat", roleSkins }, library);
}

describe("roster skins", () => {
  it.each(["iris-squad", "agent-personas", "custom"] as const)("keeps %s skins but uses configured names for all roles", rosterPreset => {
    for (const role of ["lead", "worker", "reviewer"] as const) {
      const member = { role, slotIndex: 0, persona: "claude", provider: "antigravity" } as const;
      const settings = { rosterPreset, selectedId: "cat", roleSkins: {} };
      const original = resolveMemberVisualStyle(member, settings, library);
      expect(original.badgeText).toBe({ lead: "领队", worker: "成员", reviewer: "审查" }[role]);
      expect(resolveMemberVisualStyle({ ...member, teamName: "  小青龙 " }, settings, library))
        .toEqual({ ...original, badgeText: "小青龙" });
      expect(resolveMemberVisualStyle({ ...member, teamName: "   " }, settings, library)).toEqual(original);
    }
  });

  it("offers both built-in rosters and preserves the model spelling for each persona", () => {
    expect(BUILT_IN_ROSTER_PRESETS).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "iris-squad", defaultTitle: "一群小Iris" }),
      expect.objectContaining({ id: "agent-personas", defaultTitle: "Agent 拟人化小队" }),
    ]));
    expect(Object.fromEntries(Object.entries(PERSONA_DEFINITIONS).map(([id, persona]) => [id, persona.displayName]))).toEqual({
      iris: "小Iris", claude: "Claude娘", codex: "ChatGpt娘", gemini: "Gemini娘",
      deepseek: "DeepSeek娘", reviewer: "Reviewer娘",
    });
    expect(Object.values(PERSONA_DEFINITIONS).map((p) => p.preferredBuiltInId)).not.toContain("persona-antigravity");
  });

  it("distinguishes Iris sisters by their decorations without recoloring any sprite", () => {
    for (const role of ["lead", "worker", "reviewer"] as const) {
      for (let slot = 0; slot < 8; slot++) {
        expect(style("iris-squad", role, slot)).toMatchObject({ hueShiftDeg: 0, saturation: 1 });
      }
    }
    expect(style("iris-squad", "lead")).toMatchObject({ descriptorId: "iris", accessory: "crown" });
    expect(style("iris-squad", "reviewer")).toMatchObject({ descriptorId: "iris", accessory: "shield" });
    const first = style("iris-squad", "worker", 0, { claude: "fox" });
    expect(first.descriptorId).toBe("iris");
    expect(style("iris-squad", "worker", 1).accent).not.toBe(first.accent);
    expect(style("iris-squad", "worker", 1, { workerSlots: { 1: "fox" } })).toMatchObject({ descriptorId: "fox", hueShiftDeg: 0 });
  });

  it("retains role decorations and original colors even without dedicated model art", () => {
    expect(style("agent-personas", "lead")).toMatchObject({ descriptorId: "persona-claude", accessory: "crown" });
    expect(style("agent-personas", "reviewer")).toMatchObject({
      descriptorId: "persona-claude", personaTitle: "Claude娘", accessory: "shield", badgeText: "审查",
      accent: PERSONA_DEFINITIONS.reviewer.accent,
    });
    const settings = { rosterPreset: "agent-personas", selectedId: "cat", roleSkins: {} } as const;
    const reviewer = { role: "reviewer", persona: "reviewer", slotIndex: 0 } as const;
    expect(resolveMemberVisualStyle(reviewer, settings, library)).toMatchObject({
      descriptorId: "persona-reviewer", personaTitle: "Reviewer娘", accessory: "shield",
    });
    expect(resolveMemberVisualStyle(reviewer, { ...settings, roleSkins: { reviewer: "fox" } }, library))
      .toMatchObject({ descriptorId: "fox", accessory: "shield" });
    const fallback = resolveMemberVisualStyle(reviewer, settings, library.slice(0, 2));
    expect(fallback.descriptorId).toBe("cat");
    for (const { id } of Object.values(PERSONA_DEFINITIONS)) {
      expect(resolveMemberVisualStyle({ ...reviewer, persona: id }, settings, library.slice(1, 2)))
        .toMatchObject({ descriptorId: "cat", hueShiftDeg: 0, saturation: 1 });
    }
  });

  it.each(["custom", "agent-personas"] as const)("prioritizes roles and slots over family art in %s", (preset) => {
    const skins = { lead: "cat", reviewer: "iris", claude: "fox", workerSlots: { 0: "cat" } };
    expect(style(preset, "lead", 0, skins).descriptorId).toBe("cat");
    expect(style(preset, "reviewer", 0, skins)).toMatchObject({ descriptorId: "iris", accessory: "shield" });
    expect(style(preset, "worker", 0, skins).descriptorId).toBe("cat");
    expect(style(preset, "worker", 1, skins).descriptorId).toBe("fox");
    expect(style(preset, "worker", 0, { ...skins, workerSlots: { 0: "deleted" } }).descriptorId).toBe("fox");
  });

  it("wraps custom worker slots through the library without rotating leads or reviewers", () => {
    expect([0, 1, 2, library.length].map((slot) => style("custom", "worker", slot).descriptorId)).toEqual(["iris", "cat", "fox", "iris"]);
    expect(style("custom", "worker", 2, { autoRotateWorkers: false }).descriptorId).toBe("cat");
    expect(style("custom", "lead").descriptorId).toBe("cat");
    expect(style("custom", "reviewer", 2).descriptorId).toBe("cat");
  });
});
