import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * v0.8.10（版本自证）：工具描述统一带版本前缀。
 * description 由**已加载的那份 lib** 生成 → 会话里一眼能看出自己跑的是哪一代，
 * 不会再出现「读的是新源码、跑的是旧 lib」那种排查事故（外部反馈 j20-build 的元教训）。
 */
export const PLUGIN_VERSION = '3.1.0-alpha.1'

// 后端与 Blender 侧模块都放在插件包的 runtime/ 下 → 整个包可搬到任意目录（WSL 或 Windows）
export const HERE = path.dirname(fileURLToPath(import.meta.url))
/**
 * Runtime 源码是 TypeScript，运行时入口是构建产物 lib/runtime/gateway.js。
 * - 生产/打包布局：HERE = <pkg>/lib → <pkg>/lib/runtime/gateway.js
 * - 开发/测试布局：HERE = <pkg>/src → <pkg>/lib/runtime/gateway.js（先 build）
 * DSH_BLENDER_GATEWAY_ENTRY 覆盖仍然最高优先级（排障/自定义安装位置用）。
 */
export function resolveGatewayPath(
  here: string = HERE,
  env: NodeJS.ProcessEnv = process.env,
  exists: (p: string) => boolean = existsSync,
): string {
  const override = env.DSH_BLENDER_GATEWAY_ENTRY || env.DSH_BLENDER_SERVER
  if (override) return override
  const candidates = [
    path.join(here, 'runtime', 'gateway.js'),
    path.join(here, '..', 'lib', 'runtime', 'gateway.js'),
  ]
  for (const candidate of candidates) {
    if (exists(candidate)) return candidate
  }
  // 未构建时仍返回构建布局路径：错误信息指向真实缺失的产物，而不是已删除的旧 .mjs。
  return candidates[0]
}
export const GATEWAY_PATH = resolveGatewayPath()
export const HOSTNAME = '127.0.0.1'

/** 后端未就绪时的统一提示（不假设任何本机路径） */
export const BACKEND_HINT =
  '用 /blender connect 启动本 OMP 宿主的 Gateway，在 Blender 扩展面板点 Connect，然后用 /blender doctor 排查。' +
  '端口已被其他宿主占用时，设置独立的 DSH_BLENDER_GATEWAY_PORT（见 docs/配置参考.md）。'

/**
 * 原生 vTool 执行边界的固定截止预算。
 * HTTP/后端预算先结束，留出返回回执的余量；取消等待不保证 Blender 任务已终止。
 */
export const T = {
  see: 300000, // 内部 max(/view 180s, /frame.png 60s) + 余量
  act: 300000, // /act 180s + 回帧 60s + 余量
  commands: 60000, // 只读清单
  headless: 1200000,
  plan: 360000, // /plan 内部 300s
  txn: 360000, // /txn 内部 300s
}

/** 宿主取消（exec.signal abort）时的统一措辞：只说"等待被取消"，不谎称任务失败 */
export const ABORT_HINT =
  '宿主取消了本次等待（exec.signal 已 abort：用户打断或 per-tool 截止）。' +
  '服务端任务可能仍在跑 —— 长任务请用 blender_run（submit → wait/collect 按 jobId 回收）；' +
  '本插件的内部超时通常先于宿主截止触发，正常情况看到的是上面这类可读错误。'
