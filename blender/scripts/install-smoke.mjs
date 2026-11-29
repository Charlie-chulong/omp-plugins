#!/usr/bin/env node
/** Install the release tarball outside this checkout and run the target OMP Node SDK. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
assert.ok(process.env.SDK_ROOT, 'Set SDK_ROOT to the target OMP SDK package root')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-blender-install-'))
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !/^npm_(config|lifecycle)_/i.test(key)),
)
try {
  const packed = execFileSync(
    'npm',
    ['pack', '--ignore-scripts', '--json', '--pack-destination', tmp],
    {
      cwd: root,
      env,
      encoding: 'utf8',
      timeout: 60000,
      maxBuffer: 8 * 1024 * 1024,
    },
  )
  const [meta] = JSON.parse(packed)
  const files = new Set(meta.files.map((file) => file.path))
  for (const required of [
    'lib/index.js',
    'lib/runtime/gateway.js',
    'runtime/py/modules.json',
    'extension/dsh_blender_bridge.zip',
    'skills/blender-modeling/SKILL.md',
  ]) {
    assert.ok(files.has(required), `Package is missing ${required}`)
  }
  assert.ok(![...files].some((file) => /node_modules|__pycache__|\.pyc$/.test(file)))
  const app = path.join(tmp, 'app')
  execFileSync(
    'npm',
    [
      'install',
      '--prefix',
      app,
      '--offline',
      '--ignore-scripts',
      '--omit=dev',
      '--no-audit',
      '--no-fund',
      path.join(tmp, meta.filename),
    ],
    {
      cwd: root,
      env,
      encoding: 'utf8',
      timeout: 60000,
    },
  )
  const pkgRoot = path.join(app, 'node_modules', 'omp-blender-plugin')
  const pkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'))
  assert.deepEqual(pkg.omp.extensions, ['./lib/index.js'])
  assert.equal(pkg.dependencies, undefined)
  assert.equal(pkg.peerDependencies, undefined)
  console.log(
    'SMOKE package',
    JSON.stringify({ name: pkg.name, version: pkg.version, productionDependencies: 0 }),
  )
  execFileSync(process.execPath, [path.join(root, 'scripts', 'smoke-driver.mjs')], {
    cwd: app,
    env: {
      ...env,
      HOME: path.join(tmp, 'home'),
      PI_CODING_AGENT_DIR: path.join(tmp, 'agent'),
      PI_CONFIG_DIR: '.omp',
      PI_PROFILE: '',
      XDG_DATA_HOME: path.join(tmp, 'data'),
      XDG_STATE_HOME: path.join(tmp, 'state'),
      XDG_CACHE_HOME: path.join(tmp, 'cache'),
      SMOKE_PLUGIN_ROOT: pkgRoot,
      SMOKE_WORK_ROOT: tmp,
    },
    stdio: 'inherit',
    timeout: 240000,
  })
  console.log('SMOKE PASS')
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
