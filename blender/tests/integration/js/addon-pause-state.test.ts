import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startBackend, type Backend } from '../../helpers/backend'
import { startFakeWsAddon } from '../../helpers/fake-ws-addon.mjs'

const HOLDER = 'pause-observer'

describe('Gateway channel pause state', () => {
  let backend: Backend
  let addon: Awaited<ReturnType<typeof startFakeWsAddon>>
  let paused = true

  beforeAll(async () => {
    backend = await startBackend({ env: { DSH_BLENDER_HOLDER: HOLDER } })
    addon = await startFakeWsAddon({
      gatewayPort: backend.port,
      behavior: (type: string) => {
        if (type === 'get_addon_info')
          return {
            status: 'success',
            result: { name: 'fake', version: '2.0.0', protocol: 12, paused: paused },
          }
        if (paused) return { status: 'error', message: 'AI 操作已暂停（fake addon）' }
        return { status: 'success', result: { type } }
      },
    })
    await addon.ready
    await backend.post('/lease', { holder: HOLDER, ttlMs: 60000 })
  })
  afterAll(async () => {
    await addon.close()
    await backend.stop()
  })

  const state = async () => (await backend.get('/host/state')).json

  it('flips to paused after the addon refuses', async () => {
    const refused = await backend.post('/cmd', {
      name: 'execute_code',
      params: { code: 'print(1)' },
      timeoutMs: 5000,
      holder: HOLDER,
    })
    expect(refused.status).toBe(200)
    expect(refused.json.ok).toBe(false)
    expect(String(refused.json.error)).toContain('已暂停')
    const pausedState = await state()
    expect(pausedState.channel.aiPaused).toBe(true)
  })

  it('clears the pause after one successful command', async () => {
    paused = false
    const ok = await backend.post('/cmd', {
      name: 'execute_code',
      params: { code: 'print(1)' },
      timeoutMs: 5000,
      holder: HOLDER,
    })
    expect(ok.status).toBe(200)
    expect(ok.json.ok).toBe(true)
    const cleared = await state()
    expect(cleared.channel.aiPaused).toBe(false)
    expect(cleared.channel.lastOkAgeMs).not.toBeNull()
  })
})
