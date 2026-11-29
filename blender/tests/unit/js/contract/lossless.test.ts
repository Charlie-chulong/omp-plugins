import { describe, expect, it } from 'vitest'
import { asRecord } from '../../../../src/contracts/dynamic'
import { losslessSanitize } from '../../../../src/contracts/lossless'
import { planEnvelope } from '../../../../src/tools/op/plan-response'
import { renderStructured } from '../../../../src/ui/cards'

function hasUndefined(value: unknown, seen = new Set<unknown>()): boolean {
  if (value === undefined) return true
  if (value === null || typeof value !== 'object') return false
  if (seen.has(value)) return false
  seen.add(value)
  if (Array.isArray(value)) return value.some((v) => hasUndefined(v, seen))
  return Object.values(value as Record<string, unknown>).some((v) => hasUndefined(v, seen))
}

describe('lossless return channel', () => {
  it('removes or normalizes every non-lossless JSON value', () => {
    const circular: Record<string, unknown> = { a: 1 }
    circular.self = circular
    const { value } = losslessSanitize({
      undef: undefined,
      nan: NaN,
      inf: Infinity,
      list: [1, undefined, 2],
      big: 1n,
      fn: () => 1,
      circular,
    })
    expect(hasUndefined(value)).toBe(false)
    expect(JSON.parse(JSON.stringify(value))).toEqual({
      nan: null,
      inf: null,
      list: [1, null, 2],
      big: 1,
      circular: { a: 1, self: '[Circular]' },
    })
  })

  it('preserves the model-facing plan receipt as native text and JSON-safe details', () => {
    const raw = planEnvelope('audit_mesh', {
      ok: true,
      verdict: 'degraded',
      top_defects: [{ code: 'bad_area', object: 'Cube' }],
      ms: 3,
    })
    const details = asRecord(losslessSanitize(raw).value)
    expect(details).toMatchObject({
      contract: 'receipt.v2',
      op: 'audit_mesh',
      verdict: 'degraded',
      top_defects: [{ code: 'bad_area', object: 'Cube' }],
    })
    expect(JSON.parse(JSON.stringify(details))).toEqual(details)
    expect(renderStructured({}, { text: 'audit output', envelope: details })).toEqual([
      { type: 'text', text: JSON.stringify(details) },
      { type: 'text', text: 'audit output' },
    ])
  })
})
