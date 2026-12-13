import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { setImmediate } from 'node:timers/promises';
import { build } from 'esbuild';

const app = process.env.OMP_DESKTOP_APP_DIR || (process.platform === 'win32' && process.env.LOCALAPPDATA
  ? path.join(process.env.LOCALAPPDATA, 'Programs', 'OMP Desktop', 'resources', 'app') : null);
assert(app && path.isAbsolute(app), '请把 OMP_DESKTOP_APP_DIR 指向已安装的 omp-desktop 的 resources/app 目录。');
const installed = createRequire(path.join(app, 'package.json'));
const { PluginAttachmentSearchPayloadSchema } = installed('@omp-desktop/plugin/server');

// Load the real service entry and shared RPC contracts. Resolve both public dependencies
// from the installed host rather than providing test copies of the schemas or SDK.
const { outputFiles } = await build({
  stdin: {
    contents: `export { default as setup } from './service.mjs';
      export { createClientStore } from './client-store.mjs';
      export { getLibrary, changeLibrary, readOriginal, attachmentSearch, attachmentSource } from './rpc.mjs';`,
    resolveDir: fileURLToPath(new URL('../src/', import.meta.url)),
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'cjs',
  external: ['@omp-desktop/plugin/server', 'zod'],
});
const module = { exports: {} };
new Function('require', 'module', 'exports', outputFiles[0].text)(installed, module, module.exports);
const { setup, getLibrary, changeLibrary, readOriginal, attachmentSearch, attachmentSource, createClientStore } = module.exports;

function scopedFiles() {
  let inFlight = 0;
  return {
    raw: undefined, writes: 0, maxInFlight: 0,
    async invoke(operation, { path: file, text }) {
      inFlight++;
      this.maxInFlight = Math.max(this.maxInFlight, inFlight);
      try {
        // Yield before each operation so interleaved read/modify/write loses data without the queue.
        await setImmediate();
        if (operation === 'files.list') {
          assert.equal(file, '.');
          return this.raw === undefined ? [] : ['prompts.json'];
        }
        assert.equal(file, 'prompts.json');
        if (operation === 'files.readText') {
          if (this.raw === undefined) throw new Error('ENOENT');
          return this.raw;
        }
        assert.equal(operation, 'files.writeText');
        assert.equal(typeof text, 'string');
        this.writes++;
        this.raw = text;
      } finally {
        inFlight--;
      }
    },
  };
}

function activate(native) {
  const handlers = new Map();
  setup({ native, handle(contract, handler) {
    assert(!handlers.has(contract.name), 'RPC 名称不应重复');
    handlers.set(contract.name, { contract, handler });
  } });
  return async (contract, input = {}) => {
    const registered = handlers.get(contract.name);
    assert(registered, `RPC 未注册：${contract.name}`);
    assert.equal(registered.contract, contract);
    const result = await registered.handler(await contract.input.parseAsync(input));
    return contract.output.parseAsync(result);
  };
}

const draft = (title) => ({ title, content: `正文：${title}`, category: '', tags: [], sourceNote: '' });

test('初次打开只写入三条示例，删除后重开仍为空；原文件读取不触发初始化', async () => {
  const files = scopedFiles();
  const invoke = activate(files);
  await assert.rejects(invoke(readOriginal), /无法读取/u);
  assert.equal(files.writes, 0);
  const snapshots = await Promise.all([invoke(getLibrary), invoke(getLibrary), invoke(getLibrary)]);
  assert.deepEqual(snapshots[0], snapshots[1]);
  assert.deepEqual(snapshots[0], snapshots[2]);
  assert.equal(snapshots[0].seeded, true);
  assert.equal(snapshots[0].prompts.length, 3);
  assert(snapshots[0].prompts.some(({ content }) => content.includes('{{要分析的问题}}')));
  assert.equal(files.writes, 1);
  await Promise.all(snapshots[0].prompts.map(({ id }) => invoke(changeLibrary, { type: 'delete', id })));
  const reopened = await activate(files)(getLibrary);
  assert.equal(reopened.seeded, true);
  assert.deepEqual(reopened.prompts, []);
  assert.equal(files.writes, 4);
});

test('真实 RPC 队列串行合并并发写入，失败任务不会阻塞后续写入', async () => {
  const files = scopedFiles();
  const invoke = activate(files);
  const { prompts: [example] } = await invoke(getLibrary);
  const results = await Promise.allSettled([
    ...Array.from({ length: 20 }, () => invoke(changeLibrary, { type: 'use', id: example.id })),
    invoke(changeLibrary, { type: 'delete', id: 'missing' }),
    ...Array.from({ length: 12 }, (_, i) => invoke(changeLibrary, { type: 'save', draft: draft(`并行新增 ${i}`) })),
    invoke(changeLibrary, { type: 'pin', id: example.id, pinned: false }),
  ]);
  assert.deepEqual(results.flatMap((result) => result.status === 'rejected' ? [result.reason.message] : []), ['这条提示词已不存在，请重新选择。']);
  const library = await invoke(getLibrary);
  assert.equal(library.prompts.length, 15);
  assert.equal(new Set(library.prompts.map(({ id }) => id)).size, 15);
  const used = library.prompts.find(({ id }) => id === example.id);
  assert.equal(used.useCount, 20);
  assert(used.lastUsedAt);
  assert.equal(used.pinned, false);
  assert.equal(files.maxInFlight, 1);
  assert.deepEqual(JSON.parse(files.raw), library);
});

test('损坏 JSON 与结构错误原文件都不被覆盖；修复后重新读取最新磁盘数据', async () => {
  const files = scopedFiles();
  const invoke = activate(files);
  const initial = await invoke(getLibrary);
  const good = files.raw;
  for (const corrupt of ['\uFEFF{\r\n   "broken": "汉字" \r\n', '{"schemaVersion":1,"seeded":true,"categories":[],"prompts":[{}]}\r\n']) {
    files.raw = corrupt;
    await assert.rejects(invoke(getLibrary), /文件损坏.*原文件未修改/u);
    await assert.rejects(invoke(changeLibrary, { type: 'save', draft: draft('不能覆盖') }), /原文件未修改/u);
    await assert.rejects(invoke(attachmentSearch, { query: '' }), /原文件未修改/u);
    assert.deepEqual(Buffer.from(files.raw), Buffer.from(corrupt));
    assert.equal(await invoke(readOriginal), corrupt);
    assert.equal(files.writes, 1);
  }
  files.raw = good;
  const originalTitle = initial.prompts[0].title;
  const externallyEdited = { ...initial, prompts: [{ ...initial.prompts[0], title: `${originalTitle} — 外部编辑` }, ...initial.prompts.slice(1)] };
  files.raw = JSON.stringify(externallyEdited);
  const result = await invoke(changeLibrary, { type: 'use', id: initial.prompts[0].id });
  assert.equal(result.library.prompts[0].title, `${originalTitle} — 外部编辑`);
  assert.equal(result.library.prompts[0].useCount, 1);
  assert.equal(files.writes, 2);
});

test('同 ID 导入可跳过也可用新 ID 追加，保住现有记录、来源和空分类', async () => {
  const files = scopedFiles();
  const invoke = activate(files);
  const original = await invoke(getLibrary);
  const sample = original.prompts[0];
  const importData = {
    schemaVersion: 1, seeded: true, categories: [sample.category, '备用分类'],
    prompts: [
      { ...sample, title: '备份版本', tags: ['备份标签'], sourceNote: '旧文件的来源', useCount: 8, lastUsedAt: sample.createdAt },
      { ...sample, id: 'independent', title: '新 ID 版本' },
    ],
  };
  const skip = await invoke(changeLibrary, { type: 'import', library: importData, duplicates: 'skip' });
  assert.equal(skip.added, 1);
  assert.equal(skip.skipped, 1);
  assert.deepEqual(skip.library.prompts.find(({ id }) => id === sample.id), sample);
  assert(skip.library.categories.includes('备用分类'));
  const append = await invoke(changeLibrary, { type: 'import', library: importData, duplicates: 'append' });
  assert.equal(append.added, 2);
  assert.equal(append.skipped, 0);
  const copy = append.library.prompts.find(({ title }) => title === '备份版本');
  assert.notEqual(copy.id, sample.id);
  assert.deepEqual(copy, { ...importData.prompts[0], id: copy.id });
  assert.deepEqual(append.library.prompts.find(({ id }) => id === sample.id), sample);
  assert.equal(new Set(append.library.prompts.map(({ id }) => id)).size, append.library.prompts.length);
});

test('没有标签和来源的提示词经过桌面端传输后仍能与其他附件一起显示', async () => {
  const invoke = activate(scopedFiles());
  const plain = draft('挂载对照甲');
  const tagged = { ...draft('挂载对照乙'), tags: ['工作'] };
  for (const entry of [plain, tagged]) {
    await invoke(changeLibrary, { type: 'save', draft: entry });
  }
  const result = await invoke(attachmentSearch, { query: '挂载对照' });
  // mini-electron converts explicit undefined properties to null across the context bridge.
  const received = JSON.parse(JSON.stringify(result, (_, value) => value === undefined ? null : value));
  const { items } = PluginAttachmentSearchPayloadSchema.parse(received);
  assert.equal(items.find(item => item.title === plain.title).text, plain.content);
  assert.equal(items.find(item => item.title === tagged.title).subtitle, '工作');
});

test('已安装的真实附件验证器接收服务 RPC 的长文本快照和有效 HTTPS URL', async () => {
  const files = scopedFiles();
  const invoke = activate(files);
  const initial = await invoke(getLibrary);
  const fields = initial.prompts[0];
  const long = `{{完整正文}}\n${'不要截断段落。\n'.repeat(900)}`;
  const fixture = {
    schemaVersion: 1, seeded: true, categories: ['可检索的分类'],
    prompts: Array.from({ length: 35 }, (_, i) => ({
      ...fields, id: `夹具/${i}`, title: `附件夹具 ${i}`, category: '可检索的分类', content: long,
      tags: ['季度'], sourceNote: '小组原稿',
    })),
  };
  await invoke(changeLibrary, { type: 'import', library: fixture, duplicates: 'skip' });
  assert.equal(attachmentSource.title, '提示词库');
  assert.equal(attachmentSource.search, attachmentSearch);
  assert.equal(attachmentSearch.output, PluginAttachmentSearchPayloadSchema);
  const found = PluginAttachmentSearchPayloadSchema.parse(await invoke(attachmentSource.search, { query: '原稿 分类 季度' }));
  assert.equal(found.items.length, 30);
  assert.equal(found.items[0].id, '夹具/0');
  for (const item of found.items) {
    assert.equal(item.text, long);
    assert.equal(item.identifier, '可检索的分类');
    assert.match(item.subtitle, /小组原稿/u);
    assert.equal(item.url, `https://prompt-library.omp.local/prompts/${encodeURIComponent(item.id)}`);
    assert.equal(new URL(item.url).origin, 'https://prompt-library.omp.local');
  }
  assert.deepEqual(await invoke(attachmentSearch, { query: '不存在的命中' }), { items: [] });
  await invoke(changeLibrary, { type: 'delete', id: found.items[0].id });
  assert.equal(found.items[0].text, long);
  const afterDelete = await invoke(attachmentSearch, { query: '夹具 0' });
  assert(!afterDelete.items.some(({ id }) => id === found.items[0].id));
});

test('文件被外部补入后，重新打开页面会更新共用列表，附件也读到同一条原文', async () => {
  const files = scopedFiles();
  const invoke = activate(files);
  const seeded = await invoke(getLibrary);
  const entry = { ...seeded.prompts[0], id: 'outside-import', title: '外部导入条目', content: '外部工具写到本机的完整正文' };
  files.raw = JSON.stringify({ ...seeded, prompts: [] });
  const cleanups = [];
  const activation = new AbortController();
  let request;
  const view = createClientStore({
    installation: { id: 'prompt-library-reopen-test' }, signal: activation.signal,
    own: (cleanup) => cleanups.push(cleanup),
    rpc: (...args) => { request = invoke(...args); return request; },
  });
  try {
    await view.refresh();
    assert.deepEqual(view.getSnapshot().library.prompts, []);
    const closeMain = view.subscribe(() => {});
    await view.refresh();
    closeMain();
    files.raw = JSON.stringify({ ...seeded, prompts: [entry] });
    const closeQuick = view.subscribe(() => {});
    try {
      await Promise.resolve();
      await request;
      assert.deepEqual(view.getSnapshot().library.prompts, [entry]);
      const results = await invoke(attachmentSearch, { query: '外部导入条目' });
      assert.equal(results.items[0].text, entry.content);
    } finally {
      closeQuick();
    }
  } finally {
    activation.abort();
    for (const cleanup of cleanups) await cleanup();
  }
});
