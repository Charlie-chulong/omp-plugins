/**
 * 3.1 tool-surface contract: exactly six model tools, legacy names rejected with
 * a migration hint, and no internal concept (worker/viewport/job) exposed as a tool.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import plugin from '../../../src/index'
import { CARD_SPECS } from '../../../src/ui/cards'
import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { LEGACY_TOOL_MAP, legacyToolHint } from '../../../src/tools/migration'
import { createFakeContext, type CapturedTool } from '../../helpers/fake-context'

const SIX = [
  'blender_inspect',
  'blender_op',
  'blender_py',
  'blender_run',
  'blender_see',
  'blender_session',
]
const OLD = [
  'blender_rt_see',
  'blender_rt_do',
  'blender_rt_watch',
  'blender_rt_plan',
  'blender_rt_loop',
  'blender_rt_opt',
  'blender_rt_preset',
  'blender_rt_headless',
  'blender_rt_job',
  'blender_rt_perf',
  'blender_rt_cmd',
  'blender_rt_commands',
  'blender_rt_txn',
  'blender_rt_worker',
  'blender_viewport',
]

let tools: CapturedTool[] = []
let fake: ReturnType<typeof createFakeContext>

beforeAll(() => {
  fake = createFakeContext()
  fake.install(plugin, 9897)
  tools = fake.tools
})

afterAll(() => fake.dispose())

describe('3.1 six-tool surface', () => {
  it('registers exactly the six public names', () => {
    expect(tools.map((t) => t.name).sort()).toEqual(SIX)
  })

  it('does not expose any legacy or internal concept as a tool', () => {
    const names = new Set(tools.map((t) => t.name))
    for (const name of OLD) expect(names.has(name), name).toBe(false)
    for (const name of [
      'worker',
      'viewport',
      'job',
      'headless',
      'plan',
      'do',
      'watch',
      'perf',
      'cmd',
    ])
      expect(names.has(name), name).toBe(false)
  })

  it('publishes distinct, described native definitions within the prompt budget', () => {
    for (const tool of tools) {
      expect(tool.label).toBe(tool.name)
      expect(tool.description.length).toBeGreaterThan(20)
      expect(tool.description.length).toBeLessThan(1600)
    }
  })

  it('announces the bundled modeling skill through native resource discovery', async () => {
    const discoveries = await fake.emit('resources_discover', { reason: 'startup' })
    expect(discoveries).toHaveLength(1)
    const { skillPaths } = discoveries[0] as { skillPaths: string[] }
    expect(realpathSync(skillPaths[0]!)).toBe(realpathSync(resolve('skills', 'blender-modeling')))
  })

  it('gives each native tool a descriptive call card', () => {
    expect(Object.keys(CARD_SPECS).sort()).toEqual(SIX)
    expect(CARD_SPECS.blender_session!({ action: 'doctor' })).toContain('doctor')
    expect(CARD_SPECS.blender_see!({ viewpoint: 'camera' })).toContain('camera')
    for (const tool of tools) expect(tool.describeCall, tool.name).toBeTypeOf('function')
  })

  it('maps every legacy tool name to one of the six tools', () => {
    for (const name of OLD) {
      const target = LEGACY_TOOL_MAP[name]
      expect(target, name).toBeDefined()
      expect(SIX.includes(target), name + ' -> ' + String(target)).toBe(true)
    }
    for (const name of OLD) {
      expect(legacyToolHint(name), name).toContain('six tools')
    }
    expect(legacyToolHint('blender_see')).toBeUndefined()
    expect(legacyToolHint('run_code')).toBeUndefined()
  })

  it('blocks legacy blender calls but leaves other extensions alone', async () => {
    for (const name of OLD) {
      const results = await fake.emit('tool_call', { toolName: name, input: {} })
      expect(results).toContainEqual(
        expect.objectContaining({
          block: true,
          reason: expect.stringContaining(LEGACY_TOOL_MAP[name]!),
        }),
      )
    }
    for (const name of ['blender_see', 'session', 'inspect']) {
      expect((await fake.emit('tool_call', { toolName: name, input: {} })).filter(Boolean)).toEqual(
        [],
      )
    }
  })
})
