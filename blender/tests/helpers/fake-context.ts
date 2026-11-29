import type {
  ExtensionAPI,
  ExtensionContext,
  RegisteredCommand,
  ToolDefinition,
} from '@oh-my-pi/pi-coding-agent'
import * as typebox from '@oh-my-pi/omptype/typebox'

export type CapturedTool = ToolDefinition
export type CapturedHandler = (
  event: unknown,
  context: ExtensionContext,
) => unknown | Promise<unknown>
export type CapturedCommand = Omit<RegisteredCommand, 'name'>

export function createFakeContext(options: { sessionId?: string; cwd?: string } = {}) {
  const tools: CapturedTool[] = []
  const handlers = new Map<string, CapturedHandler[]>()
  const commands = new Map<string, CapturedCommand>()
  const logs: string[] = []
  const events: string[] = []
  const labels: string[] = []
  function callContext(
    sessionId = options.sessionId ?? 'test-session',
    cwd = options.cwd ?? process.cwd(),
  ): ExtensionContext {
    let editorText = ''
    return {
      cwd,
      agent: { kind: 'main', id: 'Main', name: 'main', depth: 0 },
      hasUI: false,
      ui: {
        notify: (message: string) => logs.push(message),
        setEditorText: (value: string) => {
          editorText = value
        },
        getEditorText: () => editorText,
      },
      sessionManager: { getSessionId: () => sessionId },
    } as unknown as ExtensionContext
  }
  const ctx = {
    typebox,
    setLabel(label: string) {
      labels.push(label)
    },
    registerTool(tool: CapturedTool) {
      tools.push(tool)
      events.push('tool:' + tool.name)
    },
    on(event: string, handler: CapturedHandler) {
      const list = handlers.get(event) ?? []
      list.push(handler)
      handlers.set(event, list)
    },
    registerCommand(name: string, command: CapturedCommand) {
      commands.set(name, command)
    },
    sendMessage(message: unknown) {
      logs.push(JSON.stringify(message))
    },
    logger: {
      info: (message: unknown) => logs.push(String(message)),
      warn: (message: unknown) => logs.push(String(message)),
      error: (message: unknown) => logs.push(String(message)),
      debug: (message: unknown) => logs.push(String(message)),
    },
  } as unknown as ExtensionAPI
  return {
    ctx,
    tools,
    handlers,
    commands,
    logs,
    events,
    labels,
    callContext,
    async emit(event: string, data: unknown, context = callContext()) {
      const results: unknown[] = []
      for (const handler of handlers.get(event) ?? []) results.push(await handler(data, context))
      return results
    },
    install(factory: (api: ExtensionAPI) => unknown, port: number) {
      const previous = process.env.DSH_BLENDER_GATEWAY_PORT
      process.env.DSH_BLENDER_GATEWAY_PORT = String(port)
      try {
        return factory(ctx)
      } finally {
        if (previous === undefined) delete process.env.DSH_BLENDER_GATEWAY_PORT
        else process.env.DSH_BLENDER_GATEWAY_PORT = previous
      }
    },
    async execute(name: string, args: unknown, signal?: AbortSignal, context = callContext()) {
      const tool = tools.find((candidate) => candidate.name === name)
      if (!tool) throw new Error('Missing tool ' + name)
      // The SDK validates before execute; use the injected schema's real parser here.
      const schema = tool.parameters as unknown as typebox.TSchema
      const parsed = schema.safeParse(args)
      if (!parsed.success) throw new Error(parsed.error.message)
      return tool.execute('test-call', parsed.data, signal, undefined, context)
    },
    dispose() {
      handlers.clear()
      commands.clear()
    },
  }
}
