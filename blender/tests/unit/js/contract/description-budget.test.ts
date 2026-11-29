import { describe, expect, it } from 'vitest'
import {
  catalogPayload,
  planOpCrossChannelHint,
  planOpNames,
  planOpSuggestion,
} from '../../../../runtime/engine.js'

interface CatalogProvenance {
  catalogHash: string
  note?: string
  verdict?: string
  diskVerdict: { ok?: boolean; catalogHash?: string }
}
interface CatalogDetailRow {
  family: string
  not?: string
}
interface CatalogView {
  families: string[]
  ops_count: number
  text: string
  detail?: CatalogDetailRow[]
  tools?: unknown
  ok?: boolean
  provenance: CatalogProvenance
  [key: string]: unknown
}
const payload = (opts?: unknown): CatalogView => catalogPayload(opts) as unknown as CatalogView

describe('catalog discoverability', () => {
  const catalog = payload({})

  it('keeps the catalog text scale per family', () => {
    const text = payload({})
    expect(text.families.length).toBeGreaterThanOrEqual(26)
    expect(text.ops_count).toBeGreaterThanOrEqual(100)
    expect(text.text.length).toBeGreaterThanOrEqual(3000)
    expect(text.text.length / text.families.length).toBeLessThanOrEqual(360)
    expect(text.detail).toBeUndefined()
    expect(text.tools).toBeUndefined()
    expect(payload({ family: 'sculpt' }).text.length).toBeLessThan(1500)
    expect(payload({ full: true }).detail).toHaveLength(text.families.length)
    expect(payload({ family: '__nope__' }).ok).toBe(false)
    expect(payload({ tool: 'run' }).text).toContain('jobId')
  })

  it('suggests the nearest plan op and corrects cross-channel calls', () => {
    expect(planOpSuggestion('audti_mesh')?.op).toBe('audit_mesh')
    expect(planOpSuggestion('sculpt_appli')?.op).toBe('sculpt_apply')
    expect(planOpSuggestion('zzzzzzzzzz')).toBeNull()
    expect(planOpCrossChannelHint('audit_mesh')).toContain('blender_op(op="audit_mesh"')
    expect(planOpCrossChannelHint('get_scene_info')).toBeNull()
    expect(planOpSuggestion('sweep_analyz')?.op).toBe('sweep_analyze')
    expect(planOpNames()).toHaveLength(catalog.ops_count)
  })

  it('keeps the catalog self-verifying provenance', () => {
    const cat = payload({})
    expect(cat.provenance.catalogHash).toMatch(/^[0-9a-f]{12}$/)
    expect(cat.provenance.note).toContain('mtime')
    expect(cat.provenance.verdict).toBe('current')
    const verified = payload({ verify: true })
    expect(verified.provenance.diskVerdict.ok).toBe(true)
    expect(verified.provenance.diskVerdict.catalogHash).toBe(cat.provenance.catalogHash)
  })
})
