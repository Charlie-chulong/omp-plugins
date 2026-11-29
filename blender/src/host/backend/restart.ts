/** Retry budget shared by this port's OMP sessions. User-issued connect resets it. */
export const GATEWAY_RESTART_LIMIT = 5
export const GATEWAY_RESTART_BASE_MS = 1000
export const GATEWAY_RESTART_MAX_MS = 30000

export function gatewayRestartBackoffMs(attempt: number): number {
  return Math.min(
    GATEWAY_RESTART_MAX_MS,
    GATEWAY_RESTART_BASE_MS * 2 ** (Math.max(1, Math.floor(attempt)) - 1),
  )
}

export class GatewayRestartBudget {
  private failures = 0
  private nextAt = 0

  canRestart(now = Date.now()): boolean {
    return this.failures < GATEWAY_RESTART_LIMIT && now >= this.nextAt
  }

  failure(now = Date.now()): void {
    this.nextAt = now + gatewayRestartBackoffMs(++this.failures)
  }

  success(): void {
    this.failures = 0
    this.nextAt = 0
  }
}
