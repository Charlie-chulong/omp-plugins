// Gateway transport seam. The add-on dials the Gateway over WebSocket;
// the legacy flat TCP client exists only in tests/helpers/legacy-flat-addon-client.ts.
import { errorMessage, isRecord } from '../core/json.js'

/** Transport/routing failures cannot be repaired by sending a second command. */
export function isAddonTransportError(error: unknown): boolean {
  if (isRecord(error) && typeof error.stage === 'string') {
    return error.stage === 'transport' || error.code === 'addon_timeout'
  }
  // Unstructured errors can still originate in the underlying socket.
  return /timeout|closed|ECONN|socket/i.test(errorMessage(error))
}

export interface AddonClient {
  ensure(): Promise<void>
  send(
    type: string,
    params?: Record<string, unknown>,
    timeoutMs?: number,
    opts?: { instanceId?: string; noMark?: boolean },
  ): Promise<unknown>
  close(): void
}
