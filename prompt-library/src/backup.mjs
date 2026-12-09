import { parse as parseYaml } from 'yaml';
import { LibrarySchema, UNCATEGORIZED } from './domain.mjs';

const BACKUP_PREFIX = '<!-- omp-prompt-library:';
const BACKUP_MARK = `${BACKUP_PREFIX}v1`;
const COMMENT_CLOSE = '\n-->';
const recordMark = (marker) => `<!-- omp-prompt:${marker}`;
const keyLine = /^[ \t]*(?:["']?)(?:id|title|content|category|categories|tags|pinned|sourceNote|source|note|useCount|lastUsedAt|createdAt|updatedAt)(?:["']?)[ \t]*:/mu;
const withoutBom = (text) => text.replace(/^\uFEFF/u, '');

function checkLibrary(value, label) {
  const parsed = LibrarySchema.safeParse(value);
  if (!parsed.success) throw new Error(`${label}：${parsed.error.issues[0].message}`);
  return parsed.data;
}

export function exportJson(library) {
  return `${JSON.stringify(library, null, 2)}\n`;
}

export function importJson(text) {
  let value;
  try {
    value = JSON.parse(withoutBom(text));
  } catch (cause) {
    throw new Error('无法读取 JSON，请检查文件是否完整、格式是否正确。', { cause });
  }
  return checkLibrary(value, 'JSON 备份无效');
}

// Escapes only characters that can disrupt the surrounding HTML comment.
const commentJson = (value) => JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');

export function exportMarkdown(library, promptId) {
  const prompts = promptId === undefined ? library.prompts : library.prompts.filter(({ id }) => id === promptId);
  if (promptId !== undefined && !prompts.length) throw new Error('这条提示词已不存在，无法导出。');
  // Keep the original Markdown readable. Pick a record delimiter absent from every body.
  let marker = 0;
  while (prompts.some(({ content }) => content.includes(recordMark(marker)))) marker++;
  const header = `${BACKUP_MARK}\n${commentJson({ categories: library.categories, marker })}${COMMENT_CLOSE}`;
  const records = prompts.map(({ content, ...metadata }) => {
    const heading = metadata.title.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return `${recordMark(marker)}\n${commentJson(metadata)}${COMMENT_CLOSE}\n## ${heading}\n\n${content}`;
  });
  return `${[header, ...records].join('\n\n')}\n`;
}

function readNativeMarkdown(source) {
  if (!source.startsWith(`${BACKUP_MARK}\n`)) throw new Error('不支持此 Markdown 备份版本。');
  // Remove only the export's final separator; do not trim any part of the prompt body.
  const text = source.endsWith('\n') ? source.slice(0, -1) : source;
  let categories, marker, prompts;
  try {
    const header = text.indexOf(COMMENT_CLOSE);
    if (header < 0) throw new Error('未找到库元数据结束标记。');
    ({ categories, marker } = JSON.parse(text.slice(BACKUP_MARK.length + 1, header)));
    if (!Number.isSafeInteger(marker) || marker < 0) throw new Error('记录分隔符无效。');
    const remainder = text.slice(header + COMMENT_CLOSE.length);
    const divider = `\n\n${recordMark(marker)}\n`;
    if (remainder && !remainder.startsWith(divider)) throw new Error('缺少第一条记录。');
    prompts = remainder.split(divider).slice(1).map((part) => {
      const end = part.indexOf(COMMENT_CLOSE);
      const headingStart = end + COMMENT_CLOSE.length;
      const headingEnd = part.indexOf('\n', headingStart + 1);
      if (end < 0 || !part.startsWith('\n## ', headingStart) || headingEnd < 0 || part[headingEnd + 1] !== '\n') {
        throw new Error('提示词的元数据或正文标记不完整。');
      }
      const metadata = JSON.parse(part.slice(0, end));
      return { ...metadata, content: part.slice(headingEnd + 2) };
    });
  } catch (cause) {
    throw new Error('Markdown 备份元数据不完整或格式不正确。', { cause });
  }
  return checkLibrary({ schemaVersion: 1, seeded: true, categories, prompts }, 'Markdown 备份无效');
}

function markdownLines(text) {
  const lines = [];
  let fence;
  for (const match of text.matchAll(/([^\r\n]*)(?:\r\n|\r|\n|$)/gu)) {
    if (!match[0]) break;
    const line = match[1];
    const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (!fence && opening && (opening[1][0] === '~' || !opening[2].includes('`'))) {
      fence = opening[1];
    } else if (fence && opening && opening[1][0] === fence[0] && opening[1].length >= fence.length && /^[ \t]*$/u.test(opening[2])) {
      fence = undefined;
      continue;
    }
    if (!fence) lines.push({ line, start: match.index, end: match.index + match[0].length });
  }
  return lines;
}

const isYamlOpen = ({ line }) => /^---[ \t]*$/u.test(line);
const isYamlBoundary = ({ line }) => /^(?:---|\.\.\.)[ \t]*$/u.test(line);
const hasKey = (object, key) => Object.hasOwn(object, key);

function yamlSections(source, lines) {
  const boundaries = lines.filter(isYamlBoundary);
  const first = boundaries[0];
  if (!first || !isYamlOpen(first) || source.slice(0, first.start).trim()) return [];
  const sections = [];
  for (let i = 0; i < boundaries.length; i++) {
    const open = boundaries[i];
    if (!isYamlOpen(open)) continue;
    const close = boundaries[i + 1];
    const yaml = source.slice(open.end, close?.start);
    if (!close && keyLine.test(yaml) && !sections.length) throw new Error('Markdown 的 YAML 元数据缺少结尾分隔线（---）。');
    if (!close) break;
    const recognized = keyLine.test(yaml);
    let meta;
    try {
      meta = parseYaml(yaml, { maxAliasCount: 0, logLevel: 'error' });
    } catch (cause) {
      if (recognized) throw new Error('Markdown 的 YAML 元数据无法读取，请检查缩进和引号。', { cause });
    }
    const mapping = meta !== null && typeof meta === 'object' && !Array.isArray(meta);
    if (i === 0 && !mapping) return [];
    if (!mapping || (i !== 0 && !recognized && !Object.keys(meta).some((key) => keyLine.test(`${key}:`)))) continue;
    sections.push({ open, close, meta });
    i++;
  }
  return sections.map(({ close, meta }, index) => ({
    meta, body: source.slice(close.end, sections[index + 1]?.open.start),
  }));
}

function headingTitle(line, level) {
  const match = /^ {0,3}(#{1,6})[ \t]+(.+)$/u.exec(line);
  return match && (level === undefined || match[1].length === level)
    ? match[2].replace(/[ \t]+#+[ \t]*$/u, '').trim() : '';
}

function ordinarySections(source, lines, single) {
  if (single) return [{ body: source }];
  const headings = lines.flatMap((line) => {
    const title = headingTitle(line.line, 2);
    return title ? [{ ...line, title }] : [];
  });
  if (!headings.length) return [{ body: source }];
  const prefix = source.slice(0, headings[0].start);
  const sections = [];
  const intro = prefix.trim();
  if (intro && !/^#[ \t]+[^\r\n]+$/u.test(intro)) sections.push({ body: prefix });
  for (let i = 0; i < headings.length; i++) {
    const heading = headings[i];
    const body = source.slice(heading.end, headings[i + 1]?.start);
    sections.push({ meta: { title: heading.title }, body: body.trim() ? body : heading.line });
  }
  return sections;
}

function inferredTitle(body) {
  const first = markdownLines(body).find(({ line }) => line.trim());
  return first ? (headingTitle(first.line) || first.line.trim()).slice(0, 80).toWellFormed() : '导入的提示词';
}

function legacyStrings(value, label) {
  const values = typeof value === 'string' ? value.split(/[,，]/u) : value;
  if (!Array.isArray(values) || values.some((item) => typeof item !== 'string')) {
    throw new Error(`Markdown 元数据中的${label}应为文字列表。`);
  }
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export function importMarkdown(text, { single = false } = {}) {
  const source = withoutBom(text);
  if (!source.trim()) throw new Error('Markdown 内容不能为空。');
  if (source.startsWith(BACKUP_PREFIX)) {
    // Some editors convert the entire document's line endings when saving it.
    const native = source.startsWith(`${BACKUP_MARK}\r\n`) ? source.replaceAll('\r\n', '\n') : source;
    return readNativeMarkdown(native);
  }
  const lines = markdownLines(source);
  const frontmatter = yamlSections(source, lines);
  const sections = frontmatter.length ? frontmatter : ordinarySections(source, lines, single);
  const categories = new Set();
  const now = new Date().toISOString();
  const prompts = sections.map(({ body, meta = {} }) => {
    const field = (key, fallback) => hasKey(meta, key) ? meta[key] : fallback;
    const content = body.trim() ? body : field('content', body);
    const title = field('title', typeof content === 'string' ? inferredTitle(content) : '导入的提示词');
    const namedCategory = field('category', '');
    const category = typeof namedCategory === 'string' ? namedCategory.trim() : namedCategory;
    const categoryList = legacyStrings(field('categories', []), '分类');
    for (const name of categoryList) if (name !== UNCATEGORIZED) categories.add(name);
    if (category && category !== UNCATEGORIZED) categories.add(category);
    const createdAt = field('createdAt', now);
    return {
      id: hasKey(meta, 'id') ? meta.id : crypto.randomUUID(),
      title: typeof title === 'string' ? title.trim() : title,
      content,
      category: category === UNCATEGORIZED ? '' : category,
      tags: legacyStrings(field('tags', []), '标签'),
      sourceNote: field('sourceNote', field('source', field('note', ''))),
      pinned: field('pinned', false),
      useCount: field('useCount', 0),
      lastUsedAt: field('lastUsedAt', null),
      createdAt,
      updatedAt: field('updatedAt', createdAt),
    };
  });
  return checkLibrary({ schemaVersion: 1, seeded: true, categories: [...categories], prompts }, 'Markdown 导入内容无效');
}
