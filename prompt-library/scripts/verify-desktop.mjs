import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = process.env.OMP_DESKTOP_APP_DIR || (process.platform === 'win32' && process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'Programs', 'OMP Desktop', 'resources', 'app') : null);
assert(app && path.isAbsolute(app), '请把 OMP_DESKTOP_APP_DIR 指向已安装的 OMP Desktop 的 resources/app 目录。');
const pluginDirectory = fileURLToPath(new URL('../', import.meta.url));
const installed = createRequire(path.join(app, 'package.json'));
const local = createRequire(import.meta.url);
const desktopVersion = local('../package.json').peerDependencies['@omp-desktop/plugin'];
assert.equal(installed('./package.json').version, desktopVersion);
assert.equal(installed('@omp-desktop/plugin/package.json').version, desktopVersion);
const { inspectPluginPackage, compilePackageEntries } = installed('@omp-desktop/plugin/compiler');
const { PluginAttachmentSearchPayloadSchema } = installed('@omp-desktop/plugin/server');
const { IsolatedPluginWorker } = installed('@omp-desktop/plugin/worker');
const { parse } = installed('@babel/parser');

const info = await inspectPluginPackage(pluginDirectory);
assert.equal(info.id, 'prompt-library');
assert.equal(info.metadata.owner, 'desktop');
assert.equal(info.metadata.apiVersion, 1);
assert.equal(info.format, 'package');
assert.deepEqual(info.capabilities, ['files.scoped']);
const { clientBundle, serverBundle } = await compilePackageEntries(info);

// The client's public require list is defined by packages/app/src/plugins/load.ts.
const clientShared = new Set(['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-native', 'react-native-unistyles',
  '@tanstack/react-query', 'react-i18next', 'lucide-react-native', 'zod', '@omp-desktop/plugin', '@omp-desktop/plugin/server', '@omp-desktop/client']);
const serverShared = new Set(['zod', '@omp-desktop/plugin/server']);

function checkBundle(bundle, allowed, label) {
  const required = new Set();
  assert(bundle, `${label} 未编译出内容`);
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'require') {
      const dependency = node.arguments[0];
      assert(dependency?.type === 'StringLiteral', `${label} 不应动态加载模块`);
      assert(allowed.has(dependency.value), `${label} 含宿主不提供的模块 ${dependency.value}`);
      required.add(dependency.value);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else visit(value);
    }
  }
  visit(parse(bundle));
  console.log(`${label}（${Buffer.byteLength(bundle)} 字节）共享依赖：${[...required].sort().join('、')}`);
}

console.log(`omp-desktop ${desktopVersion}：${info.id} / ${info.format} / ${info.metadata.owner} / ${info.capabilities.join(', ')}`);
checkBundle(clientBundle, clientShared, 'clientBundle');
checkBundle(serverBundle, serverShared, 'serverBundle');

const factory = new Function(`"use strict"; return (${clientBundle});`)();
const { default: setupClient } = factory((name) => {
  assert(clientShared.has(name), `Plugin shared module is unavailable: ${name}`);
  return name === 'react' || name.startsWith('react/') ? local(name) : installed(name);
});

function register(mode) {
  const entries = [];
  const cleanup = [];
  const activation = new AbortController();
  const ctx = { mode, signal: activation.signal, installation: { id: info.id }, own: (fn) => cleanup.push(fn) };
  for (const name of ['addSettingsPage', 'addSurface', 'addSidebarItem', 'addWorkspacePanel', 'addCommandCenterItem', 'addMenuItem', 'addAttachmentSource']) {
    ctx[name] = (...args) => entries.push({ name, value: args[0] });
  }
  setupClient(ctx);
  return { entries, async close() { activation.abort(); for (const fn of cleanup) await fn(); } };
}

const manage = register('manage');
assert.deepEqual(manage.entries.map(({ name }) => name), ['addSettingsPage']);
await manage.close();
const active = register('active');
const dataDirectory = await mkdtemp(path.join(tmpdir(), 'prompt-library-verify-'));
let worker;
try {
  const find = (name) => active.entries.filter((item) => item.name === name).map(({ value }) => value);
  const [panel] = find('addWorkspacePanel');
  assert.equal(panel.context, 'workspace');
  const [sidebar] = find('addSidebarItem');
  assert.equal(sidebar.surface, find('addSurface')[0]);
  assert.deepEqual(find('addCommandCenterItem').map(({ context }) => context), ['global', 'workspace']);
  const menus = find('addMenuItem');
  assert.deepEqual(menus.map(({ position }) => position), ['workspace', 'tab']);
  const opened = [];
  for (const entry of [...find('addCommandCenterItem'), ...menus]) {
    await entry.onSelect({ openSurface: (id) => opened.push(id), openPanel: (id) => opened.push(id) });
  }
  assert.deepEqual(opened, [sidebar.surface, panel.id, panel.id, panel.id]);

  const workerOptions = {
    mode: 'active', format: info.format, serverBundle, serviceEntry: info.serviceEntry,
    installation: { id: info.id, packageId: info.id, owner: 'desktop', version: info.version, enabled: true,
      declaredCapabilities: info.capabilities, generation: 1, grantedCapabilities: info.capabilities },
    hostCall(operation, input) {
      // Replace only the Electron file bridge, with a real temporary file and a closed operation list.
      if (operation === 'files.list' && input.path === '.') return readdir(dataDirectory);
      assert.equal(input.path, 'prompts.json');
      const file = path.join(dataDirectory, 'prompts.json');
      if (operation === 'files.readText') return readFile(file, 'utf8');
      if (operation === 'files.writeText') return writeFile(file, input.text, 'utf8');
      throw new Error(`Unexpected scoped operation: ${operation}`);
    },
    onLog: (stream, message) => console.error(`[worker ${stream}] ${message}`),
    onFailure: (error) => console.error(error),
  };
  worker = await IsolatedPluginWorker.start(workerOptions);
  const [source] = find('addAttachmentSource');
  async function search(query) {
    const result = await worker.invoke(source.search.name, source.search.input.parse({ query }), 1);
    return PluginAttachmentSearchPayloadSchema.parse(source.search.output.parse(result)).items;
  }
  const items = await search('');
  assert.equal(items.length, 3);
  const { id, text } = items[0];
  assert((await search(items[0].title)).some((item) => item.id === id && item.text === text));
  const file = path.join(dataDirectory, 'prompts.json');
  const original = await readFile(file, 'utf8');
  assert.equal(JSON.parse(original).seeded, true);
  await worker.stop();
  worker = await IsolatedPluginWorker.start(workerOptions);
  assert.deepEqual(await search(''), items);
  assert.equal(await readFile(file, 'utf8'), original);
  console.log(`插件注册、命令入口、真实 ${desktopVersion} 工作进程、附件搜索及重启后样例持久化通过。`);
} finally {
  await worker?.stop();
  await active.close();
  await rm(dataDirectory, { recursive: true, force: true });
}
