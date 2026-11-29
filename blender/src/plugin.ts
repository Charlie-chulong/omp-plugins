/** Native OMP extension: Blender tools, session lifecycle and selection context. */
import type { ExtensionAPI } from '@oh-my-pi/pi-coding-agent'
import { fileURLToPath } from 'node:url'
import { resolveHttpPort } from './host/backend/index.js'
import { registerLifecycle } from './plugin-lifecycle.js'
import { registerCommands } from './host/commands.js'
import { registerSelection } from './host/selection.js'
import { registerTools } from './tools/index.js'

export default function blenderPlugin(api: ExtensionAPI): void {
  const port = resolveHttpPort()
  const autoStart = !['0', 'false'].includes(process.env.OMP_BLENDER_AUTO_START || '')
  api.setLabel('Blender')
  api.on('resources_discover', () => ({
    skillPaths: [fileURLToPath(new URL('../skills/blender-modeling/', import.meta.url))],
  }))
  registerLifecycle(api, port, autoStart)
  registerCommands(api, port)
  registerSelection(api, port)
  registerTools(api, port)
}
