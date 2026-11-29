import { afterEach, describe, expect, it, vi } from 'vitest'
import { hostId } from '../../../src/host/exec-context'
import { ensureBackend } from '../../../src/host/backend/index'
import { spawnChild } from '../../../src/host/backend/spawn'

vi.mock('../../../src/host/backend/spawn', () => ({ childAlive: () => false, spawnChild: vi.fn() }))
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.mocked(spawnChild).mockClear()
})

describe('Gateway port ownership', () => {
  it.each([{ ok: true }, { ok: true, gateway: { hostId: 'another-host' } }])(
    'leaves a foreign listener untouched',
    async (body) => {
      vi.stubEnv('DSH_BLENDER_TEST_NO_SPAWN', '0')
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(body))
      expect(await ensureBackend(29880)).toBe(false)
      expect(spawnChild).not.toHaveBeenCalled()
    },
  )

  it('shares one startup and readiness probe across simultaneous sessions', async () => {
    vi.stubEnv('DSH_BLENDER_TEST_NO_SPAWN', '0')
    vi.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(Response.json({ ok: true, gateway: { hostId: hostId() } }))
    const first = ensureBackend(29880)
    const second = ensureBackend(29880)
    expect(first).toBe(second)
    expect(await Promise.all([first, second])).toEqual([true, true])
    expect(spawnChild).toHaveBeenCalledExactlyOnceWith(29880)
  })
})
