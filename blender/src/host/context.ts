import type { ExtensionAPI } from '@oh-my-pi/pi-coding-agent'

/** OMP injects the real extension API; execution contexts are per tool call. */
export type HostContext = ExtensionAPI
