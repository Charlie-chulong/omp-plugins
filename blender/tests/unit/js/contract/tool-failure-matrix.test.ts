import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import plugin from '../../../../src/index'
import { createFakeContext, type CapturedTool } from '../../../helpers/fake-context'
import { closedPort } from '../../../helpers/fake-backend.mjs'

// Requires every one of the 6 model-facing tools to fail cleanly when the
// Gateway is unreachable. Success/parameter/presenter/lossless cases live in
// tool-execution, tool-schema and lossless; this file owns the transport
// failure matrix so a single tool cannot silently hang forever.
const CASES: Array<[string, Record<string, unknown>]> = [
  ['blender_session', { action: 'list' }],
  ['blender_op', { action: 'plan', op: 'catalog' }],
  ['blender_py', { code: 'x = 1', see: false }],
  ['blender_see', {}],
  ['blender_run', { action: 'list' }],
  ['blender_inspect', {}],
]

let fake: ReturnType<typeof createFakeContext>
let tools: CapturedTool[]

beforeAll(async () => {
  const port = await closedPort()
  fake = createFakeContext()
  fake.install(plugin, port)
  tools = fake.tools
})

afterAll(() => {
  fake.dispose()
})

describe('model tool unreachable-backend matrix', () => {
  it('covers all 6 model-facing tools', () => {
    expect(CASES.map(([name]) => name).sort()).toEqual(tools.map((t) => t.name).sort())
  })

  it.each(CASES)('%s settles with a readable error', async (name, args) => {
    const started = Date.now()
    const result = await fake.execute(name, args)
    const out = result.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
    expect(out, name).toContain('code:')
    expect(out, name).toContain('next_action:')
    expect(out, name).toMatch(/Gateway|网关|连接|不可用|未附着/i)
    expect(Date.now() - started).toBeLessThan(5000)
  })
})
