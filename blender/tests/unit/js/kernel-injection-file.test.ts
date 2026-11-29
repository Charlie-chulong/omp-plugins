import { describe, expect, it, vi } from 'vitest'
import { AUDIT_PATH, pyModuleFile, pyModuleNames } from '../../../runtime/paths.js'
import { injectModule, preloadChunk, type KernelIoDeps } from '../../../runtime/core/kernel/api.js'

describe('kernel module injection', () => {
  it.each(['connect ECONNREFUSED 127.0.0.1', 'connect timeout', 'socket closed'])(
    'does not retry module injection after transport failure: %s',
    async (message) => {
      const failure = new Error(message)
      const send = vi.fn().mockRejectedValue(failure)
      const deps = { injected: new Set<string>(), addon: { send } } as unknown as KernelIoDeps
      await expect(injectModule(deps, AUDIT_PATH, 'AUDIT_READY', 'AUDIT_VERSION')).rejects.toBe(
        failure,
      )
      expect(send).toHaveBeenCalledTimes(1)
    },
  )

  it('still injects when a reachable addon reports a stale kernel presence-check error', async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error('AttributeError: kernel module has no expected attribute'))
      .mockResolvedValueOnce({ result: 'AUDIT_READY' })
    const deps = { injected: new Set<string>(), addon: { send } } as unknown as KernelIoDeps
    await expect(injectModule(deps, AUDIT_PATH, 'AUDIT_READY', 'AUDIT_VERSION')).resolves.toBe(true)
    expect(send).toHaveBeenCalledTimes(2)
    expect(deps.injected.has(AUDIT_PATH)).toBe(true)
  })

  it('gives preloaded modules their real __file__ path', () => {
    const code = preloadChunk('audit')
    expect(code).toContain('"__file__": ' + JSON.stringify(AUDIT_PATH))
    expect(pyModuleFile('audit')).toBe(AUDIT_PATH)
    expect(code).toContain('"__name__": "audit"')
  })

  it('gives every registered preload module its real __file__', () => {
    for (const name of pyModuleNames()) {
      const code = preloadChunk(name)
      expect(code).toContain('"__file__": ' + JSON.stringify(pyModuleFile(name)))
    }
  })

  it('sets __file__ before injecting a module into the kernel globals', async () => {
    const calls: string[] = []
    const deps = {
      injected: new Set<string>(),
      addon: {
        send: async (_command: string, args: { code: string }) => {
          calls.push(args.code)
          return { result: calls.length === 1 ? 'HAVE False FP none' : 'AUDIT_READY' }
        },
      },
    } as unknown as Parameters<typeof injectModule>[0]

    await injectModule(deps, AUDIT_PATH, 'AUDIT_READY', 'AUDIT_VERSION')

    expect(calls).toHaveLength(2)
    const injected = calls[1]
    const fileLine = injected.indexOf('__file__ = ' + JSON.stringify(AUDIT_PATH))
    expect(fileLine).toBeGreaterThanOrEqual(0)
    expect(fileLine).toBeLessThan(injected.indexOf('"""网格体检 public facade'))
    expect(injected).toContain('AUDIT_READY')
  })
})
