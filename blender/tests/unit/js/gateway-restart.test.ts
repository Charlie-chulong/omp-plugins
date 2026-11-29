import { describe, expect, it } from 'vitest'
import {
  GatewayRestartBudget,
  GATEWAY_RESTART_LIMIT,
  gatewayRestartBackoffMs,
} from '../../../src/host/backend/restart.js'

describe('Gateway bounded restart policy', () => {
  it('backs off exponentially and caps at 30 s', () => {
    expect(gatewayRestartBackoffMs(1)).toBe(1000)
    expect(gatewayRestartBackoffMs(2)).toBe(2000)
    expect(gatewayRestartBackoffMs(3)).toBe(4000)
    expect(gatewayRestartBackoffMs(4)).toBe(8000)
    expect(gatewayRestartBackoffMs(5)).toBe(16000)
    expect(gatewayRestartBackoffMs(6)).toBe(30000)
    expect(gatewayRestartBackoffMs(60)).toBe(30000)
  })

  it('stops after five consecutive failures until an explicit reset', () => {
    const budget = new GatewayRestartBudget()
    const base = 1_000_000
    for (let i = 1; i <= GATEWAY_RESTART_LIMIT; i++) {
      expect(budget.canRestart(base + 10 * 60_000)).toBe(true)
      budget.failure(base)
    }
    expect(new GatewayRestartBudget().canRestart(base)).toBe(true)
    expect(budget.canRestart(base + 24 * 60 * 60_000)).toBe(false)
    budget.success()
    expect(budget.canRestart(base)).toBe(true)
  })

  it('does not restart inside the backoff window', () => {
    const budget = new GatewayRestartBudget()
    budget.failure(10_000)
    expect(budget.canRestart(10_000)).toBe(false)
    expect(budget.canRestart(10_999)).toBe(false)
    expect(budget.canRestart(11_000)).toBe(true)
    budget.success()
    expect(budget.canRestart(11_000)).toBe(true)
  })
})
