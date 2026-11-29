import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import plugin from '../../../../src/index'
import { asRecord } from '../../../../src/contracts/dynamic'
import { createFakeContext } from '../../../helpers/fake-context'
import { startFakeBackend } from '../../../helpers/fake-backend.mjs'

const CASES: Array<[string, Record<string, unknown>, string, string]> = [
  ['blender_session', { action: 'list' }, 'SESSION list', 'POST /lease'],
  ['blender_op', { op: 'catalog' }, 'OP catalog ok', 'POST /plan'],
  ['blender_py', { code: 'print(1)', see: false }, 'PY ok', 'POST /act'],
  ['blender_see', { force: true }, 'SEE viewport', 'POST /view'],
  ['blender_run', { action: 'list' }, 'RUN list', 'POST /job'],
  ['blender_inspect', {}, 'INSPECT help', 'GET /commands'],
]

let backend: Awaited<ReturnType<typeof startFakeBackend>>
const fake = createFakeContext()
beforeAll(async () => {
  backend = await startFakeBackend()
  fake.install(plugin, backend.port)
})
afterAll(async () => {
  fake.dispose()
  await backend.close()
})

function resultText(content: Array<{ type: string; text?: string }>) {
  return content
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('\n')
}

describe('native Blender execution matrix', () => {
  it.each(CASES)(
    '%s executes and preserves lossless native results',
    async (name, args, summary, route) => {
      const before = backend.requests.length
      const result = await fake.execute(name, args)
      expect(resultText(result.content)).toContain(summary)
      const [method, path] = route.split(' ')
      expect(
        backend.requests
          .slice(before)
          .some(
            (request: { method: string; path: string }) =>
              request.method === method && request.path === path,
          ),
      ).toBe(true)
      expect(JSON.parse(JSON.stringify(result))).toEqual(result)
      if (name === 'blender_op')
        expect(asRecord(asRecord(result.details).envelope).verdict).toBe('pass')
      if (name === 'blender_see') {
        const image = result.content.find((block) => block.type === 'image')
        expect(image?.type).toBe('image')
        if (image?.type !== 'image') throw new Error('Missing native PNG')
        expect(image.mimeType).toBe('image/png')
        expect(Buffer.from(image.data, 'base64').subarray(0, 8)).toEqual(
          Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        )
        expect(JSON.stringify(result.details)).not.toContain(image.data)
      }
    },
  )

  it.each(CASES)(
    '%s stops waiting on actual SDK cancellation',
    async (name, args, _summary, route) => {
      const { promise: requested, resolve } = Promise.withResolvers<void>()
      backend.setHandler(route, () => {
        resolve()
        return { hang: true }
      })
      const controller = new AbortController()
      const reason = new DOMException(
        'Caller stopped waiting; backend work may continue',
        'AbortError',
      )
      const pending = fake.execute(name, args, controller.signal)
      try {
        await requested
        controller.abort(reason)
        await expect(pending).rejects.toBe(reason)
      } finally {
        backend.setHandler(route)
      }
    },
  )
})
