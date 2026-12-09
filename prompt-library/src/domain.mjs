import { z } from 'zod';

export const UNCATEGORIZED = '未分类';

const text = (label) => z.string({ error: `${label}应为文字。` });
const nonblank = (label) => text(label).refine((value) => value.trim().length > 0, `${label}不能为空。`);
const cleanName = (label) => text(label).trim().min(1, `${label}不能为空。`);
const categoryName = cleanName('分类名称').refine((value) => value !== UNCATEGORIZED, `“${UNCATEGORIZED}”是内置分类，不能用作自定义名称。`);
const promptTitle = nonblank('标题').refine((value) => !/[\r\n]/u.test(value), '标题请写在同一行。');
const timestamp = z.iso.datetime({ offset: true, error: '时间应为带时区的 ISO 日期和时间。' });
export const PromptIdSchema = nonblank('提示词 ID').refine((value) => value.isWellFormed(), '提示词 ID 含无效字符。');
export const CountSchema = z.int({ error: '次数应为整数。' }).min(0, '次数不能小于 0。');

function names(schema, label) {
  return z.array(schema, { error: `${label}应为列表。` });
}

function unique(values) {
  return values.length === new Set(values).size;
}

const storedCategoryName = nonblank('分类名称').refine((value) => value === value.trim() && value !== UNCATEGORIZED, '分类名称不能包含首尾空格或使用内置分类名。');
const tags = names(cleanName('标签'), '标签').transform((values) => [...new Set(values)]);
const storedTags = names(nonblank('标签'), '标签').refine(unique, '标签不能重复。');
const category = text('分类').trim();
const fields = { title: promptTitle, content: nonblank('正文'), sourceNote: text('来源／备注') };

export const DraftSchema = z.strictObject({
  ...fields,
  title: fields.title.transform((value) => value.trim()),
  category,
  tags,
}, { error: '无法识别提示词的编辑内容。' });

export const PromptSchema = z.strictObject({
  ...fields,
  id: PromptIdSchema,
  category: text('分类'),
  tags: storedTags,
  pinned: z.boolean({ error: '收藏状态应为是或否。' }),
  useCount: CountSchema,
  lastUsedAt: timestamp.nullable(),
  createdAt: timestamp,
  updatedAt: timestamp,
}, { error: '无法识别提示词条目。' });

export const LibrarySchema = z.strictObject({
  schemaVersion: z.literal(1, { error: '不支持此版本的提示词库备份。' }),
  seeded: z.literal(true, { error: '缺少有效的提示词库初始化标记。' }),
  categories: names(storedCategoryName, '分类').refine(unique, '分类名称不能重复。'),
  prompts: z.array(PromptSchema, { error: '提示词应为列表。' }),
}, { error: '备份应为提示词库对象。' }).superRefine((library, ctx) => {
  const categories = new Set(library.categories);
  const ids = new Set();
  for (const prompt of library.prompts) {
    if (ids.has(prompt.id)) {
      ctx.addIssue({ code: 'custom', path: ['prompts'], message: '备份内有重复的提示词 ID。' });
      break;
    }
    ids.add(prompt.id);
  }
  if (library.prompts.some((prompt) => prompt.category !== '' && !categories.has(prompt.category))) {
    ctx.addIssue({ code: 'custom', path: ['categories'], message: '有提示词引用了不存在的分类。' });
  }
});

export const ChangeSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('save'), id: PromptIdSchema.optional(), draft: DraftSchema, newCategory: categoryName.optional() }),
  ...['delete', 'duplicate', 'use'].map((type) => z.strictObject({ type: z.literal(type), id: PromptIdSchema })),
  z.strictObject({ type: z.literal('pin'), id: PromptIdSchema, pinned: z.boolean({ error: '收藏状态应为是或否。' }) }),
  ...['category.add', 'category.delete'].map((type) => z.strictObject({ type: z.literal(type), name: categoryName })),
  z.strictObject({ type: z.literal('category.rename'), name: categoryName, to: categoryName }),
  z.strictObject({ type: z.literal('import'), library: LibrarySchema, duplicates: z.enum(['skip', 'append'], { error: '请选择跳过同 ID 或按新 ID 追加。' }) }),
], { error: '无法识别此操作。' });

const SEEDS = [
  {
    id: 'example-deep-analysis', title: '把复杂问题拆开想', category: '思考与决策', tags: ['分析', '模板'], pinned: true,
    content: `请帮我弄清这个问题：{{要分析的问题}}\n\n我现在掌握的背景、目标或限制：{{已知背景}}\n\n1. 先用一句话复述真正要做的决定。如果有信息缺口，只问会改变判断的问题。\n2. 把已知事实、合理推断和待验证假设分开。说明每个关键假设一旦不成立，会改变什么。\n3. 对比至少两条可行路径，写清收益、成本、失败后如何回退；不要把不同名称的同一个方案算作两条。\n4. 给出当前推荐、最主要的反对理由，以及我今天能做的一个低成本验证。没有足够证据时，直接说暂时不能下结论。`,
  },
  {
    id: 'example-review', title: '审查代码或方案：先找真问题', category: '研发协作', tags: ['审查', '交付'], pinned: false,
    content: `请审查我接下来给出的代码或方案，目标是帮助作者决定哪些地方必须改、哪些可以先不改。\n\n按实际使用路径读：输入从哪里来、状态何时改变、失败或取消会留下什么、已有调用方是否还兼容。优先看正确性、权限边界和数据完整性，不把个人风格偏好当缺陷。\n\n每一条发现写清：位置、触发条件、可观察后果、最小修法和能覆盖它的验证。按影响排序；如果没有足够证据，把疑问单独列出，不当作已证实问题。最后说哪些关键路径已经核对、哪些还缺信息。`,
  },
  {
    id: 'example-plain-summary', title: '用大白话讲清一份资料', category: '阅读与表达', tags: ['总结', '学习'], pinned: false,
    content: `请把我接下来发的资料讲给一个聪明、但没有读过原文的人。\n\n开头用两三句话说清：它在解决什么问题、最重要的结论是什么、读者为什么需要知道。接着用一个贴近生活或工作的小例子解释关键概念，再列出真正影响理解的细节和例外。\n\n保留决定结论的数字、单位、范围和限制；遇到术语先解释再使用。不要把作者的猜测讲成事实，也不要加原文没有的信息。最后用一句话告诉读者：如果只记住一件事，要记什么。`,
  },
];

export function seedLibrary(now) {
  return {
    schemaVersion: 1,
    seeded: true,
    categories: SEEDS.map(({ category }) => category),
    prompts: SEEDS.map((seed) => ({
      ...seed, tags: [...seed.tags], sourceNote: '提示词库内置示例，可编辑或删除',
      useCount: 0, lastUsedAt: null, createdAt: now, updatedAt: now,
    })),
  };
}

function newId(taken, makeId) {
  let id;
  do id = makeId(); while (taken.has(id));
  taken.add(id);
  return id;
}

// The store passes a validated, current disk snapshot and an already-validated action.
export function applyChange(library, action, now, makeId) {
  const { categories, prompts } = library;
  const updatePrompt = (index, next) => ({
    ...library, prompts: prompts.with(index, next),
  });
  const findPrompt = () => {
    const index = prompts.findIndex(({ id }) => id === action.id);
    if (index < 0) throw new Error('这条提示词已不存在，请重新选择。');
    return index;
  };
  const requireCategory = (name) => {
    if (!categories.includes(name)) throw new Error('这个分类已不存在，请重新选择。');
  };
  const requireNewCategory = (name) => {
    if (categories.includes(name)) throw new Error(`分类“${name}”已存在。`);
  };

  switch (action.type) {
    case 'save': {
      const draft = { ...action.draft };
      let nextCategories = categories;
      if (action.newCategory !== undefined) {
        requireNewCategory(action.newCategory);
        nextCategories = [...categories, action.newCategory];
        draft.category = action.newCategory;
      } else if (draft.category !== '') {
        requireCategory(draft.category);
      }
      if (action.id !== undefined) {
        const index = findPrompt();
        return { library: { ...updatePrompt(index, { ...prompts[index], ...draft, updatedAt: now }), categories: nextCategories }, id: action.id };
      }
      const id = newId(new Set(prompts.map((prompt) => prompt.id)), makeId);
      const prompt = { ...draft, id, pinned: false, useCount: 0, lastUsedAt: null, createdAt: now, updatedAt: now };
      return { library: { ...library, categories: nextCategories, prompts: [prompt, ...prompts] }, id };
    }
    case 'delete':
      return { library: { ...library, prompts: prompts.toSpliced(findPrompt(), 1) } };
    case 'duplicate': {
      const original = prompts[findPrompt()];
      const id = newId(new Set(prompts.map((prompt) => prompt.id)), makeId);
      const prompt = { ...original, id, title: `${original.title}（副本）`, pinned: false, useCount: 0, lastUsedAt: null, createdAt: now, updatedAt: now };
      return { library: { ...library, prompts: [prompt, ...prompts] }, id };
    }
    case 'pin': {
      const index = findPrompt();
      const prompt = prompts[index];
      return { library: prompt.pinned === action.pinned ? library : updatePrompt(index, { ...prompt, pinned: action.pinned, updatedAt: now }) };
    }
    case 'use': {
      const index = findPrompt();
      const prompt = prompts[index];
      if (prompt.useCount === Number.MAX_SAFE_INTEGER) throw new Error('这条提示词的使用次数已达上限。');
      return { library: updatePrompt(index, { ...prompt, useCount: prompt.useCount + 1, lastUsedAt: now }) };
    }
    case 'category.add':
      requireNewCategory(action.name);
      return { library: { ...library, categories: [...categories, action.name] } };
    case 'category.rename':
    case 'category.delete': {
      const { name } = action;
      requireCategory(name);
      const rename = action.type === 'category.rename';
      const to = rename ? action.to : '';
      if (to === name) return { library };
      if (rename) requireNewCategory(to);
      return { library: {
        ...library,
        categories: rename ? categories.map((value) => value === name ? to : value) : categories.filter((value) => value !== name),
        prompts: prompts.map((prompt) => prompt.category === name ? { ...prompt, category: to, updatedAt: now } : prompt),
      } };
    }
    case 'import': {
      const existing = new Set(prompts.map((prompt) => prompt.id));
      const incoming = action.library.prompts;
      const taken = new Set([...existing, ...incoming.map((prompt) => prompt.id)]);
      const added = [];
      let skipped = 0;
      for (const prompt of incoming) {
        if (!existing.has(prompt.id)) added.push(prompt);
        else if (action.duplicates === 'skip') skipped++;
        else added.push({ ...prompt, id: newId(taken, makeId) });
      }
      const merged = [...new Set([...categories, ...action.library.categories])];
      return {
        library: added.length || merged.length !== categories.length ? { ...library, categories: merged, prompts: [...prompts, ...added] } : library,
        added: added.length, skipped,
      };
    }
    default:
      throw new Error('无法识别此操作。');
  }
}

const fold = (value) => value.normalize('NFKC').toLowerCase();

export function searchPrompts(library, query, { view = 'all', category, tag, sort = 'modified' } = {}) {
  const words = fold(query).trim().split(/\s+/u).filter(Boolean);
  const results = [];
  for (const prompt of library.prompts) {
    if (view === 'pinned' && !prompt.pinned) continue;
    if (view === 'recent' && !prompt.lastUsedAt) continue;
    if (category !== undefined && prompt.category !== category) continue;
    if (tag !== undefined && !prompt.tags.includes(tag)) continue;
    if (words.length) {
      const fields = [prompt.title, prompt.content, prompt.category || UNCATEGORIZED, ...prompt.tags, prompt.sourceNote].map(fold);
      if (!words.every((word) => fields.some((field) => field.includes(word)))) continue;
    }
    results.push({ prompt, modified: Date.parse(prompt.updatedAt), recent: prompt.lastUsedAt ? Date.parse(prompt.lastUsedAt) : -Infinity });
  }
  const recentOrder = (a, b) => a.recent === b.recent ? 0 : b.recent > a.recent ? 1 : -1;
  return results.sort((a, b) => Number(b.prompt.pinned) - Number(a.prompt.pinned)
    || (sort === 'recent' ? recentOrder(a, b) : sort === 'frequent' ? b.prompt.useCount - a.prompt.useCount : 0)
    || b.modified - a.modified).map(({ prompt }) => prompt);
}

const variablePattern = () => /(?<!\{)\{\{([\p{Script=Han}A-Za-z\p{Nd}_\p{Zs}]+)\}\}(?!\})/gu;

export function extractVariables(content) {
  const names = new Set();
  for (const [, variable] of content.matchAll(variablePattern())) {
    const name = variable.trim();
    if (name) names.add(name);
  }
  return [...names];
}

export function fillVariables(content, values) {
  return content.replace(variablePattern(), (placeholder, variable) => {
    const name = variable.trim();
    return name && Object.hasOwn(values, name) ? values[name] : placeholder;
  });
}
