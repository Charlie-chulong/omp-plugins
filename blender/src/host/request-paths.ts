import { isAbsolute, resolve, win32 } from 'node:path'
import { isRecord } from '../contracts/dynamic.js'
import { execCwd } from './exec-context.js'

const PATH_FIELDS: Record<string, true> = {
  file: true,
  script_file: true,
  workdir: true,
  outdir: true,
  out_json: true,
  path: true,
  out: true,
  output: true,
  report_path: true,
  save_before: true,
  addon_file: true,
}

/** Resolve explicit filesystem fields, not arbitrary Python, Blender property paths or env values. */
function requestPaths(args: Record<string, unknown>): Record<string, unknown> {
  let mapped = args
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(PATH_FIELDS, key) || typeof value !== 'string' || !value.trim()) continue
    // Blender // templates are relative to the .blend file; Windows paths may arrive on POSIX.
    if (isAbsolute(value) || win32.isAbsolute(value)) continue
    if (mapped === args) mapped = { ...args }
    mapped[key] = resolve(execCwd(), value)
  }
  return mapped
}

export function toolRequestPaths(
  name: string,
  args: Record<string, unknown>,
): Record<string, unknown> {
  if (name !== 'blender_py' && name !== 'blender_run' && name !== 'blender_op') return args
  const mapped = requestPaths(args)
  if (name !== 'blender_op' && !(name === 'blender_run' && args.action === 'tune')) return mapped
  let nested: unknown = args.args
  if (typeof nested === 'string') {
    try {
      nested = JSON.parse(nested)
    } catch {
      return mapped
    } // let the tool report malformed JSON
  }
  if (!isRecord(nested)) return mapped
  const paths = requestPaths(nested)
  return paths === nested ? mapped : { ...mapped, args: paths }
}
