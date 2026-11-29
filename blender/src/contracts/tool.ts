import type { ExtensionAPI, ToolDefinition } from '@oh-my-pi/pi-coding-agent'
import type { AnySchema } from '@oh-my-pi/omptype/typebox'
import { PLUGIN_VERSION } from '../constants.js'
import { captureExecContext, EXEC_CTX, execHolder } from '../host/exec-context.js'
import { isRecord } from './dynamic.js'
import { losslessSanitize } from './lossless.js'
import { CARD_SPECS, renderOne, type ContentBlock } from '../ui/cards.js'
import { toolRequestPaths } from '../host/request-paths.js'

interface ParameterSpec {
  type: 'string' | 'integer' | 'number' | 'boolean' | 'json'
  required?: boolean
  description?: string
}
interface ToolSpec {
  name: string
  description: string
  parameters: Record<string, ParameterSpec>
  output?: { render: (args: unknown, value: unknown) => ContentBlock[] }
  isConcurrencySafe?: () => boolean
  timeoutMs: number
  execute: (args: Record<string, unknown>) => unknown | Promise<unknown>
}

const SESSION_EXECUTIONS = new Map<string, Promise<void>>()

/** Mutating multi-step tools may not interleave within the same OMP session. */
function serializedExecution(execute: () => unknown | Promise<unknown>): Promise<unknown> {
  const holder = execHolder()
  const previous = SESSION_EXECUTIONS.get(holder) ?? Promise.resolve()
  const { promise: tail, resolve } = Promise.withResolvers<void>()
  SESSION_EXECUTIONS.set(holder, tail)
  return previous.then(execute).finally(() => {
    resolve()
    if (SESSION_EXECUTIONS.get(holder) === tail) SESSION_EXECUTIONS.delete(holder)
  })
}

/** Keep the receipt, verdict and errors, without another copy of image payloads. */
function receiptDetails(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(receiptDetails)
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value)) {
    if (key === 'png_b64' || (value.type === 'image' && key === 'data')) continue
    out[key] = receiptDetails(item)
  }
  return out
}

/** Native OMP boundary; all Blender execution stays in the existing tool paths. */
export function vTool(ctx: ExtensionAPI, spec: ToolSpec): ToolDefinition {
  const Type = ctx.typebox.Type
  const properties: Record<string, AnySchema> = {}
  for (const [name, field] of Object.entries(spec.parameters)) {
    const options = field.description ? { description: field.description } : {}
    let schema: AnySchema
    switch (field.type) {
      case 'string':
        schema = Type.String(options)
        break
      case 'integer':
        schema = Type.Integer(options)
        break
      case 'number':
        schema = Type.Number(options)
        break
      case 'boolean':
        schema = Type.Boolean(options)
        break
      // Existing json fields accept objects, arrays, scalar values and encoded JSON strings.
      case 'json':
        schema = Type.Unknown(options)
        break
    }
    properties[name] = field.required ? schema : Type.Optional(schema)
  }
  return {
    name: spec.name,
    label: spec.name,
    description: '[v' + PLUGIN_VERSION + '] ' + spec.description,
    parameters: Type.Object(properties),
    strict: false,
    // Mixed operation tools can execute Python or write files/scene state.
    approval: spec.name === 'blender_inspect' || spec.name === 'blender_see' ? 'read' : 'exec',
    describeCall(args) {
      const title = CARD_SPECS[spec.name]?.(args as Record<string, unknown>)
      return title ? { tool: { title } } : undefined
    },
    async execute(toolCallId, params, signal, _onUpdate, context) {
      const controller = new AbortController()
      const executionSignal = signal
        ? AbortSignal.any([signal, controller.signal])
        : controller.signal
      executionSignal.throwIfAborted()
      let timer: NodeJS.Timeout | undefined
      let abort: (() => void) | undefined
      try {
        const { promise: aborted, reject } = Promise.withResolvers<never>()
        abort = () => reject(executionSignal.reason)
        executionSignal.addEventListener('abort', abort, { once: true })
        timer = setTimeout(
          () =>
            controller.abort(
              new DOMException(
                spec.name +
                  ' exceeded ' +
                  spec.timeoutMs +
                  ' ms; the backend operation may still be running. Use job status/collect for background work.',
                'TimeoutError',
              ),
            ),
          spec.timeoutMs,
        )
        const raw = await Promise.race([
          EXEC_CTX.run(
            { ...captureExecContext(context, toolCallId), signal: executionSignal },
            () => {
              const execute = () => {
                executionSignal.throwIfAborted()
                return spec.execute(toolRequestPaths(spec.name, params as Record<string, unknown>))
              }
              return spec.isConcurrencySafe?.() === true ? execute() : serializedExecution(execute)
            },
          ),
          aborted,
        ])
        executionSignal.throwIfAborted()
        const { value, fixes } = losslessSanitize(raw)
        const details = receiptDetails(value)
        const renderValue =
          isRecord(value) && isRecord(details)
            ? {
                ...details,
                ...(value.image ? { image: value.image } : {}),
                ...(value.images ? { images: value.images } : {}),
              }
            : value
        const content = (spec.output?.render ?? renderOne)(params, renderValue)
        if (fixes.length)
          content.push({
            type: 'text',
            text: 'Receipt sanitized: ' + fixes.slice(0, 6).join(' · '),
          })
        if (!content.length)
          content.push({ type: 'text', text: JSON.stringify(details) ?? String(value) })
        return { content, details }
      } finally {
        clearTimeout(timer)
        if (abort) executionSignal.removeEventListener('abort', abort)
      }
    },
  }
}
