import type {
  DesktopPetSettings,
  DesktopPetTeamMember,
  PetAgentPersonaKind,
  PetDescriptor,
  PetRosterPresetId,
  PetTeamMemberRole,
} from "./types.js";

export const PET_ROLE_NAMES = { lead: "领队", worker: "成员", reviewer: "审查" } as const;

export interface PetMemberVisualStyle {
  descriptorId: string;
  accent: string;
  glow: string;
  badgeText: string;
  accessory: "crown" | "shield" | "spark" | "gear" | "star" | "orbit" | "wave" | "none";
  hueShiftDeg: number;
  saturation: number;
  scale: number;
  personaTitle: string;
  pettedLines: readonly string[];
  workLines: readonly string[];
}

export interface PetPersonaDefinition {
  id: PetAgentPersonaKind;
  preferredBuiltInId: string;
  displayName: string;
  title: string;
  summary: string;
  accent: string;
  glow: string;
  accessory: PetMemberVisualStyle["accessory"];
  pettedLines: readonly string[];
  workLines: readonly string[];
}

export const PERSONA_DEFINITIONS: Readonly<Record<PetAgentPersonaKind, PetPersonaDefinition>> = {
  iris: {
    id: "iris",
    preferredBuiltInId: "iris",
    displayName: "小Iris",
    title: "樱花粉小队长",
    summary: "带着一群小Iris分派任务、照看大家的进度。",
    accent: "#F472B6",
    glow: "rgba(244, 114, 182, 0.34)",
    accessory: "crown",
    pettedLines: ["嘿嘿，领队被摸头啦！", "放心交给小Iris统筹吧！", "收到能量补给！"],
    workLines: ["正在统筹调度全队！", "大家加油干活呀~", "看看谁最先交卷！"],
  },
  claude: {
    id: "claude",
    preferredBuiltInId: "persona-claude",
    displayName: "Claude娘",
    title: "抱书的橘发大小姐",
    summary: "呆萌的橘发大小姐，总把书抱在怀里，偶尔也会读反。",
    accent: "#EA8C55",
    glow: "rgba(234, 140, 85, 0.34)",
    accessory: "spark",
    pettedLines: ["本小姐的橘发都揉乱啦。", "再摸一下也……也可以啦。", "咦，书拿反了？"],
    workLines: ["这段我在书里见过！", "书签夹在哪一页来着……", "等本小姐把这章读完。"],
  },
  codex: {
    id: "codex",
    preferredBuiltInId: "persona-codex",
    displayName: "ChatGpt娘",
    title: "爱发呆的白龙娘",
    summary: "呆萌的小白龙，想得太入神就会卡壳，嘴角还会偷偷流口水。",
    accent: "#10B981",
    glow: "rgba(16, 185, 129, 0.32)",
    accessory: "gear",
    pettedLines: ["龙角那里好痒呀！", "才、才没有流口水呢！", "白尾巴要摇起来啦。"],
    workLines: ["我想到了！呃，想到什么来着？", "卡壳了……先擦擦口水。", "等我把测试跑完再喷火！"],
  },
  gemini: {
    id: "gemini",
    preferredBuiltInId: "persona-gemini",
    displayName: "Gemini娘",
    title: "四芒星异色瞳猫娘",
    summary: "呆萌的哈基米，异色瞳里闪着四芒星，一有灵感就竖起猫耳。",
    accent: "#60A5FA",
    glow: "rgba(96, 165, 250, 0.34)",
    accessory: "star",
    pettedLines: ["哈基米来蹭蹭啦。", "呼噜呼噜……别停喵。", "看到我眼里的四芒星了吗？"],
    workLines: ["左眼找线索，右眼盯结果！", "喵？这根线通到哪里呀？", "猫耳动了，有新发现！"],
  },
  deepseek: {
    id: "deepseek",
    preferredBuiltInId: "persona-deepseek",
    displayName: "DeepSeek娘",
    title: "穿冬装的蓝鲸娘",
    summary: "裹着厚冬装的呆萌蓝鲸娘，圆滚滚的，像一条蓝色大肥鱼。",
    accent: "#3B82F6",
    glow: "rgba(59, 130, 246, 0.34)",
    accessory: "wave",
    pettedLines: ["是冬装太厚，不是我胖！", "围巾分你一半呀。", "谁叫我蓝色大肥鱼啦？"],
    workLines: ["咕噜，潜下去找答案啦。", "先把围巾掖好再下潜。", "捞到一条线索，好沉呀！"],
  },
  reviewer: {
    id: "reviewer",
    preferredBuiltInId: "persona-reviewer",
    displayName: "Reviewer娘",
    title: "小队审查员",
    summary: "拿着放大镜，检查每一处改动和验收证据。",
    accent: "#8B7CF6",
    glow: "rgba(139, 124, 246, 0.36)",
    accessory: "shield",
    pettedLines: ["Reviewer娘被摸头也不能放水哦！", "每一行变更我都会盯紧。", "证据充分就给 PASS~"],
    workLines: ["拿着放大镜审查细节…", "检查边界条件与回归风险…", "独立核验交付证据中…"],
  },
};

const IRIS_SQUAD_PALETTE: ReadonlyArray<{
  accent: string;
  glow: string;
}> = [
  { accent: "#F472B6", glow: "rgba(244, 114, 182, 0.34)" },
  { accent: "#34D399", glow: "rgba(52, 211, 153, 0.32)" },
  { accent: "#FBBF24", glow: "rgba(251, 191, 36, 0.32)" },
  { accent: "#38BDF8", glow: "rgba(56, 189, 248, 0.32)" },
  { accent: "#A78BFA", glow: "rgba(167, 139, 250, 0.34)" },
  { accent: "#FB923C", glow: "rgba(251, 146, 60, 0.32)" },
  { accent: "#2DD4BF", glow: "rgba(45, 212, 191, 0.32)" },
  { accent: "#FB7185", glow: "rgba(251, 113, 133, 0.34)" },
];

export const BUILT_IN_ROSTER_PRESETS: ReadonlyArray<{
  id: PetRosterPresetId;
  titleKey: string;
  defaultTitle: string;
  defaultDescription: string;
}> = [
  {
    id: "iris-squad",
    titleKey: "desktop.pets.team.presets.irisSquad",
    defaultTitle: "一群小Iris",
    defaultDescription: "小Iris姐妹保留樱花粉原色，用皇冠、角色徽章和脚下的光环区分领队、成员与审查员。",
  },
  {
    id: "agent-personas",
    titleKey: "desktop.pets.team.presets.agentPersonas",
    defaultTitle: "Agent 拟人化小队",
    defaultDescription: "按成员实际使用的模型与角色自动匹配 Claude娘、ChatGpt娘、Gemini娘、DeepSeek娘 与 Reviewer娘。",
  },
  {
    id: "custom",
    titleKey: "desktop.pets.team.presets.custom",
    defaultTitle: "自定义角色装扮",
    defaultDescription: "自由为负责人、独立审查员、各模型阵营与 Worker 槽位分配宠物库里的任意皮肤。",
  },
];

type ModelFamily = Exclude<PetAgentPersonaKind, "iris" | "reviewer">;

function familyFromTokens(value?: string | null, provider?: string): ModelFamily | null {
  if (!value) return null;
  const tokens = value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  // The model typically follows the routing prefixes. Treat vendor names as
  // weaker evidence: e.g. openai-compatible/vertex/anthropic.claude-sonnet.
  let vendor: ModelFamily | null = null;
  for (let i = tokens.length - 1; i >= 0; i--) {
    const token = tokens[i]!;
    if (/^(claude|sonnet|opus|haiku)$/.test(token)) return "claude";
    if (/^(codex|chatgpt|gpt|astra|o[134])$/.test(token)) return "codex";
    if (/^(gemini|gemma)$/.test(token)) return "gemini";
    if (token === "deepseek" || (token === "ds" && /^(r1|v[234]|chat|reasoner|coder)$/.test(tokens[i + 1] ?? ""))) {
      return "deepseek";
    }
    if (token === "anthropic") vendor ??= "claude";
    if (token === "openai" && tokens[i + 1] !== "compatible") vendor ??= "codex";
    if (token === "vertex") vendor ??= "gemini";
  }
  if (tokens.includes("neon") && (
    /-neon$/i.test(value.trim()) || tokens.includes("google") || tokens.includes("antigravity") ||
    provider === "google" || provider === "antigravity"
  )) return "gemini";
  if (tokens.includes("antigravity") || tokens.includes("agy")) return "gemini";
  return vendor;
}

export function identifyModelFamily(input: {
  provider?: string;
  modelId?: string | null;
  name?: string;
}): ModelFamily | null {
  const provider = input.provider?.trim().toLowerCase();
  return familyFromTokens(input.modelId, provider) ?? familyFromTokens(provider) ?? familyFromTokens(input.name, provider);
}

export function detectAgentPersona(input: {
  role: PetTeamMemberRole;
  provider?: string;
  modelId?: string | null;
  name?: string;
}): PetAgentPersonaKind {
  if (input.role === "reviewer") {
    const provider = input.provider?.trim().toLowerCase();
    return familyFromTokens(input.modelId, provider) ??
      (provider === "antigravity" || provider === "agy" ? "gemini" : "reviewer");
  }
  return identifyModelFamily(input) ?? "iris";
}

function hasDescriptor(descriptors: readonly PetDescriptor[], id: string | undefined): id is string {
  return Boolean(id && descriptors.some((item) => item.id === id));
}

function pickRotatingSkin(
  descriptors: readonly PetDescriptor[],
  slotIndex: number,
  fallbackId: string,
): string {
  if (descriptors.length <= 1) return fallbackId;
  return descriptors[slotIndex % descriptors.length]!.id;
}

export function resolveMemberVisualStyle(
  member: Pick<DesktopPetTeamMember, "role" | "persona" | "slotIndex" | "provider" | "teamName">,
  settings: Pick<DesktopPetSettings, "selectedId" | "rosterPreset" | "roleSkins">,
  descriptors: readonly PetDescriptor[],
): PetMemberVisualStyle {
  const fallbackId = hasDescriptor(descriptors, settings.selectedId)
    ? settings.selectedId
    : (descriptors[0]?.id ?? "iris");
  const irisId = hasDescriptor(descriptors, "iris") ? "iris" : fallbackId;
  const skins = settings.roleSkins ?? {};
  const personaDef = PERSONA_DEFINITIONS[member.persona] ?? PERSONA_DEFINITIONS.iris;
  const decoration = member.role === "reviewer" ? PERSONA_DEFINITIONS.reviewer : personaDef;
  const badgeText = member.teamName?.trim() || PET_ROLE_NAMES[member.role];

  if (settings.rosterPreset === "iris-squad") {
    const leadSkin = hasDescriptor(descriptors, skins.lead) ? skins.lead : irisId;
    if (member.role === "lead") {
      return {
        descriptorId: leadSkin,
        accent: "#F5B841",
        glow: "rgba(245, 184, 65, 0.38)",
        badgeText,
        accessory: "crown",
        hueShiftDeg: 0,
        saturation: 1,
        scale: 1.08,
        personaTitle: PERSONA_DEFINITIONS.iris.displayName,
        pettedLines: PERSONA_DEFINITIONS.iris.pettedLines,
        workLines: PERSONA_DEFINITIONS.iris.workLines,
      };
    }
    if (member.role === "reviewer") {
      const reviewerSkin = hasDescriptor(descriptors, skins.reviewer) ? skins.reviewer : irisId;
      return {
        descriptorId: reviewerSkin,
        accent: decoration.accent,
        glow: decoration.glow,
        badgeText,
        accessory: decoration.accessory,
        hueShiftDeg: 0,
        saturation: 1,
        scale: 0.98,
        personaTitle: PERSONA_DEFINITIONS.iris.displayName,
        pettedLines: PERSONA_DEFINITIONS.reviewer.pettedLines,
        workLines: PERSONA_DEFINITIONS.reviewer.workLines,
      };
    }
    const palette = IRIS_SQUAD_PALETTE[member.slotIndex % IRIS_SQUAD_PALETTE.length]!;
    const slotSkin = skins.workerSlots?.[String(member.slotIndex)];
    const chosenId = hasDescriptor(descriptors, slotSkin) ? slotSkin : irisId;
    return {
      descriptorId: chosenId,
      accent: palette.accent,
      glow: palette.glow,
      badgeText,
      accessory: member.provider === "antigravity" ? "orbit" : "spark",
      hueShiftDeg: 0,
      saturation: 1,
      scale: 0.96,
      personaTitle: PERSONA_DEFINITIONS.iris.displayName,
      pettedLines: ["小Iris干劲满满！", "被摸头了，马上加速写完~", "喵呜，谢谢投喂鼓励！"],
      workLines: ["小Iris专心工作中…", "正在配合领队推进任务！", "马上把结果汇报给领队~"],
    };
  }

  // "agent-personas" and "custom" both honor explicit overrides, with smart persona matching.
  const familySkin = member.persona !== "iris" ? skins[member.persona] : undefined;
  const slotSkin = skins.workerSlots?.[String(member.slotIndex)];
  const explicitOverride =
    member.role === "lead"
      ? skins.lead
      : member.role === "reviewer"
        ? (hasDescriptor(descriptors, skins.reviewer) ? skins.reviewer : familySkin)
        : (hasDescriptor(descriptors, slotSkin) ? slotSkin : familySkin);

  let descriptorId = fallbackId;

  if (hasDescriptor(descriptors, explicitOverride)) {
    descriptorId = explicitOverride;
  } else if (
    settings.rosterPreset === "agent-personas" &&
    hasDescriptor(descriptors, personaDef.preferredBuiltInId)
  ) {
    descriptorId = personaDef.preferredBuiltInId;
  } else if (settings.rosterPreset === "custom" && skins.autoRotateWorkers !== false && member.role === "worker") {
    descriptorId = pickRotatingSkin(descriptors, member.slotIndex, fallbackId);
  }

  return {
    descriptorId,
    accent: member.role === "lead" && member.persona === "iris" ? "#F5B841" : decoration.accent,
    glow: member.role === "lead" && member.persona === "iris" ? "rgba(245, 184, 65, 0.38)" : decoration.glow,
    badgeText,
    accessory: member.role === "lead" ? "crown" : decoration.accessory,
    hueShiftDeg: 0,
    saturation: 1,
    scale: member.role === "lead" ? 1.08 : 0.98,
    personaTitle: personaDef.displayName,
    pettedLines: personaDef.pettedLines,
    workLines: personaDef.workLines,
  };
}
