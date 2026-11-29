import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import plugin from '../../../../src/index'
import { createFakeContext } from '../../../helpers/fake-context'
import { closedPort } from '../../../helpers/fake-backend.mjs'
import { validateFileOpt } from '../../../../runtime/file_guard.js'
import { validateAvailabilityEnvelope } from '../../../../src/contracts/availability'
import { asRecord } from '../../../../src/contracts/dynamic'
import { formatActText } from '../../../../src/tools/py/envelope.js'

import { losslessSanitize } from '../../../../src/contracts/lossless'
import { errorLine, redactSecrets, toolError } from '../../../../src/tools/errors'

const CASES: Array<[string, Record<string, unknown>]> = [
  ['blender_session', { action: 'list' }],
  ['blender_op', { action: 'plan', op: 'catalog' }],
  ['blender_py', { code: 'x = 1', see: false }],
  ['blender_see', {}],
  ['blender_run', { action: 'list' }],
  ['blender_inspect', {}],
]

let fake: ReturnType<typeof createFakeContext>

beforeAll(async () => {
  const port = await closedPort()
  fake = createFakeContext()
  fake.install(plugin, port)
})

afterAll(() => {
  fake.dispose()
})

describe('error, lossless and security contract', () => {
  it('strips stack frames and secrets from diagnostics', () => {
    const raw =
      'Traceback (most recent call last):\n  File "x.py", line 1\nsk-abcdefghijklmnop\nBearer abcdefghijkl\napi_key=supersecret\nPOST failed'
    const clean = redactSecrets(raw)
    expect(clean).not.toContain('Traceback')
    expect(clean).not.toContain('File "')
    expect(clean).not.toContain('sk-abcdefghijklmnop')
    expect(clean).not.toContain('supersecret')
    expect(clean).toContain('POST failed')
    expect(errorLine(new Error('boom\n    at x (y:1:2)'))).toBe('boom')
  })

  it('builds a lossless error envelope with code/message/next_action', () => {
    const failure = toolError('invalid_params', 'missing name', 'pass name=ping')
    expect(failure.text).toContain('code: invalid_params')
    expect(failure.text).toContain('next_action: pass name=ping')
    expect(failure.envelope.error).toEqual({
      code: 'invalid_params',
      message: 'missing name',
      next_action: 'pass name=ping',
    })
    expect(failure.envelope.stage).toBe('config')
    expect(failure.envelope.root_cause).toBe('missing name')
    expect(failure.envelope.fix).toBe('pass name=ping')
    expect(failure.envelope.fallback.kind).toBe('unavailable')
    expect(failure.envelope.evidence).toEqual({ code: 'invalid_params' })
    expect(validateAvailabilityEnvelope(failure.envelope)).toEqual([])
    expect(() => losslessSanitize(failure)).not.toThrow()
    expect(losslessSanitize(failure).fixes).toEqual([])
  })

  it('gives every model tool a machine-readable failure when the backend is closed', async () => {
    for (const [name, args] of CASES) {
      const details = asRecord((await fake.execute(name, args)).details)
      const failure = asRecord(asRecord(details.envelope).error)
      expect(failure, name).toMatchObject({
        code: expect.any(String),
        message: expect.any(String),
        next_action: expect.any(String),
      })
      expect(details.text, name).toEqual(expect.stringContaining(String(failure.next_action)))
    }
  })

  it('redacts tracebacks and secrets in Python receipts', () => {
    const RAW =
      'Traceback (most recent call last):\n  File "C:/secret.py", line 1\nsk-abcdefghijklmnop\nBearer abcdefghijkl'
    const act = formatActText({ ok: true, ms: 3, stdout: RAW, stderr: RAW }).join(
      String.fromCharCode(10),
    )
    expect(act).toContain('PY ok')
    expect(act).not.toContain('Traceback')
    expect(act).not.toContain('sk-abcdefghijklmnop')
    expect(act).not.toContain('Bearer abcdefghijkl')
  })

  it('rejects symlinked file= paths', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-symlink-'))
    const target = path.join(dir, 'target.blend')
    const link = path.join(dir, 'link.blend')
    fs.writeFileSync(target, 'x')
    try {
      try {
        fs.symlinkSync(target, link, 'file')
      } catch (e: any) {
        // Windows without Developer Mode cannot create symlinks; the code path is still
        // covered by the explicit code check below when a link can be created.
        expect(['EPERM', 'EACCES', 'UNKNOWN'].includes(String(e.code))).toBe(true)
        return
      }
      expect(() => validateFileOpt(link)).toThrow()
      try {
        validateFileOpt(link)
      } catch (e: any) {
        expect(e.code).toBe('file-symlink')
      }
    } finally {
      try {
        fs.rmSync(dir, { recursive: true, force: true })
      } catch {}
    }
  })
})
