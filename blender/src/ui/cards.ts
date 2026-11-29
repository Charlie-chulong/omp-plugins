import { asArray, asRecord } from '../contracts/dynamic.js'

export interface ImageContent {
  type: 'image'
  data: string
  mimeType: 'image/png'
}
export type ContentBlock = { type: 'text'; text: string } | ImageContent

// Native Desktop/TSP card headings: show the action without dumping a script or its parameters.
type CardArgs = Record<string, unknown>
function cardTitle(label: string, ...facts: unknown[]): string {
  return [label, ...facts.filter(Boolean)]
    .map((part) => String(part).replace(/\s+/g, ' ').trim().slice(0, 80))
    .join(' · ')
}
export const CARD_SPECS: Record<string, (args: CardArgs) => string> = {
  blender_session: (a) =>
    cardTitle('Blender 会话', a.action || 'list', a.session_id || a.instance_id),
  blender_op: (a) => cardTitle('Blender 算子', a.action || 'plan', a.op),
  blender_py: (a) => cardTitle('Blender Python', a.file || String(a.code || '').split('\n')[0]),
  blender_see: (a) =>
    cardTitle('Blender 视图', a.viewpoint || 'viewport', a.mode || 'frame', a.aspect),
  blender_run: (a) =>
    cardTitle('Blender 作业', a.action || (a.kind ? 'submit' : 'list'), a.kind, a.id),
  blender_inspect: (a) => cardTitle('Blender 只读检查', a.command || 'help'),
}

export function renderOne(_args: unknown, value: unknown): ContentBlock[] {
  const v = asRecord(value)
  const blocks: ContentBlock[] = [
    { type: 'text', text: typeof value === 'string' ? value : String(v.text || '') },
  ]
  if (v.image) blocks.push(v.image as ImageContent)
  for (const im of asArray(v.images)) blocks.push(im as ImageContent)
  return blocks
}

/* ────────────────────────────────────────────────────────────────────────────
 * v0.9.3：结构化回执 —— **两个 text block**
 *   block 0 = 单行 JSON 信封（可直接 JSON.parse，字段稳定；不必再手写正则从
 *             "中文前言 + stdout 尾 + result: {...}" 里抠）
 *   block 1 = 人读摘要（原样保留旧版的叙述性文本）
 * 为什么用两个 block：宿主对 tool 结果只透传 ContentBlock[]（text/image/file），
 * 没有 json block；而**每个 text block 在 provider 侧是一个独立的 text part**，
 * 所以"第一块就是纯 JSON"等价于"调用方拿得到一个可解析的结构化回执"。
 * ──────────────────────────────────────────────────────────────────────────── */

/** 安全 JSON.stringify（循环引用/大对象不炸；超长返回 null 由调用方给路径） */
export function safeStringify(v: unknown): string | null {
  try {
    return JSON.stringify(v)
  } catch {
    return null
  }
}
/** 带结构化信封的工具回执：value = {text, envelope?, image?, images?} */
export function renderStructured(_args: unknown, value: unknown): ContentBlock[] {
  const v = asRecord(value)
  const blocks: ContentBlock[] = []
  if (v.envelope) {
    const s = safeStringify(v.envelope)
    if (s) blocks.push({ type: 'text', text: s })
  }
  blocks.push({ type: 'text', text: String(v.text || '') })
  if (v.image) blocks.push(v.image as ImageContent)
  for (const im of asArray(v.images)) blocks.push(im as ImageContent)
  return blocks
}
