#!/usr/bin/env node
/** Use the package's pinned TypeScript compiler; typechecking never emits files. */
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tsc = createRequire(import.meta.url).resolve('typescript/lib/tsc.js')
const args = process.argv.slice(2).filter((arg) => arg !== '--')
if (args.includes('--print')) {
  console.log(tsc)
} else {
  const hasProject = args.some(
    (arg) => arg === '-p' || arg === '--project' || arg.startsWith('--project='),
  )
  const base = hasProject ? ['--noEmit'] : ['-p', path.join(root, 'tsconfig.json'), '--noEmit']
  const result = spawnSync(process.execPath, [tsc, ...base, ...args], {
    cwd: root,
    stdio: 'inherit',
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}
