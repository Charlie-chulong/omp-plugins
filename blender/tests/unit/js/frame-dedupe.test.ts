import { beforeEach, describe, expect, it } from 'vitest'
import {
  frameDedupe as scopedFrameDedupe,
  resetFrameCache,
} from '../../../src/utils/frame-cache.js'
import { EXEC_CTX, captureExecContext } from '../../../src/host/exec-context.js'
import { createFakeContext } from '../../helpers/fake-context.js'

// frame dedupe: only same key + same hash counts as a duplicate; force
// always releases; channels never suppress each other; empty hash never dedupes
// (better one extra frame than a silently dropped image).

const fake = createFakeContext()

function inSession<T>(sessionId: string, operation: () => T): T {
  return EXEC_CTX.run(captureExecContext(fake.callContext(sessionId)), operation)
}

const frameDedupe: typeof scopedFrameDedupe = (...args) =>
  EXEC_CTX.getStore()
    ? scopedFrameDedupe(...args)
    : inSession('default', () => scopedFrameDedupe(...args))

describe('frame dedupe', () => {
  beforeEach(() => resetFrameCache())

  it('dedupes only identical key + hash and counts repeats', () => {
    expect(frameDedupe('viewport:560', 'h1')).toMatchObject({ dup: false, repeats: 0 })
    expect(frameDedupe('viewport:560', 'h1')).toMatchObject({ dup: true, repeats: 1 })
    expect(frameDedupe('viewport:560', 'h1').repeats).toBe(2)
  })

  it('lets force through and resets the counter', () => {
    frameDedupe('viewport:560', 'h1')
    expect(frameDedupe('viewport:560', 'h1', true)).toMatchObject({ dup: false, repeats: 0 })
    expect(frameDedupe('viewport:560', 'h1').repeats).toBe(1)
  })

  it('keeps channels independent', () => {
    frameDedupe('viewport:560', 'h1')
    expect(frameDedupe('do-see:560', 'h1').dup).toBe(false)
    expect(frameDedupe('view:[996,560,[7,-7,5],[0,0,1]]', 'h1').dup).toBe(false)
    expect(frameDedupe('area:0', 'h1').dup).toBe(false)
    expect(frameDedupe('viewport:560', 'h2').dup).toBe(false)
  })

  it('never dedupes an empty hash', () => {
    expect(frameDedupe('viewport:420', '').dup).toBe(false)
    expect(frameDedupe('viewport:420', '').dup).toBe(false)
  })

  it('keeps working with many keys', () => {
    for (let i = 0; i < 60; i += 1) frameDedupe('k' + i, 'same')
    expect(frameDedupe('k59', 'same').dup).toBe(true)
  })

  it('does not suppress a frame that another OMP session has seen', () => {
    expect(inSession('one', () => frameDedupe('viewport:560', 'h1')).dup).toBe(false)
    expect(inSession('two', () => frameDedupe('viewport:560', 'h1')).dup).toBe(false)
    expect(inSession('one', () => frameDedupe('viewport:560', 'h1'))).toMatchObject({
      dup: true,
      repeats: 1,
    })
    expect(inSession('two', () => frameDedupe('viewport:560', 'h1'))).toMatchObject({
      dup: true,
      repeats: 1,
    })
  })

  it('forces a resend without resetting another session’s repeat count', () => {
    inSession('one', () => frameDedupe('viewport:560', 'h1'))
    inSession('two', () => frameDedupe('viewport:560', 'h1'))
    inSession('two', () => frameDedupe('viewport:560', 'h1'))
    expect(inSession('one', () => frameDedupe('viewport:560', 'h1', true))).toMatchObject({
      dup: false,
      repeats: 0,
    })
    expect(inSession('one', () => frameDedupe('viewport:560', 'h1')).repeats).toBe(1)
    expect(inSession('two', () => frameDedupe('viewport:560', 'h1')).repeats).toBe(2)
  })
})
