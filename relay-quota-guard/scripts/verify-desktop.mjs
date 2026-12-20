import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyBridge } from './verify-bridge.mjs';

const sibling = fileURLToPath(new URL('../../../omp-desktop/', import.meta.url));
const override = process.env.OMP_DESKTOP_APP_DIR;
const packaged = process.platform === 'win32' && process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'Programs', 'OMP Desktop', 'resources', 'app') : null;
if (override) assert(path.isAbsolute(override), 'OMP_DESKTOP_APP_DIR 必须是宿主绝对路径。');
const candidates = override ? [override] : [sibling, packaged].filter(Boolean);
const installed = candidates.map(dir => createRequire(path.join(dir, 'package.json'))).find(load => {
  try {
    load.resolve('@omp-desktop/plugin/compiler');
    load.resolve('@omp-desktop/plugin/worker');
    return true;
  } catch {
    return false;
  }
});
assert(installed, '未找到已构建的 @omp-desktop/plugin。请在同级 omp-desktop 运行 npm run build:plugin，或设置 OMP_DESKTOP_APP_DIR。');
const sourceRoot = [override, sibling].find(dir => dir && existsSync(path.join(dir, 'packages/app/src/runtime/local-model-bridge.ts')));
const { inspectPluginPackage, compilePackageEntries } = installed('@omp-desktop/plugin/compiler');
const { IsolatedPluginWorker } = installed('@omp-desktop/plugin/worker');
const info = await inspectPluginPackage(fileURLToPath(new URL('../', import.meta.url)));
assert.equal(info.id, 'relay-quota-guard');
assert.equal(info.metadata.owner, 'desktop');
assert.deepEqual(new Set(info.capabilities), new Set(['models.bridge.policy', 'files.scoped', 'agents.events', 'agents.prompt']));
const { clientBundle, serverBundle } = await compilePackageEntries(info);
assert(clientBundle && serverBundle);
console.log(`omp-desktop SDK ${installed('@omp-desktop/plugin/package.json').version} (${installed.resolve('@omp-desktop/plugin/package.json')})：${info.id} 双入口编译通过。`);

const directory = await mkdtemp(path.join(tmpdir(), 'relay-quota-verify-'));
const file = path.join(directory, 'quota-ledger.json');
const options = {
  mode: 'active', format: info.format, serverBundle, serviceEntry: info.serviceEntry,
  installation: {
    id: info.id, packageId: info.id, owner: 'desktop', version: info.version, enabled: true,
    declaredCapabilities: info.capabilities, generation: 1, grantedCapabilities: info.capabilities,
  },
  // Only substitute the Electron files.scoped bridge. No live host or provider calls.
  hostCall(operation, input) {
    if (operation === 'files.list' && input.path === '.') return readdir(directory);
    assert.equal(input.path, 'quota-ledger.json');
    if (operation === 'files.readText') return readFile(file, 'utf8');
    if (operation === 'files.writeText') return writeFile(file, input.text, 'utf8');
    throw new Error(`未预期的宿主操作：${operation}`);
  },
  onLog: (stream, text) => console.error(`[worker ${stream}] ${text}`),
  onFailure: (error) => console.error(error),
};
let worker;
const call = (method, input = {}) => worker.invoke(`relay-quota-guard.${method}`, input, 1);
const serverId = 'verify';
const hostLabel = '本机测试';
const modelId = 'openai-codex/gpt-6.3-astra';
try {
  worker = await IsolatedPluginWorker.start(options);
  await call('mutate', { type: 'upsertHost', serverId, patch: {
    protected: true, maxThinkingEffort: 'low', quotas: { dailyRequests: 1 },
  } });
  const authorize = (requestId) => call('authorize', {
    serverId, hostLabel, requestId, catalogCost: null,
    body: { modelId, context: { messages: [] }, options: { reasoning: 'high', serviceTier: 'priority' } },
  });
  const decisions = await Promise.all([authorize('turn-1'), authorize('turn-2')]);
  const first = decisions.find((decision) => decision.allowed);
  assert.equal(decisions.filter((decision) => decision.status === 429).length, 1);
  assert.equal(first.rewrittenBody.options.reasoning, 'low');
  assert.equal(first.rewrittenBody.options.serviceTier, undefined);
  const settlement = { reservationId: first.reservationId, outcome: 'completed', usage: { input: 100, output: 50 } };
  assert.equal((await call('settle', settlement)).settled, true);
  assert.equal((await call('settle', settlement)).settled, false);
  assert.equal((await call('export-csv', { serverId })).csv.includes('turn-1'), true);
  await worker.stop();
  worker = await IsolatedPluginWorker.start(options);
  const { ledger } = await call('get-state');
  assert.equal(ledger.hosts[serverId].total.totalTokens, 150);
  assert.deepEqual(JSON.parse(await call('read-original')), ledger);
  const soft = { serverId, hostLabel, agentId: 'agent', turnId: 'turn-3', modelId, usage: { input: 10, output: 5 } };
  assert.equal((await call('record-soft', soft)).shouldStop, true);
  assert.equal((await call('record-soft', soft)).recorded, false);
  console.log('隔离 Worker：策略、并发预占限额、结算去重、CSV、原文件、重启持久化及软监控通过。');
  if (sourceRoot) {
    await verifyBridge({ sourceRoot, directory, installed, clientBundle, installation: options.installation, worker });
  } else {
    console.warn('仅完成 SDK / 隔离 Worker 验证。未找到 omp-desktop 源码，未执行跨仓桥接对抗联测。');
  }
} finally {
  await worker?.stop();
  await rm(directory, { recursive: true, force: true });
}
