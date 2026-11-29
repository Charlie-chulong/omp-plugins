import { spawn, type ChildProcess } from 'node:child_process'
import { closeSync, mkdirSync, openSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { GATEWAY_PATH } from '../../constants.js'
import { execCwd, hostId } from '../exec-context.js'

const children = new Map<number, ChildProcess>()

export function gatewayLogPath(): string {
  const dir = process.env.DSH_BLENDER_WORKDIR
    ? path.join(process.env.DSH_BLENDER_WORKDIR, 'logs')
    : path.join(os.tmpdir(), 'omp-blender-gateway')
  mkdirSync(dir, { recursive: true })
  return path.join(dir, 'gateway-host.log')
}

export function getChild(port: number): ChildProcess | null {
  return children.get(port) ?? null
}

export function childAlive(port: number): boolean {
  const child = getChild(port)
  return !!(child?.pid && child.exitCode === null && child.signalCode === null)
}

export function spawnChild(port: number): void {
  if (childAlive(port)) return
  const logFd = openSync(gatewayLogPath(), 'a')
  let child: ChildProcess
  try {
    child = spawn(process.execPath, [GATEWAY_PATH, '--port', String(port)], {
      cwd: execCwd(),
      env: {
        ...process.env,
        DSH_HOST_ID: hostId(),
        DSH_BLENDER_GATEWAY_PORT: String(port),
        ELECTRON_RUN_AS_NODE: '1',
      },
      stdio: ['ignore', logFd, logFd],
      detached: false,
      windowsHide: true,
    })
  } finally {
    closeSync(logFd)
  }
  children.set(port, child)
  const forget = () => {
    if (children.get(port) === child) children.delete(port)
  }
  child.on('error', (error: Error) => {
    forget()
    console.error('[omp-blender] Gateway spawn failed: ' + error.message)
  })
  child.on('exit', forget)
  child.unref()
}
