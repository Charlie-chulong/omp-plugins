#!/usr/bin/env node
/** Real OMP loader/adapter plus a disposable Blender session; no model or cloud calls. */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import net from 'node:net'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'

const pkgRoot = process.env.SMOKE_PLUGIN_ROOT
const workRoot = process.env.SMOKE_WORK_ROOT
assert.ok(pkgRoot && workRoot && process.env.SDK_ROOT, 'Run through scripts/install-smoke.mjs')
await fs.mkdir(workRoot, { recursive: true })
async function freePort() {
  const server = net.createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const port = server.address().port
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  )
  return port
}
const port = await freePort()
const base = `http://127.0.0.1:${port}`
Object.assign(process.env, {
  DSH_HOST_ID: `smoke-${randomUUID()}`,
  DSH_BLENDER_GATEWAY_PORT: String(port),
  DSHBB_GATEWAY_PORT: String(port),
  DSH_BLENDER_HTTP_PORT: String(port),
  DSH_BLENDER_WORKDIR: path.join(workRoot, 'blender-runtime'),
  DSH_BLENDER_BACKEND_URL: base,
  OMP_BLENDER_AUTO_START: 'false',
  BLENDER_USER_CONFIG: path.join(workRoot, 'blender-config'),
  BLENDER_USER_SCRIPTS: path.join(workRoot, 'blender-scripts'),
  BLENDER_USER_EXTENSIONS: path.join(workRoot, 'blender-extensions'),
})
delete process.env.DSH_BLENDER_HOLDER
// No fallback spawn: this smoke must reach only the child it started itself.
process.env.DSH_BLENDER_TEST_NO_SPAWN = '1'
await Promise.all(
  ['blender-config', 'blender-scripts', 'blender-extensions'].map((dir) =>
    fs.mkdir(path.join(workRoot, dir), { recursive: true }),
  ),
)
// The SDK and plugin paths come from the target host and temporary installation registry.
const sdk = await import(pathToFileURL(path.join(process.env.SDK_ROOT, 'dist/node/sdk.mjs')).href)
const management = await import(
  pathToFileURL(path.join(process.env.SDK_ROOT, 'dist/node/plugins.mjs')).href
)
await management.runNodePluginCommand(['plugin', 'install', pkgRoot, '--json'])
console.log(
  'SMOKE management',
  JSON.stringify({ nativeDirectoryInstall: true, isolatedProfile: true }),
)
assert.equal(globalThis.Bun, undefined)
const entries = await sdk.discoverExtensionPaths([pkgRoot], workRoot, undefined, { ambient: false })
assert.equal(entries.length, 1)
const loaded = await sdk.loadExtensions(entries, workRoot)
assert.deepEqual(loaded.errors, [])
assert.equal(loaded.extensions.length, 1)
const auth = await sdk.AuthStorage.create(path.join(workRoot, 'agent.db'))
const models = new sdk.ModelRegistry(auth, path.join(workRoot, 'models.yml'), {
  ignoreLocalModelConfig: true,
})

const names = [
  'blender_inspect',
  'blender_op',
  'blender_py',
  'blender_run',
  'blender_see',
  'blender_session',
]
const messageSink = [],
  notifications = [],
  errors = []
function makeRunner(extensions, cwd) {
  const manager = sdk.SessionManager.inMemory(cwd)
  const runner = new sdk.ExtensionRunner(
    extensions.extensions,
    extensions.runtime,
    cwd,
    manager,
    models,
  )
  const tools = new Map(
    sdk
      .wrapRegisteredTools(runner.getAllRegisteredTools(), runner)
      .map((tool) => [tool.name, tool]),
  )
  assert.deepEqual([...tools.keys()].sort(), names)
  let active = [...tools.keys()]
  let sessionName
  runner.initialize(
    {
      sendMessage: (message) => {
        messageSink.push(message)
      },
      sendUserMessage: () => {
        throw new Error('Selection must never submit a user message')
      },
      appendEntry: (type, data) => manager.appendCustomEntry(type, data),
      setLabel: () => {},
      getActiveTools: () => active,
      getAllTools: () => [...tools.values()],
      setActiveTools: (names) => {
        active = names
      },
      setToolEnabled: (name, enabled) => {
        active = enabled ? [...new Set([...active, name])] : active.filter((item) => item !== name)
      },
      getCommands: () => [],
      setModel: () => {
        throw new Error('The smoke run must not change or call a model')
      },
      getThinkingLevel: () => 'off',
      setThinkingLevel: () => {},
      getSessionName: () => sessionName,
      setSessionName: async (name) => {
        sessionName = name
      },
    },
    {
      getModel: () => undefined,
      isIdle: () => true,
      abort: () => {},
      hasPendingMessages: () => false,
      shutdown: () => {},
      getContextUsage: () => undefined,
      compact: async () => {
        throw new Error('No model turn is allowed')
      },
      getSystemPrompt: () => [],
    },
    undefined,
    {
      ...runner.createContext().ui,
      notify: (message, level) => {
        notifications.push({ message, level })
      },
    },
    'rpc',
  )
  runner.onError((error) => errors.push(error))
  return { runner, tools }
}
const text = (result) =>
  result.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
async function call(session, name, args, signal) {
  const result = await session.tools.get(name).execute(randomUUID(), args, signal)
  assert.ok(!result.isError && !result.details?.envelope?.error, `${name}: ${text(result)}`)
  return result
}
async function waitReady(child, route, accept, timeout = 30000) {
  const deadline = Date.now() + timeout
  let last
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null)
      throw new Error(`Smoke child exited: ${child.exitCode ?? child.signalCode}`)
    try {
      const res = await fetch(base + route, { signal: AbortSignal.timeout(4000) })
      last = await res.json()
      if (res.ok && accept(last)) return last
    } catch (error) {
      last = String(error)
    }
    await sleep(200)
  }
  throw new Error(`${route} readiness timed out: ${JSON.stringify(last)}`)
}
async function stop(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return
  const exited = once(child, 'exit')
  child.kill('SIGTERM')
  const timer = setTimeout(() => child.kill('SIGKILL'), 5000)
  try {
    await exited
  } finally {
    clearTimeout(timer)
  }
}
const gateway = spawn(
  process.execPath,
  [path.join(pkgRoot, 'lib/runtime/gateway.js'), '--port', String(port)],
  { cwd: workRoot, stdio: 'inherit' },
)
const first = makeRunner(loaded, workRoot)
const secondCwd = path.join(workRoot, 'second-workspace')
let second,
  gui,
  jobId,
  firstClosed = false
try {
  await waitReady(
    gateway,
    '/health',
    (body) => body.gateway?.pid === gateway.pid && body.gateway.hostId === process.env.DSH_HOST_ID,
  )
  await first.runner.emit({ type: 'session_start' })
  const discovered = await first.runner.emitResourcesDiscover(workRoot, 'startup')
  const skills = await Promise.all(discovered.skillPaths.map((skill) => fs.realpath(skill.path)))
  assert.ok(
    skills.includes(await fs.realpath(path.join(pkgRoot, 'skills/blender-modeling'))),
    JSON.stringify(skills),
  )
  const catalog = await call(first, 'blender_op', { action: 'plan', op: 'catalog' })
  assert.equal(catalog.details.envelope.op, 'catalog')
  assert.match(text(catalog), /"ops_count":\s*228/)
  const familyList = text(catalog).match(/"families":\s*(\[[^\]]*\])/)
  assert.equal(JSON.parse(familyList?.[1] ?? 'null')?.length, 34)
  console.log('SMOKE native', JSON.stringify({ names, families: 34, operations: 228, skills }))
  const command = first.runner.getCommand('blender')
  assert.ok(command)
  await command.handler('status', first.runner.createCommandContext())
  assert.ok(
    notifications.some(
      (notification) =>
        notification.level === 'info' && /SESSION status/.test(notification.message),
    ),
  )
  const selectedName = 'OMP_Smoke_' + randomUUID().slice(0, 8)
  if (process.env.SMOKE_GUI === '1') {
    const exe = process.env.DSH_BLENDER_EXE
    assert.ok(exe, 'GUI smoke requires an explicit DSH_BLENDER_EXE')
    execFileSync(
      exe,
      [
        '--command',
        'extension',
        'install-file',
        '-r',
        'user_default',
        '-e',
        path.join(pkgRoot, 'extension/dsh_blender_bridge.zip'),
      ],
      { cwd: workRoot, stdio: 'inherit' },
    )
    gui = spawn(
      exe,
      [
        '--factory-startup',
        '--python-exit-code',
        '1',
        '--python-expr',
        'import bpy, addon_utils; addon_utils.enable("bl_ext.user_default.dsh_blender_bridge", default_set=True, persistent=True); bpy.ops.dshbb.start_server()',
      ],
      { cwd: workRoot, stdio: 'inherit' },
    )
    const status = await waitReady(
      gui,
      '/status',
      (b) => b.readiness?.ready && b.readiness.addon?.ready_instances === 1,
      60000,
    )
    const instanceId = status.readiness.instanceId
    assert.ok(instanceId)
    const doctor = await call(first, 'blender_session', { action: 'doctor' })
    assert.match(text(doctor), /SESSION doctor · ok=true/)
    await call(first, 'blender_session', { action: 'attach', instance_id: instanceId })
    const inspect = await call(first, 'blender_inspect', { command: 'get_scene_info' })
    assert.match(text(inspect), /INSPECT get_scene_info ok/)
    // Verify the exact child process before issuing any mutating tool call.
    const pid = await call(first, 'blender_py', {
      code: 'import os; print("SMOKE_PID", os.getpid())',
      see: false,
    })
    assert.match(text(pid), new RegExp(`SMOKE_PID ${gui.pid}\\b`))
    await call(first, 'blender_py', {
      see: false,
      code: `bpy.ops.mesh.primitive_cube_add(size=2)\no=bpy.context.object\no.name=${JSON.stringify(selectedName)}\nK.smoke_counter=41`,
    })
    const mutated = await call(first, 'blender_py', {
      see: false,
      code: `K.smoke_counter+=1\no=bpy.data.objects[${JSON.stringify(selectedName)}]\no.scale.x=1.5\nbpy.context.view_layer.update()\nprint('GEOMETRY', K.smoke_counter, len(o.data.vertices), o.dimensions.x)`,
    })
    assert.match(text(mutated), /GEOMETRY 42 8 3\.0/)
    const frame = await call(first, 'blender_see', { viewpoint: 'viewport', force: true })
    const image = frame.content.find((block) => block.type === 'image')
    assert.equal(image?.mimeType, 'image/png')
    const png = Buffer.from(image.data, 'base64')
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
    assert.ok(png.readUInt32BE(16) > 0 && png.readUInt32BE(20) > 0)
    assert.ok(!JSON.stringify(frame.details).includes(image.data))
    if (process.env.SMOKE_GUI_FRAME_PATH) await fs.writeFile(process.env.SMOKE_GUI_FRAME_PATH, png)
    await call(first, 'blender_py', {
      see: false,
      code: 'assert bpy.ops.dshbb.send_selection_to_dsh() == {"FINISHED"}',
    })
    console.log(
      'SMOKE gui',
      JSON.stringify({ pid: gui.pid, instanceId, counter: 42, nativePNG: png.length }),
    )
  } else {
    const pushed = await fetch(base + '/host/selection', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        selection: { names: [selectedName], active: selectedName, count: 1 },
      }),
    })
    assert.equal(pushed.status, 200)
  }
  await command.handler('selection stage', first.runner.createCommandContext())
  await fs.mkdir(secondCwd, { recursive: true })
  const loadedAgain = await sdk.loadExtensions(entries, secondCwd)
  assert.deepEqual(loadedAgain.errors, [])
  second = makeRunner(loadedAgain, secondCwd)
  await second.runner.emit({ type: 'session_start' })
  assert.equal(
    (await second.runner.emitBeforeAgentStart('Inspect', undefined, []))?.messages,
    undefined,
  )
  const next = await first.runner.emitBeforeAgentStart('Use the selected object', undefined, [])
  assert.equal(next.messages.length, 1)
  assert.equal(next.messages[0].customType, 'blender-selection')
  assert.deepEqual(next.messages[0].details.selection.names, [selectedName])
  assert.equal(
    (await first.runner.emitBeforeAgentStart('Inspect again', undefined, []))?.messages,
    undefined,
  )
  assert.equal(messageSink.length, 0)
  await first.runner.emit({ type: 'session_shutdown' })
  firstClosed = true
  first.runner.clearManagedTimers()
  assert.equal((await (await fetch(base + '/health')).json()).gateway.pid, gateway.pid)
  console.log(
    'SMOKE selection',
    JSON.stringify({ deliveredOnce: true, sessionScoped: true, sharedGatewaySurvives: true }),
  )
  const proof = randomUUID(),
    dir = path.join(secondCwd, 'artifacts')
  await fs.mkdir(dir)
  await fs.writeFile(
    path.join(secondCwd, 'job.py'),
    `import bpy, os, json\nfrom pathlib import Path\nvalue=os.environ['OMP_SMOKE_JOB_VALUE']\nbpy.ops.mesh.primitive_cube_add(size=2)\nobj=bpy.context.object\nPath('proof.txt').write_text(value)\nprint('HEADLESS '+json.dumps({'value':value,'vertices':len(obj.data.vertices)}))\n`,
  )
  const args = {
    action: 'submit',
    kind: 'headless',
    script_file: 'job.py',
    workdir: 'artifacts',
    outdir: 'artifacts',
    env: { OMP_SMOKE_JOB_VALUE: proof },
  }
  const preCancelled = AbortSignal.abort(new DOMException('Smoke cancellation', 'AbortError'))
  const canceled = await second.tools
    .get('blender_run')
    .execute(randomUUID(), args, preCancelled)
    .then(text, (error) => String(error))
  assert.match(canceled, /abort|cancel/i)
  const empty = await call(second, 'blender_run', { action: 'list' })
  assert.match(text(empty), /RUN list · 0 /)
  const submit = await call(second, 'blender_run', args)
  jobId = submit.details.job.id
  assert.ok(jobId, text(submit))
  const wait = await call(second, 'blender_run', { action: 'wait', id: jobId, timeout_ms: 60000 })
  assert.equal(wait.details.job.state, 'completed', text(wait))
  const logs = await call(second, 'blender_run', { action: 'collect', id: jobId })
  assert.ok(text(logs).includes(proof), text(logs))
  assert.match(text(logs), /"vertices":\s*8/)
  assert.equal(await fs.readFile(path.join(dir, 'proof.txt'), 'utf8'), proof)
  assert.deepEqual(errors, [])
  console.log(
    'SMOKE job',
    JSON.stringify({ jobId, vertices: 8, cwd: true, environment: true, preCancelled: true }),
  )
  jobId = undefined
} finally {
  try {
    if (jobId) await call(second, 'blender_run', { action: 'cancel', id: jobId })
    if (second) {
      await second.runner.emit({ type: 'session_shutdown' })
      second.runner.clearManagedTimers()
    }
    if (!firstClosed) {
      await first.runner.emit({ type: 'session_shutdown' })
      first.runner.clearManagedTimers()
    }
  } finally {
    try {
      await stop(gui)
    } finally {
      await stop(gateway)
      auth.close()
    }
  }
}
