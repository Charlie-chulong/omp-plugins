import { z } from "zod";
import type { DesktopPetSettings } from "./types.js";

export const PET_BUBBLE_STYLES = [
  ["capsule", "毛玻璃胶囊"],
  ["subtitle", "极简字幕条"],
  ["comic", "漫画打字机"],
] as const;

const petIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,80}$/)
  .transform((id) => id === "persona-antigravity" ? "persona-gemini" : id);

const roleSkinMapSchema = z
  .object({
    lead: petIdSchema.optional(),
    reviewer: petIdSchema.optional(),
    claude: petIdSchema.optional(),
    codex: petIdSchema.optional(),
    gemini: petIdSchema.optional(),
    antigravity: petIdSchema.optional(),
    deepseek: petIdSchema.optional(),
    workerSlots: z.record(z.string().regex(/^[0-9]{1,2}$/), petIdSchema).optional(),
    autoRotateWorkers: z.boolean().optional(),
  })
  .strict()
  .transform(({ antigravity, ...skins }) => {
    if (antigravity !== undefined) skins.gemini ??= antigravity;
    return skins;
  });

export const DEFAULT_PET_CONFIG: DesktopPetSettings = {
  size: "medium",
  bubbleStyle: "capsule",
  sessionViewStyle: "bar",
  selectedId: "iris",
  position: null,
  alwaysOnTop: true,
  positionLocked: false,
  clickThroughEmpty: false,
  rosterPreset: "iris-squad",
  teamStageMode: "auto",
  showTeamLinks: true,
  showTeamMessages: true,
  showTeamControls: true,
  showInlineApprovals: true,
  roleSkins: { autoRotateWorkers: true },
};

export const PetConfigSchema = z
  .object({
    size: z.enum(["small", "medium", "large"]).default(DEFAULT_PET_CONFIG.size),
    bubbleStyle: z.enum(["capsule", "subtitle", "comic"]).default(DEFAULT_PET_CONFIG.bubbleStyle),
    // 旧设置可能仍为 pill；严格校验保留此键，读取时统一使用底栏。
    sessionViewStyle: z.enum(["pill", "bar"]).default("bar").transform((): "bar" => "bar"),
    selectedId: petIdSchema.default(DEFAULT_PET_CONFIG.selectedId),
    position: z
      .object({
        x: z.number().finite().transform(Math.round),
        y: z.number().finite().transform(Math.round),
      })
      .nullable()
      .default(DEFAULT_PET_CONFIG.position),
    alwaysOnTop: z.boolean().default(DEFAULT_PET_CONFIG.alwaysOnTop),
    positionLocked: z.boolean().default(DEFAULT_PET_CONFIG.positionLocked),
    clickThroughEmpty: z.boolean().default(DEFAULT_PET_CONFIG.clickThroughEmpty),
    rosterPreset: z
      .enum(["iris-squad", "agent-personas", "custom"])
      .default(DEFAULT_PET_CONFIG.rosterPreset),
    teamStageMode: z.enum(["auto", "compact"]).default(DEFAULT_PET_CONFIG.teamStageMode),
    showTeamLinks: z.boolean().default(DEFAULT_PET_CONFIG.showTeamLinks),
    showTeamMessages: z.boolean().default(DEFAULT_PET_CONFIG.showTeamMessages),
    // 旧配置会持久化此键；移除会导致严格校验拒绝整个配置。
    showTeamControls: z.boolean().default(DEFAULT_PET_CONFIG.showTeamControls),
    showInlineApprovals: z.boolean().default(DEFAULT_PET_CONFIG.showInlineApprovals),
    roleSkins: roleSkinMapSchema.default(DEFAULT_PET_CONFIG.roleSkins),
  })
  .strict();
