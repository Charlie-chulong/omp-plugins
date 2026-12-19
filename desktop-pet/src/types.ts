export type PetTaskStatus = "needs_input" | "blocked" | "ready" | "running";
export type PetAnimationState = "idle" | PetTaskStatus | "dragging";
export type PetSize = "small" | "medium" | "large";
export type PetBubbleStyle = "capsule" | "subtitle" | "comic";

export type PetRosterPresetId = "iris-squad" | "agent-personas" | "custom";
export type PetTeamStageMode = "auto" | "compact";
export type PetAgentPersonaKind =
  | "iris"
  | "claude"
  | "codex"
  | "gemini"
  | "deepseek"
  | "reviewer";

export type PetTeamMemberRole = "lead" | "worker" | "reviewer";
export type PetTeamMemberPhase =
  | "idle"
  | "queued"
  | "starting"
  | "running"
  | "waiting_children"
  | "completed"
  | "failed"
  | "blocked"
  | "canceled"
  | "interrupted";

export interface PetPosition {
  x: number;
  y: number;
}

export interface DragPoint {
  screenX: number;
  screenY: number;
  clientX: number;
  clientY: number;
}
export interface DragStart extends DragPoint {
  pointerType: string;
}

export interface PetRoleSkinMap {
  lead?: string;
  reviewer?: string;
  claude?: string;
  codex?: string;
  gemini?: string;
  deepseek?: string;
  workerSlots?: Record<string, string>;
  autoRotateWorkers?: boolean;
}

export interface DesktopPetSettings {
  size: PetSize;
  bubbleStyle: PetBubbleStyle;
  sessionViewStyle: "bar";
  selectedId: string;
  position: PetPosition | null;
  alwaysOnTop: boolean;
  positionLocked: boolean;
  clickThroughEmpty: boolean;
  rosterPreset: PetRosterPresetId;
  teamStageMode: PetTeamStageMode;
  showTeamLinks: boolean;
  showTeamMessages: boolean;
  showTeamControls: boolean;
  showInlineApprovals: boolean;
  roleSkins: PetRoleSkinMap;
}

export interface PetAnimation {
  row: number;
  frames: number;
  fps: number;
}

export type PetAnimations = Record<Exclude<PetAnimationState, "dragging">, PetAnimation> & {
  dragging?: PetAnimation;
};

export type PetBubbleState = "idle" | "offline" | PetTaskStatus | "dragging" | "petted";

export interface PetBubbleAppearance {
  background: string;
  foreground: string;
  border: string;
  shape: "speech" | "rounded" | "thought";
  fontSize: number;
  fontWeight: "normal" | "bold";
  padding: number;
  borderRadius: number;
  maxWidth: number;
  animation: "none" | "fade" | "pop";
}

export interface PetBubbleRule {
  messages: string[];
  delayMs: number;
  durationMs: number;
  repeatDelayMs: number;
}

export interface PetBubbleProfile {
  appearance: PetBubbleAppearance;
  states: Record<PetBubbleState, PetBubbleRule>;
}

export interface PetManifest {
  version: 1;
  name: string;
  description?: string;
  spritesheet: string;
  frameWidth: number;
  frameHeight: number;
  animations: PetAnimations;
  bubble?: PetBubbleProfile;
}

export interface PetDescriptor {
  id: string;
  name: string;
  description: string;
  builtIn: boolean;
  spriteUrl: string;
  previewUrl: string;
  frameWidth: number;
  frameHeight: number;
  sheetWidth: number;
  sheetHeight: number;
  animations: PetAnimations;
  bubble?: PetBubbleProfile;
}

export interface DesktopPetTask {
  serverId: string;
  agentId: string;
  title: string;
  status: PetTaskStatus;
  updatedAt: number;
}

export interface DesktopPetApprovalOption {
  id: string;
  label: string;
}

export interface DesktopPetApproval {
  serverId: string;
  agentId: string;
  memberName: string;
  requestId: string;
  kind: "shell" | "file" | "question" | "other";
  title: string;
  summary: string;
  detail?: string;
  options?: DesktopPetApprovalOption[];
}

export interface DesktopPetTeamMember {
  id: string;
  name: string;
  teamName?: string | null;
  role: PetTeamMemberRole;
  phase: PetTeamMemberPhase;
  petStatus: PetTaskStatus | "idle";
  provider?: string;
  modelId?: string | null;
  persona: PetAgentPersonaKind;
  slotIndex: number;
  parentWorkerId?: string | null;
  assignment?: string | null;
  summary?: string | null;
  error?: string | null;
  waitingReason?: string | null;
  approvalStage?: "lead" | "human" | null;
  pendingApprovalCount: number;
  reviewFocus?: string | null;
  reviewVerdict?: "pass" | "block" | null;
  reviewEvidence?: string | null;
  checkpointSummary?: string | null;
  updatedAt: number;
  stoppable: boolean;
}

export interface DesktopPetTeamMessage {
  seq: number;
  senderId: string;
  senderName: string;
  to: string;
  toName: string;
  text: string;
  urgent: boolean;
}

export interface DesktopPetTeamNote {
  key: string;
  value: string;
}

export interface DesktopPetTeamReviewGate {
  state: "waiting" | "reviewing" | "blocked" | "passed";
  required: number;
  passed: number;
}

export interface DesktopPetTeam {
  serverId: string;
  leadId: string;
  title: string;
  objective: string;
  cycleNumber: number | null;
  phase: string;
  revision: number;
  hasFullTeamApi: boolean;
  canControl: boolean;
  canApprove: boolean;
  completedCount: number;
  totalCount: number;
  awaitingHumanCount: number;
  reviewGate: DesktopPetTeamReviewGate | null;
  members: DesktopPetTeamMember[];
  approvals: DesktopPetApproval[];
  messages: DesktopPetTeamMessage[];
  notes: DesktopPetTeamNote[];
  updatedAt: number;
}

export interface DesktopPetLabels {
  idle: string;
  offline: string;
  running: string;
  needs_input: string;
  ready: string;
  blocked: string;
  openApp: string;
  openTask: string;
  hide: string;
  resetPosition: string;
  taskCount: string;
}

export interface DesktopPetRevision {
  generation: string;
  seq: number;
  previousGeneration?: string;
}

export interface DesktopPetActivityResult {
  revalidate: Array<{ serverId: string; generation: string }>;
}

export interface DesktopPetThemePalette {
  mode: "light" | "dark";
  surface: string;
  raised: string;
  control: string;
  border: string;
  foreground: string;
  foregroundMuted: string;
  accent: string;
  accentForeground: string;
  danger: string;
}

export interface DesktopPetActivity {
  theme?: DesktopPetThemePalette;
  tasks: DesktopPetTask[];
  teams?: DesktopPetTeam[];
  connected: boolean;
  serverIds: string[];
  revisions: Record<string, DesktopPetRevision | null>;
  labels: DesktopPetLabels;
  fontFamily: string;
}

export type PetTeamCommand =
  | { id: string; serverId: string; kind: "team.pause"; leadId: string }
  | { id: string; serverId: string; kind: "team.resume"; leadId: string }
  | { id: string; serverId: string; kind: "team.stop"; leadId: string }
  | { id: string; serverId: string; kind: "team.cancelWorker"; leadId: string; workerId: string }
  | {
      id: string;
      serverId: string;
      kind: "team.sendMessage";
      leadId: string;
      to: string;
      text: string;
      urgent?: boolean;
    }
  | {
      id: string;
      serverId: string;
      kind: "team.setNote";
      leadId: string;
      key: string;
      value: string;
    }
  | { id: string; serverId: string; kind: "team.deleteNote"; leadId: string; key: string }
  | {
      id: string;
      serverId: string;
      kind: "agent.respondPermission";
      agentId: string;
      requestId: string;
      allow: boolean;
      optionId?: string;
    };
