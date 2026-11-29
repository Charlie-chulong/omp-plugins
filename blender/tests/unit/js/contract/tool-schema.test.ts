import { describe, expect, it, vi } from 'vitest'
import plugin from '../../../../src/index'
import { vTool } from '../../../../src/contracts/tool'
import { EXEC_CTX } from '../../../../src/host/exec-context'
import { renderStructured } from '../../../../src/ui/cards'
import { pngImage } from '../../../../src/utils/image'
import { createFakeContext } from '../../../helpers/fake-context'
import { TINY_PNG } from '../../../helpers/fake-backend.mjs'
import { resolve } from 'node:path'
import { asRecord } from '../../../../src/contracts/dynamic'

const fake = createFakeContext()
fake.install(plugin, 9897)

describe('native schema and execution boundary', () => {
  it('requires a session action before execution', async () => {
    await expect(fake.execute('blender_session', {})).rejects.toThrow(/action/)
  })

  it.each([
    ['blender_see', { max_size: 'abc' }],
    ['blender_see', { max_size: 1.5 }],
    ['blender_see', { seconds: 'abc' }],
    ['blender_py', { see: 'false' }],
  ])('%s rejects wrong scalar types', async (name, args) => {
    await expect(fake.execute(name as string, args)).rejects.toThrow()
  })

  it('preserves structured JSON, scalar JSON and omitted optional arguments', async () => {
    const own = createFakeContext()
    own.ctx.registerTool(
      vTool(own.ctx, {
        name: 'json-boundary',
        description: 'JSON boundary',
        timeoutMs: 1000,
        parameters: { payload: { type: 'json' }, required: { type: 'string', required: true } },
        execute: (args) => ({ text: 'accepted', args }),
      }),
    )
    for (const payload of [{ nested: [1, { x: true }] }, [1, 'two'], true, null, '{"a":1}']) {
      const result = await own.execute('json-boundary', { required: 'yes', payload })
      expect(result.details).toEqual({ text: 'accepted', args: { required: 'yes', payload } })
    }
    expect((await own.execute('json-boundary', { required: 'yes' })).details).toEqual({
      text: 'accepted',
      args: { required: 'yes' },
    })
  })

  it('uses the actual per-call context and signal, including parallel calls', async () => {
    const own = createFakeContext()
    const captures: unknown[] = []
    own.ctx.registerTool(
      vTool(own.ctx, {
        name: 'context-boundary',
        description: 'Context boundary',
        timeoutMs: 1000,
        parameters: {},
        async execute() {
          await Promise.resolve()
          captures.push(EXEC_CTX.getStore())
          return { text: 'done' }
        },
      }),
    )
    const first = own.callContext('first'),
      second = own.callContext('second')
    const controller = new AbortController()
    await Promise.all([
      own.execute('context-boundary', {}, controller.signal, first),
      own.execute('context-boundary', {}, undefined, second),
    ])
    expect(captures).toHaveLength(2)
    expect(captures).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ context: first }),
        expect.objectContaining({ context: second }),
      ]),
    )
    const forwarded = asRecord(
      captures.find((capture) => asRecord(capture).context === first),
    ).signal
    expect(forwarded).toBeInstanceOf(AbortSignal)
    controller.abort()
    expect((forwarded as AbortSignal).aborted).toBe(true)
  })

  it('resolves explicit request paths in each invoking session, preserving absolute Windows and WSL forms', async () => {
    const own = createFakeContext()
    own.ctx.registerTool(
      vTool(own.ctx, {
        name: 'blender_run',
        description: 'Path boundary',
        timeoutMs: 1000,
        parameters: {
          script_file: { type: 'string' },
          file: { type: 'string' },
          outdir: { type: 'string' },
          workdir: { type: 'string' },
          out_json: { type: 'string' },
        },
        execute: (args) => ({ text: 'accepted', args }),
      }),
    )
    for (const cwd of [resolve('session-one'), resolve('session-two')]) {
      const result = await own.execute(
        'blender_run',
        {
          script_file: 'scripts/model.py',
          file: 'scene.blend',
          outdir: 'artifacts',
          workdir: '.',
          out_json: 'report.json',
        },
        undefined,
        own.callContext(cwd, cwd),
      )
      expect(asRecord(result.details).args).toEqual({
        script_file: resolve(cwd, 'scripts/model.py'),
        file: resolve(cwd, 'scene.blend'),
        outdir: resolve(cwd, 'artifacts'),
        workdir: cwd,
        out_json: resolve(cwd, 'report.json'),
      })
    }
    const absolute = { script_file: 'C:\\work\\model.py', file: '/mnt/c/work/scene.blend' }
    expect(asRecord((await own.execute('blender_run', absolute)).details).args).toEqual(absolute)
  })

  it('returns actual image content and receipt verdicts without duplicate base64', async () => {
    const own = createFakeContext()
    const image = pngImage(TINY_PNG)
    own.ctx.registerTool(
      vTool(own.ctx, {
        name: 'receipt-boundary',
        description: 'Receipt boundary',
        timeoutMs: 1000,
        parameters: {},
        output: { render: renderStructured },
        execute: () => ({
          text: 'Gate degraded',
          envelope: { verdict: 'degraded', errors: ['missing evidence'] },
          result: { png_b64: image.data },
          image,
        }),
      }),
    )
    const result = await own.execute('receipt-boundary', {})
    expect(result.content).toContainEqual(image)
    expect(result.details).toMatchObject({
      envelope: { verdict: 'degraded', errors: ['missing evidence'] },
    })
    expect(JSON.stringify(result.details)).not.toContain(image.data)
  })

  it('serializes unsafe tools per session without executing cancelled queued work', async () => {
    const own = createFakeContext({ sessionId: 'queue-test' })
    const { promise: entered, resolve: enter } = Promise.withResolvers<void>()
    const { promise: release, resolve } = Promise.withResolvers<unknown>()
    let secondExecutions = 0
    own.ctx.registerTool(
      vTool(own.ctx, {
        name: 'first-unsafe',
        description: 'First unsafe',
        timeoutMs: 1000,
        parameters: {},
        execute: () => {
          enter()
          return release
        },
      }),
    )
    own.ctx.registerTool(
      vTool(own.ctx, {
        name: 'second-unsafe',
        description: 'Second unsafe',
        timeoutMs: 1000,
        parameters: {},
        execute: () => {
          secondExecutions += 1
          return { text: 'second' }
        },
      }),
    )
    const first = own.execute('first-unsafe', {})
    await entered
    const controller = new AbortController()
    const second = own.execute('second-unsafe', {}, controller.signal)
    controller.abort()
    await expect(second).rejects.toThrow(/aborted/i)
    expect(secondExecutions).toBe(0)
    resolve({ text: 'first' })
    await first
    await own.execute('second-unsafe', {})
    expect(secondExecutions).toBe(1)
  })

  it('enforces operation timeouts and reports that backend work may continue', async () => {
    vi.useFakeTimers()
    const { promise, resolve } = Promise.withResolvers<unknown>()
    try {
      const own = createFakeContext()
      own.ctx.registerTool(
        vTool(own.ctx, {
          name: 'timeout-boundary',
          description: 'Timeout boundary',
          timeoutMs: 50,
          parameters: {},
          execute: () => promise,
        }),
      )
      const pending = own.execute('timeout-boundary', {})
      const rejection = expect(pending).rejects.toThrow(/backend operation may still be running/)
      await vi.advanceTimersByTimeAsync(50)
      await rejection
    } finally {
      resolve({ text: 'late backend result' })
      vi.useRealTimers()
    }
  })

  it('does not approve arbitrary Python, plans, jobs or mutations as reads', () => {
    for (const tool of fake.tools) {
      expect(tool.approval, tool.name).toBe(
        ['blender_see', 'blender_inspect'].includes(tool.name) ? 'read' : 'exec',
      )
    }
  })
})
