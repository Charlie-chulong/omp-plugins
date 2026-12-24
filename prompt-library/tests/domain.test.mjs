import assert from 'node:assert/strict';
import test from 'node:test';
import { applyChange, ChangeSchema, extractVariables, fillVariables, LibrarySchema, searchPrompts } from '../src/domain.mjs';

const first = '2026-01-01T00:00:00.000Z';
const later = '2026-01-02T00:00:00.000Z';
const latest = '2026-01-03T00:00:00.000Z';
const empty = { schemaVersion: 1, seeded: true, categories: [], prompts: [] };

function makePrompt(id, overrides = {}) {
  return {
    id, title: id, content: '多行正文\n第二行', category: '', tags: [], pinned: false,
    sourceNote: '', useCount: 0, lastUsedAt: null, createdAt: first, updatedAt: first, ...overrides,
  };
}

const mutate = (library, action, now = later, id = 'new') => applyChange(library, ChangeSchema.parse(action), now, () => id);

const draft = { title: '  深度思考  ', content: ' 正文\n\n保留原换行\n', category: '', tags: [' 审查 ', '审查', '模板'], sourceNote: '来源：我的笔记' };

test('定向保存、建类、记使用、设收藏、复制副本、重命名与删除分类', () => {
  const saved = mutate(empty, { type: 'save', draft, newCategory: ' 研发 ' });
  assert.equal(saved.id, 'new');
  assert.deepEqual(saved.library.categories, ['研发']);
  assert.deepEqual(saved.library.prompts[0], makePrompt('new', {
    title: '深度思考', content: draft.content, category: '研发', tags: ['审查', '模板'],
    sourceNote: draft.sourceNote, createdAt: later, updatedAt: later,
  }));
  const used = mutate(saved.library, { type: 'use', id: 'new' }, latest);
  assert.equal(used.library.prompts[0].useCount, 1);
  assert.equal(used.library.prompts[0].lastUsedAt, latest);
  assert.equal(used.library.prompts[0].updatedAt, later);

  const action = { type: 'pin', id: 'new', pinned: true };
  const pinned = mutate(used.library, action);
  assert.equal(pinned.library.prompts[0].pinned, true);
  assert.strictEqual(mutate(pinned.library, action).library, pinned.library);

  const edited = mutate(pinned.library, { type: 'save', id: 'new', draft: { ...draft, title: '新标题', category: '研发' } }, latest);
  assert.equal(edited.library.prompts[0].title, '新标题');
  assert.equal(edited.library.prompts[0].useCount, 1);
  assert.equal(edited.library.prompts[0].pinned, true);
  assert.equal(edited.library.prompts[0].createdAt, later);
  assert.equal(edited.library.prompts[0].updatedAt, latest);

  const duplicate = mutate(edited.library, { type: 'duplicate', id: 'new' }, latest, 'copy');
  assert.equal(duplicate.id, 'copy');
  assert.deepEqual(duplicate.library.prompts[0], {
    ...edited.library.prompts[0], id: 'copy', title: '新标题（副本）', pinned: false,
    useCount: 0, lastUsedAt: null, createdAt: latest, updatedAt: latest,
  });
  const categorized = mutate(duplicate.library, { type: 'category.add', name: '待整理' });
  assert.deepEqual(categorized.library.categories, ['研发', '待整理']);
  assert.throws(() => mutate(categorized.library, { type: 'category.rename', name: '研发', to: '待整理' }), /已存在/u);
  const renamed = mutate(categorized.library, { type: 'category.rename', name: '研发', to: '代码' });
  assert.deepEqual(renamed.library.categories, ['代码', '待整理']);
  assert.deepEqual(renamed.library.prompts.map((prompt) => prompt.category), ['代码', '代码']);
  const uncategorized = mutate(renamed.library, { type: 'category.delete', name: '代码' });
  assert.deepEqual(uncategorized.library.categories, ['待整理']);
  assert.deepEqual(uncategorized.library.prompts.map((prompt) => prompt.category), ['', '']);
  const deleted = mutate(uncategorized.library, { type: 'delete', id: 'copy' });
  assert.deepEqual(deleted.library.prompts.map((prompt) => prompt.id), ['new']);
  assert.throws(() => mutate(deleted.library, { type: 'delete', id: 'copy' }), /已不存在/u);
  assert.throws(() => mutate(deleted.library, { type: 'save', draft: { ...draft, category: '代码' } }), /分类已不存在/u);
  assert(LibrarySchema.safeParse(deleted.library).success);
  assert.deepEqual(empty, { schemaVersion: 1, seeded: true, categories: [], prompts: [] });
});

test('验证拒绝空正文、内置分类重名以及不完整备份', () => {
  assert.match(ChangeSchema.safeParse({ type: 'save', draft: { ...draft, content: '  \n' } }).error.issues[0].message, /正文不能为空/u);
  assert.match(ChangeSchema.safeParse({ type: 'category.add', name: ' 未分类 ' }).error.issues[0].message, /内置分类/u);
  assert.equal(LibrarySchema.safeParse({ ...empty, schemaVersion: 2 }).success, false);
  assert.equal(LibrarySchema.safeParse({ ...empty, prompts: [makePrompt('孤儿', { category: '丢失分类' })] }).success, false);
  assert.equal(LibrarySchema.safeParse({ ...empty, prompts: [makePrompt('重复'), makePrompt('重复')] }).success, false);
});

test('收藏优先，三种排序、最近使用过滤和同排序键稳定', () => {
  const library = { ...empty, prompts: [
    makePrompt('未使用'),
    makePrompt('老收藏', { pinned: true }),
    makePrompt('最近修改', { updatedAt: latest, useCount: 1, lastUsedAt: first }),
    makePrompt('最常用', { updatedAt: later, useCount: 8, lastUsedAt: later }),
    makePrompt('最近用', { useCount: 2, lastUsedAt: latest }),
    makePrompt('另一条未使用'),
    makePrompt('新收藏', { pinned: true, updatedAt: later, lastUsedAt: first, useCount: 1 }),
  ] };
  const titles = (options) => searchPrompts(library, '', options).map(({ id }) => id);
  const pinned = ['新收藏', '老收藏'];
  const neverUsed = ['未使用', '另一条未使用'];
  assert.deepEqual(titles(), [...pinned, '最近修改', '最常用', ...neverUsed.slice(0, 1), '最近用', ...neverUsed.slice(1)]);
  assert.deepEqual(titles({ sort: 'frequent' }), [...pinned, '最常用', '最近用', '最近修改', ...neverUsed]);
  assert.deepEqual(titles({ sort: 'recent' }), [...pinned, '最近用', '最常用', '最近修改', ...neverUsed]);
  assert.deepEqual(titles({ view: 'pinned', sort: 'frequent' }), pinned);
  assert.deepEqual(titles({ view: 'recent', sort: 'recent' }), ['新收藏', '最近用', '最常用', '最近修改']);
  assert.equal(library.prompts[0].id, '未使用');
});

test('全文检索同时匹配标题正文分类标签来源，支持组合筛选', () => {
  const library = { ...empty, categories: ['研究'], prompts: [
    makePrompt('match', { title: 'ＡＰＩ检查', category: '研究', tags: ['示例标签'], sourceNote: '小组评审记录', pinned: true }),
    makePrompt('other', { title: 'ＡＰＩ检查', tags: ['示例标签'] }),
  ] };
  assert.deepEqual(searchPrompts(library, 'api 第二行 研究 示例标签 小组').map(({ id }) => id), ['match']);
  assert.deepEqual(searchPrompts(library, 'api 未分类', { category: '', tag: '示例标签' }).map(({ id }) => id), ['other']);
  assert.deepEqual(searchPrompts(library, '组评审', { view: 'pinned', category: '研究', tag: '示例标签' }).map(({ id }) => id), ['match']);
  assert.deepEqual(searchPrompts(library, 'api', { category: '研究', tag: '不存在' }), []);
});

test('变量支持中文英文数字下划线空格，去重、保序、字面与安全替换', () => {
  const content = '{{  变量 名  }}|{{Foo_42}}|{{变量 名}}|{{9}}|{{未填}}|{{ }}|{{坏-名}}|{{{嵌套}}}|{{constructor}}|{{__proto__}}|{{　第　２项　}}';
  assert.deepEqual(extractVariables(content), ['变量 名', 'Foo_42', '9', '未填', 'constructor', '__proto__', '第　２项']);
  const values = Object.assign(Object.create({ constructor: '继承的值' }), { '变量 名': '$&', Foo_42: '{{9}}', 9: '' });
  Object.defineProperty(values, '__proto__', { value: '自己的值' });
  assert.equal(fillVariables(content, values), '$&|{{9}}|$&||{{未填}}|{{ }}|{{坏-名}}|{{{嵌套}}}|{{constructor}}|自己的值|{{　第　２项　}}');
});
