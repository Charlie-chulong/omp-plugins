#!/usr/bin/env node
/** Compile the standalone Blender runtime before the native OMP extension. */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')

const TARGETS = {
  host: { config: 'tsconfig.json', label: 'host tsc (src → lib)' },
  runtime: { config: 'tsconfig.runtime.json', label: 'runtime tsc (runtime → lib/runtime)' },
}

const target = (process.argv[2] || '').toLowerCase()
if (target !== 'all' && !TARGETS[target]) {
  console.error('build: usage: node scripts/build.mjs <host|runtime|all>')
  process.exit(2)
}

const printed = spawnSync(process.execPath, [path.join(HERE, 'typecheck.mjs'), '--print'], {
  cwd: ROOT,
  encoding: 'utf8',
  env: process.env,
})
if (printed.status !== 0) {
  console.error(String(printed.stderr || printed.stdout || '').trim())
  process.exit(2)
}
const tsc = (printed.stdout || '').trim()

function compile(name) {
  const spec = TARGETS[name]
  const lib = path.join(ROOT, 'lib')
  rmSync(path.join(lib, '.build-ok'), { force: true })
  if (name === 'runtime') {
    rmSync(path.join(lib, 'runtime'), { recursive: true, force: true })
  } else if (existsSync(lib)) {
    for (const entry of readdirSync(lib)) {
      if (entry === 'runtime' || entry === '.build.lock') continue
      rmSync(path.join(lib, entry), { recursive: true, force: true })
    }
  }
  console.log('build: ' + spec.label + ' · tsc=' + tsc)
  const r = spawnSync(process.execPath, [tsc, '-p', path.join(ROOT, spec.config)], {
    cwd: ROOT,
    stdio: 'inherit',
    env: process.env,
  })
  return typeof r.status === 'number' ? r.status : 1
}

if (target === 'all') {
  for (const name of ['runtime', 'host']) {
    const code = compile(name)
    if (code !== 0) process.exit(code)
  }
  writeFileSync(
    path.join(ROOT, 'lib', '.build-ok'),
    JSON.stringify({ builtAt: new Date().toISOString() }) + '\n',
  )
  console.log('build: native OMP extension and Blender runtime OK')
  process.exit(0)
}

const code = compile(target)
if (code !== 0) process.exit(code)
// Host code has no separate DSH Web/TUI bundle.
process.exit(0)
