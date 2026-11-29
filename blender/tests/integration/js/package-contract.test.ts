import { afterAll, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { pkgPath, PKG_ROOT } from '../../helpers/pkg'
import { ensureBuild } from '../../helpers/ensure-build'

ensureBuild()
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-t14-pack-'))
/**
 * Environment for the child npm. Strip every inherited npm_config_* /
 * npm_lifecycle_* entry: when the whole suite runs under `npm test`, npm
 * exports npm config with BOTH cases (NPM_CONFIG_CACHE="..." and
 * npm_config_cache="..."). Spreading process.env then keeps the uppercase
 * value, and on Windows (case-insensitive environment) the inherited default
 * cache wins over the per-test cache override -> EPERM on the user profile.
 */
function npmEnvFor(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(process.env)) {
    const lower = key.toLowerCase()
    if (lower.startsWith('npm_config_') || lower.startsWith('npm_lifecycle_')) continue
    env[key] = value
  }
  return { ...env, ...extra }
}

const npmEnv = npmEnvFor({
  TEMP: tmpRoot,
  TMP: tmpRoot,
  npm_config_cache: path.join(tmpRoot, 'npm-cache'),
  npm_config_offline: 'true',
  npm_config_audit: 'false',
  npm_config_fund: 'false',
  npm_config_ignore_scripts: 'true',
  npm_config_legacy_peer_deps: 'true',
})

function npm(args: string[]): string {
  return execFileSync('npm', args, {
    cwd: PKG_ROOT,
    env: npmEnv,
    encoding: 'utf8',
    shell: true,
    timeout: 60000,
  })
}

function packMeta(raw: string): any {
  const start = raw.search(/[[{]/)
  const parsed = JSON.parse(raw.slice(start))
  return Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0]
}

afterAll(() => {
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true })
  } catch (e) {}
})

describe('npm package install contract', () => {
  it('packs the executable runtime and modeling resources without build environments', () => {
    const outDir = path.join(tmpRoot, 'pack')
    fs.mkdirSync(outDir, { recursive: true })
    const raw = npm(['pack', '--json', '--pack-destination', outDir])
    const meta = packMeta(raw)
    expect(meta.name).toBe('omp-blender-plugin')
    expect(meta.version).toBe(JSON.parse(fs.readFileSync(pkgPath('package.json'), 'utf8')).version)
    const files = meta.files.map((f: any) => f.path)
    expect(files).toContain('lib/index.js')
    expect(files).toContain('lib/runtime/gateway.js')
    expect(files).toContain('lib/runtime/catalog/index.js')
    expect(files).toContain('extension/dsh_blender_bridge.zip')
    expect(files).toContain('extension/dsh_blender_bridge/__init__.py')
    expect(files).toContain('package.json')
    expect(files.some((f: string) => f.startsWith('skills/'))).toBe(true)
    expect(files.some((f: string) => f.startsWith('docs/'))).toBe(true)
    expect(files.some((f: string) => f.includes('ext/venv'))).toBe(false)
    expect(files.some((f: string) => f.includes('node_modules'))).toBe(false)
    expect(files.some((f: string) => f.includes('pkg.tgz'))).toBe(false)
    expect(files.some((f: string) => f.endsWith('.pyc'))).toBe(false)
    // runtime/source TypeScript must not ship; .d.ts declarations are allowed (package types).
    expect(files.some((f: string) => f.endsWith('.ts') && !f.endsWith('.d.ts'))).toBe(false)
    expect(files.some((f: string) => f.startsWith('runtime/') && /\.(?:ts|mts)$/.test(f))).toBe(
      false,
    )
    expect(files.some((f: string) => f.startsWith('runtime/') && f.endsWith('.py'))).toBe(true)
  })

  it('installs offline and loads a native factory without DSH dependencies', async () => {
    const outDir = path.join(tmpRoot, 'install-pack')
    fs.mkdirSync(outDir, { recursive: true })
    const raw = npm(['pack', '--json', '--pack-destination', outDir])
    const meta = packMeta(raw)
    const tgz = path.join(outDir, meta.filename)
    expect(fs.existsSync(tgz)).toBe(true)

    const app = path.join(tmpRoot, 'app')
    fs.mkdirSync(app, { recursive: true })
    npm([
      'install',
      '--prefix',
      app,
      '--no-audit',
      '--no-fund',
      '--ignore-scripts',
      '--legacy-peer-deps',
      '--offline',
      tgz,
    ])

    const installed = path.join(app, 'node_modules', 'omp-blender-plugin')
    const pkg = JSON.parse(fs.readFileSync(path.join(installed, 'package.json'), 'utf8'))
    expect(pkg.omp.extensions).toEqual(['./lib/index.js'])
    expect(pkg.omp.skills).toEqual(['./skills/blender-modeling'])
    // The installed package path is selected by this test's temporary registry.
    const entry = await import(pathToFileURL(path.join(installed, 'lib', 'index.js')).href)
    expect(typeof entry.default).toBe('function')
    expect(fs.existsSync(path.join(installed, 'lib', 'index.js'))).toBe(true)
    expect(fs.existsSync(path.join(installed, 'lib', 'runtime', 'gateway.js'))).toBe(true)
    expect(fs.existsSync(path.join(installed, 'runtime', 'server.mjs'))).toBe(false)
    expect(fs.existsSync(path.join(installed, 'extension', 'dsh_blender_bridge.zip'))).toBe(true)
    expect(
      fs.existsSync(path.join(installed, 'extension', 'dsh_blender_bridge', '__init__.py')),
    ).toBe(true)
    expect(fs.existsSync(path.join(installed, 'skills', 'blender-modeling', 'SKILL.md'))).toBe(true)

    execFileSync(process.execPath, ['--check', path.join(installed, 'lib', 'index.js')], {
      encoding: 'utf8',
    })

    expect(
      meta.files
        .filter((f: { path: string }) => f.path.endsWith('.zip'))
        .map((f: { path: string }) => f.path),
    ).toEqual(['extension/dsh_blender_bridge.zip'])
    expect(
      Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies }).some((name) =>
        name.startsWith('@deepseek-ai/'),
      ),
    ).toBe(false)
  }, 30000)
})
