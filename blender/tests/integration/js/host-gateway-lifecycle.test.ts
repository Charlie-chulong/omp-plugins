import { once } from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import plugin from '../../../src/index'
import { getChild } from '../../../src/host/backend/spawn'
import { freePort } from '../../helpers/backend'
import { createFakeContext } from '../../helpers/fake-context'

it('starts one owned Gateway and leaves it available for another OMP session after shutdown', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'omp-gateway-owner-'))
  const port = await freePort()
  const first = createFakeContext({ sessionId: 'first', cwd: dir })
  const second = createFakeContext({ sessionId: 'second', cwd: dir })
  vi.stubEnv('DSH_BLENDER_WORKDIR', dir)
  vi.stubEnv('OMP_BLENDER_AUTO_START', 'true')
  vi.stubEnv('DSH_BLENDER_TEST_NO_SPAWN', '0')
  try {
    first.install(plugin, port)
    second.install(plugin, port)
    expect(getChild(port)).toBeNull()
    await first.emit('session_start', {})
    const child = getChild(port)
    expect(child?.pid).toBeGreaterThan(0)
    await second.emit('session_start', {})
    await first.emit('session_shutdown', {})
    const health = async () =>
      (await (await fetch(`http://127.0.0.1:${port}/health`)).json()) as {
        gateway: { pid: number; port: number; hostId: string }
      }
    expect((await health()).gateway).toMatchObject({
      pid: child!.pid,
      port,
      hostId: process.env.DSH_HOST_ID || `omp-host-${process.pid}`,
    })
    const status = await second.execute('blender_session', { action: 'list' })
    expect(status.content).toContainEqual({
      type: 'text',
      text: expect.stringContaining('SESSION list'),
    })
    await second.emit('session_shutdown', {})
    expect((await health()).gateway.pid).toBe(child!.pid)
  } finally {
    await first.emit('session_shutdown', {})
    await second.emit('session_shutdown', {})
    const child = getChild(port)
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      child.kill('SIGTERM')
      await exited
    }
    vi.unstubAllEnvs()
    await fs.rm(dir, { recursive: true, force: true })
  }
}, 30000)
