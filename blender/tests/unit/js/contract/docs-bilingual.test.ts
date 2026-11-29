import { describe, expect, it } from 'vitest'
import { brokenRelativeLinks, hasCjk, readText, sectionHeadings } from '../../../helpers/docs'

describe('paired public documentation', () => {
  it.each(['README.md', 'CONTRIBUTING.md', 'SECURITY.md'])(
    '%s links both languages and covers matching sections',
    (file) => {
      const zhFile = `docs/zh/${file}`
      const en = readText(file),
        zh = readText(zhFile)
      expect(en.split('\n').slice(0, 10).join('\n')).toContain(zhFile)
      expect(zh.split('\n').slice(0, 10).join('\n')).toContain(`../../${file}`)
      expect(hasCjk(zh)).toBe(true)
      expect(sectionHeadings(zh)).toHaveLength(sectionHeadings(en).length)
      for (const origin of [file, zhFile]) expect(brokenRelativeLinks(origin), origin).toEqual([])
    },
  )
})
