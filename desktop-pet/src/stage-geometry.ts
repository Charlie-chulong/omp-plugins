import { PET_SPRITE_SIZE, type PetBounds, type WorkArea } from "./geometry.js";
import type { PetBubbleStyle, PetPosition, PetSize } from "./types.js";

export interface StageLayoutMetrics {
  width: number;
  height: number;
  mode: "single" | "stage";
  columns: number;
  rows: number;
  spriteSize: number;
  slotWidth: number;
  slotHeight: number;
  actorTop: number;
  actorBottom: number;
  headroom: number;
  barHeight: number;
  sessionHeight: number;
  // 单宠闲置时预留底栏的贴边余量，不增加实际窗口高度。
  fitHeight: number;
}

export function computeStageWindowSize({ size, mode, memberCount, hasApprovals, bubbleStyle = "capsule",
  hasSessionSwitcher = false }: {
  hasSessionSwitcher?: boolean;
  bubbleStyle?: PetBubbleStyle;
  size: PetSize;
  mode: StageLayoutMetrics["mode"];
  memberCount: number;
  hasApprovals: boolean;
}): StageLayoutMetrics {
  const sprite = PET_SPRITE_SIZE[size];
  if (mode === "single") {
    const actorBottom = 60 + sprite;
    const barHeight = hasSessionSwitcher ? 30 : 0;
    const height = actorBottom + 8 + barHeight;
    return { width: Math.max(220, sprite + 88), height, mode, columns: 1, rows: 1, spriteSize: sprite,
      slotWidth: sprite, slotHeight: sprite, actorTop: 60, actorBottom, headroom: 60, barHeight,
      sessionHeight: barHeight, fitHeight: actorBottom + 8 + 30 };
  }

  const count = Math.max(1, Math.min(12, Math.ceil(memberCount)));
  const columns = Math.min(4, Math.ceil(Math.sqrt(count * 1.5)), count);
  const rows = Math.ceil(count / columns);
  const slotWidth = Math.min(sprite + 48, Math.floor((1160 - 24) / columns));
  const actorTop = (hasApprovals ? 76 : 0) + (memberCount > 12 ? 32 : 0);
  const subtitleHeight = bubbleStyle === "subtitle" ? 32 : 0;
  const sessionHeight = hasSessionSwitcher ? 36 : 0;
  const barHeight = subtitleHeight + sessionHeight;
  const headroom = bubbleStyle === "subtitle" ? 34 : 62;
  // Each row has its own speech clearance, a raised lead (17px) and nameplates (36px).
  const slotHeight = Math.min(sprite + 36 + 17 + headroom, Math.floor((820 - actorTop - subtitleHeight) / rows));
  const minWidth = hasApprovals ? 520 : 320;
  const actorBottom = actorTop + rows * slotHeight;
  return {
    mode, columns, rows, spriteSize: sprite, slotWidth, slotHeight, actorTop, actorBottom, headroom, barHeight,
    width: Math.max(minWidth, columns * slotWidth + 24),
    height: actorBottom + barHeight,
    sessionHeight, fitHeight: actorBottom + barHeight,
  };
}

export function matchingWorkArea(bounds: PetBounds, areas: readonly WorkArea[], fallback: WorkArea): WorkArea {
  let best = fallback;
  let largest = -1;
  let nearest = Infinity;
  const cx = bounds.x + bounds.width / 2, cy = bounds.y + bounds.height / 2;
  for (const area of areas) {
    const right = area.x + area.width, bottom = area.y + area.height;
    const width = Math.min(bounds.x + bounds.width, right) - Math.max(bounds.x, area.x);
    const height = Math.min(bounds.y + bounds.height, bottom) - Math.max(bounds.y, area.y);
    const overlap = Math.max(0, width) * Math.max(0, height);
    const distance = (area.x + area.width / 2 - cx) ** 2 + (area.y + area.height / 2 - cy) ** 2;
    if (overlap > largest || (overlap === largest && distance < nearest)) {
      best = area;
      largest = overlap;
      nearest = distance;
    }
  }
  return best;
}

// 与沙箱中的舞台共用。缩放原点在角色和字幕区右下角，不随会话栏高度改变。
export function stageTransform(metrics: StageLayoutMetrics, width: number, height: number, workHeight?: number) {
  const base = metrics.height - metrics.sessionHeight;
  // 跨屏时实际窗口可能先于工作区消息缩小。
  const limit = height < metrics.height ? height : metrics.fitHeight;
  const available = Math.min(workHeight ?? limit, limit);
  const scale = Math.min(width / metrics.width, available / metrics.fitHeight);
  const top = Math.min((1 - scale) * base, available - scale * metrics.fitHeight);
  return { scale, top };
}

export function computeLeadFootOffset(
  metrics: StageLayoutMetrics,
  actualSize: Pick<PetBounds, "width" | "height"> = metrics,
  workHeight?: number,
): PetPosition {
  const { width, mode, columns, slotWidth, actorTop, slotHeight } = metrics;
  // 与舞台 layout() 一致：总控占首行偏左的中间槽，整体绕右下角缩放。
  const middle = (columns - 1) / 2;
  const x = width / 2 + (mode === "single" ? 0 : (Math.floor(middle) - middle) * slotWidth);
  const y = mode === "single" ? metrics.actorBottom : actorTop + slotHeight - 36 - 17;
  const { scale, top } = stageTransform(metrics, actualSize.width, actualSize.height, workHeight);
  return {
    x: actualSize.width - scale * (width - x),
    y: top + scale * y,
  };
}

export function anchorStageBoundsByLead(
  leadAnchor: PetPosition,
  currentBounds: PetBounds,
  nextMetrics: StageLayoutMetrics,
  areas: readonly WorkArea[],
): PetBounds {
  if (!areas.length) throw new Error("No available display work area for desktop pet");
  const area = matchingWorkArea(currentBounds, areas, areas[0]!);
  const width = Math.min(nextMetrics.width, area.width);
  const height = Math.min(nextMetrics.height, area.height);
  const foot = computeLeadFootOffset(nextMetrics, { width, height }, area.height);
  return {
    x: Math.round(Math.max(area.x, Math.min(leadAnchor.x - foot.x, area.x + area.width - width))),
    y: Math.round(Math.max(area.y, Math.min(leadAnchor.y - foot.y, area.y + area.height - nextMetrics.fitHeight))),
    width, height,
  };
}

export function anchorResizedBounds(
  current: PetBounds,
  next: Pick<PetBounds, "width" | "height">,
  areas: readonly WorkArea[],
): PetBounds {
  const right = current.x + current.width;
  const bottom = current.y + current.height;
  let best: PetBounds | undefined;
  let nearest = Infinity;
  for (const area of areas) {
    const width = Math.min(next.width, area.width);
    const height = Math.min(next.height, area.height);
    const x = Math.round(Math.max(area.x, Math.min(right - width, area.x + area.width - width)));
    const y = Math.round(Math.max(area.y, Math.min(bottom - height, area.y + area.height - height)));
    const distance = (x + width - right) ** 2 + (y + height - bottom) ** 2;
    if (distance < nearest) {
      nearest = distance;
      best = { x, y, width, height };
    }
  }
  if (!best) throw new Error("No available display work area for desktop pet");
  return best;
}
