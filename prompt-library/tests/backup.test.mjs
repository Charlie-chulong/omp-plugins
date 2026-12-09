import assert from 'node:assert/strict';
import test from 'node:test';
import { exportJson, exportMarkdown, importJson, importMarkdown } from '../src/backup.mjs';

const metadata = {
  id: '条目/一', title: '计划 <资料> & 取舍', category: '策略', tags: ['用例', '来源 — 示例'], pinned: true,
  sourceNote: '  含冒号："original"\n元数据里的 --> 与 <!-- 注释', useCount: 27,
  lastUsedAt: '2026-01-03T00:00:00+08:00', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
};

const library = {
  schemaVersion: 1, seeded: true, categories: ['策略', '未用的独立分类'],
  prompts: [
    { ...metadata, content: '<!-- omp-prompt:0\n第一行\r\n\r\n## 保留这个正文标题\n~~~\n---\n~~~\n\n末尾是分隔符前缀:\n\n<!-- omp-prompt:1' },
    { ...metadata, id: 'second', title: '第二个', category: '', tags: [], pinned: false, sourceNote: '', useCount: 0, lastUsedAt: null, content: '\n  保留开头两个空格和混合换行\n{{保留 变量}}\n\r' },
  ],
};

test('JSON 备份保留全部元数据、未使用分类、正文和 BOM 兼容性', () => {
  assert.deepEqual(importJson(exportJson(library)), library);
  assert.deepEqual(importJson(`\uFEFF${exportJson(library)}`), library);
});

test('Markdown 整库及单条备份原样往返，正文伪分隔符不被误拆', () => {
  const markdown = exportMarkdown(library);
  assert.match(markdown, /^<!-- omp-prompt-library:v1\n/u);
  assert.match(markdown, /## 计划 &lt;资料&gt; &amp; 取舍/u);
  assert.deepEqual(importMarkdown(markdown), library);
  assert.deepEqual(importMarkdown(`\uFEFF${markdown}`, { single: true }), library);
  assert.deepEqual(importMarkdown(exportMarkdown(library, 'second')), { ...library, prompts: [library.prompts[1]] });
  assert.deepEqual(importMarkdown(exportMarkdown({ ...library, prompts: [] })), { ...library, prompts: [] });
  assert.throws(() => exportMarkdown(library, '不存在'), /已不存在/u);
});

test('导入明确报告格式和数据校验错误', () => {
  assert.throws(() => importJson('{搞坏了'), /无法读取 JSON/u);
  assert.throws(() => importJson('{"schemaVersion":3,"seeded":true,"categories":[],"prompts":[]}'), /不支持此版本/u);
  assert.throws(() => importJson(JSON.stringify({ ...library, categories: ['重复', '重复'] })), /分类名称不能重复/u);
  assert.throws(() => importMarkdown(' \n\t '), /内容不能为空/u);
  assert.throws(() => importMarkdown('<!-- omp-prompt-library:v5\n{}\n-->'), /不支持/u);
  assert.throws(() => importMarkdown('<!-- omp-prompt-library:v1\n{\n-->'), /元数据不完整/u);
  assert.throws(() => importMarkdown('---\ntitle: [未关数组\n---\n正文'), /YAML 元数据无法读取/u);
  assert.throws(() => importMarkdown('---\ntitle: 未关 YAML\n'), /缺少结尾分隔线/u);
});

test('兼容多段 YAML frontmatter、现实标签语法与已有元数据', () => {
  const markdown = [
    '---', 'id: alpha', 'title: "第一条：承认限制"', 'category: 决策', 'categories: [空分类]',
    'tags:', '  - 选项', '  - 审查', 'pinned: true', 'sourceNote: |-','  第一行备注：保留冒号','  第二行备注',
    'useCount: 3', 'createdAt: 2026-01-01T00:00:00Z', 'updatedAt: 2026-01-02T00:00:00Z', 'lastUsedAt: 2026-01-02T00:00:00Z',
    '---', '第一条正文。', '```yaml', '---', 'title: 围栏内的样例', '---', '```',
    '---', 'title: 第二条', 'category: 未分类', 'tags: 中文， 类型, 中文', 'source: 我的笔记', '...', '第二条正文。',
  ].join('\r\n');
  const imported = importMarkdown(markdown);
  assert.equal(imported.prompts.length, 2);
  assert.deepEqual(imported.categories, ['空分类', '决策']);
  assert.deepEqual(imported.prompts[0], {
    id: 'alpha', title: '第一条：承认限制', category: '决策', tags: ['选项', '审查'], pinned: true,
    sourceNote: '第一行备注：保留冒号\n第二行备注', useCount: 3, lastUsedAt: '2026-01-02T00:00:00Z',
    createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z',
    content: '第一条正文。\r\n```yaml\r\n---\r\ntitle: 围栏内的样例\r\n---\r\n```\r\n',
  });
  const second = imported.prompts[1];
  assert.deepEqual([second.title, second.category, second.tags, second.sourceNote, second.content], ['第二条', '', ['中文', '类型'], '我的笔记', '第二条正文。']);
  assert.notEqual(second.id, 'alpha');
});

test('普通 Markdown 按二级标题分卡，围栏内标题不拆；长文可整段粘贴', () => {
  const markdown = '# 全库\n\n## 甲 ##\n正文 A\n````md\n## 不是下一条\n```\n## 仍在围栏\n````\n~~~\n## 依然是正文\n~~~\n## 乙\n正文 B';
  const split = importMarkdown(markdown);
  assert.deepEqual(split.prompts.map(({ title }) => title), ['甲', '乙']);
  assert.match(split.prompts[0].content, /## 仍在围栏\n````\n~~~\n## 依然是正文/u);
  assert.equal(split.prompts[1].content, '正文 B');
  const pasted = `\n# 一份长文\n${'保留在卡片中的具体正文。\n'.repeat(800)}\n## 长文的一个小节\n结尾。  \n`;
  const one = importMarkdown(pasted, { single: true });
  assert.equal(one.prompts.length, 1);
  assert.equal(one.prompts[0].title, '一份长文');
  assert.equal(one.prompts[0].content, pasted);
  assert.equal(importMarkdown('```txt\n## 围栏标题\n```').prompts.length, 1);
});
