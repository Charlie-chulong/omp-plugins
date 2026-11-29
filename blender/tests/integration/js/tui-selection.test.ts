import { describe, expect, it, vi } from 'vitest'
import { createSelectionStore } from '../../../runtime/selectionstore.js'
import type { ExtensionContext } from '@oh-my-pi/pi-coding-agent'
import {
  registerSelection,
  stageSelection,
  selectionStatus,
  clearSelection,
  watchSelection,
} from '../../../src/host/selection.js'
import { EXEC_CTX } from '../../../src/host/exec-context.js'
import { createFakeContext } from '../../helpers/fake-context.js'
import { startFakeHost } from '../../helpers/fake-http.js'

const PAYLOAD = {
  selection: {
    kind: 'collection',
    collection: 'Assembly',
    count: 5000,
    names: ['Cube'],
    active: 'Cube',
    mode: 'EDIT',
    truncated: true,
    objects: [{ name: 'Cube', type: 'MESH', dimensions_mm: [10, 20, 30] }],
    collections: [{ name: 'Assembly', count: 5000 }],
    sub: {
      type: 'MESH',
      object: 'Cube',
      mode: 'EDIT',
      counts: { vertices: 5000 },
      indices: { vertices: [1, 2, 3] },
      truncated: true,
    },
  },
  scene: { name: 'Scene', file: '/asset.blend' },
  activity: { human_active: true },
}

describe('native session-scoped Blender selection', () => {
  it('reports omitted object and collection details as truncated', () => {
    const store = createSelectionStore()
    store.put({
      selection: {
        count: 200,
        names: Array.from({ length: 200 }, (_, index) => 'Part' + String(index)),
        objects: Array.from({ length: 200 }, (_, index) => ({
          name: 'Part' + String(index),
          type: 'MESH',
        })),
        collections: Array.from({ length: 100 }, (_, index) => ({
          name: 'Collection' + String(index),
          count: 2,
        })),
      },
    })
    expect(store.snapshot().selection?.truncated).toBe(true)
    expect(store.snapshot().selection?.objects).toHaveLength(50)
    expect(store.snapshot().selection?.collections).toHaveLength(50)
  })

  it('claims atomically and preserves capture recipient even after its lease expires', () => {
    let now = 0
    const store = createSelectionStore(() => now)
    expect(store.designate('one').ok).toBe(true)
    expect(store.designate('two').ok).toBe(false)
    store.put(PAYLOAD)
    now = 60001
    expect(store.designate('two').ok).toBe(true)
    expect(store.claim('two', 1).error).toBe('selection_recipient_mismatch')
    expect(store.claim('one', 1).claimed).toBe(true)
    expect(store.claim('one', 1).error).toBe('selection_already_claimed')
    store.put(PAYLOAD)
    expect(store.claim('two', 2).claimed).toBe(true)
  })

  it('stages once in the claiming session and attaches only on its next user prompt', async () => {
    const store = createSelectionStore(() => Date.now() - 700000)
    store.put(PAYLOAD)
    const host = await startFakeHost((req) => {
      if (new URL(req.path, 'http://localhost').pathname === '/host/selection/latest')
        return { json: store.snapshot('omp-session-' + req.headers['x-dsh-session-id']) }
      if (req.path === '/host/selection/consume')
        return {
          json:
            req.body.action === 'claim'
              ? store.claim(req.body.holder, req.body.seq)
              : store.designate(req.body.holder, req.body.release),
        }
      return { json: { ok: true } }
    })
    const f = createFakeContext({ sessionId: 'selection-one' })
    const one = f.callContext('selection-one')
    const two = f.callContext('selection-two')
    registerSelection(f.ctx, host.port)
    const send = vi.spyOn(f.ctx, 'sendMessage')
    const editor = vi.spyOn(one.ui, 'setEditorText')
    try {
      expect(await EXEC_CTX.run({ context: one }, () => stageSelection(host.port))).toContain(
        'staged',
      )
      expect(EXEC_CTX.run({ context: two }, selectionStatus)).toBeUndefined()
      const handler = f.handlers.get('before_agent_start')![0]!
      expect(await handler({ reason: 'prompt', prompt: 'operate' }, two)).toBeUndefined()
      expect(await handler({ reason: 'revive', prompt: '' }, one)).toBeUndefined()
      const result = (await handler(
        { reason: 'prompt', prompt: 'Inspect these vertices' },
        one,
      )) as { message: { content: string; details: Record<string, unknown> } }
      expect(result.message.content).toContain('stale')
      expect(result.message.details.selection).toMatchObject(PAYLOAD.selection)
      expect(result.message.details.scene).toEqual(PAYLOAD.scene)
      expect(await handler({ reason: 'prompt', prompt: 'again' }, one)).toBeUndefined()
      expect(host.requests.filter((req) => req.body?.action === 'claim')).toHaveLength(1)
      expect(send).not.toHaveBeenCalled()
      expect(editor).not.toHaveBeenCalled()
    } finally {
      EXEC_CTX.run({ context: one }, clearSelection)
      await f.emit('session_shutdown', {}, one)
      await host.close()
      vi.restoreAllMocks()
    }
  })

  it('retains staging and designation when a pre-switch is vetoed, then cleans the captured old holder on commit', async () => {
    const store = createSelectionStore()
    store.put(PAYLOAD)
    const host = await startFakeHost((req) => {
      if (new URL(req.path, 'http://localhost').pathname === '/host/selection/latest')
        return { json: store.snapshot('omp-session-' + req.headers['x-dsh-session-id']) }
      return {
        json:
          req.body.action === 'claim'
            ? store.claim(req.body.holder, req.body.seq)
            : store.designate(req.body.holder, req.body.release),
      }
    })
    const f = createFakeContext()
    let id = 'veto-one'
    const context = {
      ...f.callContext(),
      sessionManager: { getSessionId: () => id },
    } as unknown as ExtensionContext
    registerSelection(f.ctx, host.port)
    let veto = true
    f.ctx.on('session_before_switch', () => (veto ? { cancel: true } : undefined))
    try {
      await f.emit('session_start', {}, context)
      await EXEC_CTX.run({ context }, () => stageSelection(host.port))
      await EXEC_CTX.run({ context }, () => watchSelection(host.port, context, true))
      expect(await f.emit('session_before_switch', {}, context)).toContainEqual({ cancel: true })
      expect(EXEC_CTX.run({ context }, selectionStatus)?.selection).toMatchObject(PAYLOAD.selection)
      expect(store.designate('another-session').ok).toBe(false)
      expect(host.requests.some((req) => req.body?.release === true)).toBe(false)
      veto = false
      await f.emit('session_before_switch', {}, context)
      id = 'veto-two'
      await f.emit('session_switch', {}, context)
      expect(EXEC_CTX.run({ context: f.callContext('veto-one') }, selectionStatus)).toBeUndefined()
      expect(EXEC_CTX.run({ context }, selectionStatus)).toBeUndefined()
      expect(host.requests.find((req) => req.body?.release === true)?.body.holder).toBe(
        'omp-session-veto-one',
      )
      expect(store.designate('another-session').ok).toBe(true)
    } finally {
      await f.emit('session_shutdown', {}, context)
      await host.close()
    }
  })

  it('requires an exclusive recipient designation before automatic addon staging', async () => {
    const store = createSelectionStore()
    const host = await startFakeHost((req) => ({
      json:
        req.body?.action === 'recipient'
          ? store.designate(req.body.holder, req.body.release)
          : store.snapshot(),
    }))
    const f = createFakeContext({ sessionId: 'watch-one' })
    const one = f.callContext('watch-one')
    const two = f.callContext('watch-two')
    registerSelection(f.ctx, host.port)
    try {
      expect(
        await EXEC_CTX.run({ context: one }, () => watchSelection(host.port, one, true)),
      ).toContain('exclusive')
      expect(
        await EXEC_CTX.run({ context: two }, () => watchSelection(host.port, two, true)),
      ).toContain('recipient unchanged')
      store.put(PAYLOAD)
      expect(store.snapshot('omp-session-watch-one').recipient).toBe('omp-session-watch-one')
      await f.emit('session_shutdown', {}, one)
      expect(store.designate('omp-session-watch-two').ok).toBe(true)
    } finally {
      await f.emit('session_shutdown', {}, one)
      await host.close()
    }
  })
})
