import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { ExtensionContext } from '@oh-my-pi/pi-coding-agent'

const h = vi.hoisted(() => {
  const children: Array<{
    pid: number
    exitCode: number | null
    signalCode: string | null
    kill: Mock
    unref: Mock
    on: Mock
    listeners: Map<string, (...args: unknown[]) => void>
  }> = []
  const spawn = vi.fn(() => {
    const listeners = new Map<string, (...args: unknown[]) => void>()
    const child = {
      pid: 4321 + children.length,
      exitCode: null as number | null,
      signalCode: null as string | null,
      kill: vi.fn(() => true),
      unref: vi.fn(),
      on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
        listeners.set(event, handler)
      }),
      listeners,
    }
    children.push(child)
    return child
  })
  return { children, spawn }
})
vi.mock('node:child_process', () => ({ spawn: h.spawn }))
import { childAlive, getChild, spawnChild } from '../../../src/host/backend/spawn.js'
import { EXEC_CTX } from '../../../src/host/exec-context.js'

afterEach(() => {
  for (const child of h.children) child.listeners.get('exit')?.()
  h.children.length = 0
  h.spawn.mockClear()
  vi.restoreAllMocks()
})

describe('native per-port backend ownership', () => {
  it('uses Node/Electron-safe spawn options and caller workspace', () => {
    const context = {
      cwd: '/caller/workspace',
      sessionManager: { getSessionId: () => 'spawn' },
    } as unknown as ExtensionContext
    EXEC_CTX.run({ context }, () => spawnChild(29877))
    expect(h.spawn).toHaveBeenCalledWith(
      process.execPath,
      [expect.stringMatching(/gateway\.js$/), '--port', '29877'],
      expect.objectContaining({
        cwd: '/caller/workspace',
        env: expect.objectContaining({
          ELECTRON_RUN_AS_NODE: '1',
          DSH_BLENDER_GATEWAY_PORT: '29877',
        }),
        stdio: ['ignore', expect.any(Number), expect.any(Number)],
        detached: false,
        windowsHide: true,
      }),
    )
    const child = h.children[0]!
    expect(child.on.mock.invocationCallOrder[0]).toBeLessThan(
      child.unref.mock.invocationCallOrder[0]!,
    )
    expect(childAlive(29877)).toBe(true)
  })
  it('keeps independent port handles and does not replace a busy child', () => {
    spawnChild(29877)
    spawnChild(29878)
    spawnChild(29877)
    expect(h.spawn).toHaveBeenCalledTimes(2)
    expect(getChild(29877)).not.toBe(getChild(29878))
    h.children[0]!.listeners.get('exit')?.()
    expect(getChild(29877)).toBeNull()
    expect(childAlive(29878)).toBe(true)
  })
  it('contains asynchronous spawn errors and forgets only that port', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    spawnChild(29877)
    spawnChild(29878)
    h.children[0]!.listeners.get('error')?.(new Error('EPERM'))
    expect(getChild(29877)).toBeNull()
    expect(childAlive(29878)).toBe(true)
    h.children[1]!.signalCode = 'SIGTERM'
    expect(childAlive(29878)).toBe(false)
  })
})
