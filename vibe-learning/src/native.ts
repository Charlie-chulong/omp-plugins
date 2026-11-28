import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, realpath, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { shell } from "electron";
import type { PluginDesktopNativeSetup } from "@omp-desktop/plugin";
import {
  answerSchema, archiveTopic, listHistory, openSource, openTopic, readAsset,
  saveAnswer, showVideo, topicSchema, type Answer, type Topic, type TopicSummary,
} from "./contracts.js";

const SLUG = /^[a-z0-9][a-z0-9-]{0,127}$/;
const ANSWER_FILE = /^[A-Za-z0-9_-]{1,80}\.json$/;
const MAX_JSON = 4 * 1024 * 1024;
const MAX_NOTE = 512 * 1024;
const MAX_IMAGE = 8 * 1024 * 1024;
const VIDEO = /\.(?:mp4|webm)$/i;
const IMAGE_TYPES: Partial<Record<string, string>> = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
  ".webp": "image/webp", ".gif": "image/gif",
};
const DEFAULT_LEARNER = "没有特别说明。当他从零学起：讲真概念、真术语，每个术语紧跟一句大白话；图上的字写成完整的话，不用暗号式的缩写。";

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}

function segments(name: string): string[] {
  const parts = name.split("/");
  if (parts.some(part => !part || part.startsWith(".") || /[\\:\u0000-\u001f\u007f]/.test(part) || Buffer.byteLength(part) > 255)) {
    throw new Error("无效的学习资料名称");
  }
  return parts;
}

// Every directory component is a real child of the canonical data directory.
async function directory(parent: string, parts: string[], create = false): Promise<string> {
  for (const part of parts) {
    const child = path.join(parent, part);
    if (create) {
      try { await mkdir(child, { mode: 0o700 }); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    }
    if (!(await lstat(child)).isDirectory()) throw new Error("学习资料目录无效");
    const resolved = await realpath(child);
    if (path.dirname(resolved) !== parent) throw new Error("学习资料目录超出允许范围");
    parent = resolved;
  }
  return parent;
}

async function readBounded(file: string, limit: number): Promise<Buffer> {
  if (!(await lstat(file)).isFile()) throw new Error("学习资料不是普通文件");
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > limit) throw new Error("学习资料不是普通文件或过大");
    const bytes = Buffer.allocUnsafe(info.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, null);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== info.size) throw new Error("学习资料在读取期间发生变化");
    return bytes.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

async function readJson(file: string): Promise<unknown> {
  return JSON.parse((await readBounded(file, MAX_JSON)).toString("utf8"));
}

function jsonText(record: Topic | Answer): string {
  const text = `${JSON.stringify(record, null, 2)}\n`;
  if (Buffer.byteLength(text) > MAX_JSON) throw new Error("学习记录过大");
  return text;
}

async function atomicWrite(file: string, text: string): Promise<void> {
  try {
    if (!(await lstat(file)).isFile()) throw new Error("不能覆盖非普通学习资料文件");
  } catch (error) {
    if (!missing(error)) throw error;
  }
  const temp = path.join(path.dirname(file), `.${randomUUID()}.tmp`);
  const handle = await open(temp, "wx", 0o600);
  try {
    try { await writeFile(handle, text, "utf8"); }
    finally { await handle.close(); }
    await rename(temp, file);
  } catch (error) {
    try { await unlink(temp); }
    catch (cleanupError) { if (!missing(cleanupError)) console.warn("Unable to remove learning record temporary file", cleanupError); }
    throw error;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
}

function omitNull(record: Record<string, unknown>, keys: string[]): void {
  for (const key of keys) if (record[key] === null) delete record[key];
}

async function loadTopic(dir: string, slug: string): Promise<Topic> {
  const stored = await readJson(path.join(dir, "topic.json"));
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) throw new Error("无效的学习项目");
  const topic = asRecord(stored);
  topic.slug = slug;
  if (typeof topic.title !== "string" || !topic.title.trim()) topic.title = slug;
  omitNull(topic, ["projectId", "scope", "learner", "brief", "starters", "sources", "course"]);
  if (topic.course && typeof topic.course === "object") {
    const course = asRecord(topic.course);
    omitNull(course, ["id", "teacher", "no", "duration", "video"]);
    if (typeof course.name === "string" && (typeof course.id !== "string" || !course.id.trim())) course.id = course.name;
    topic.course = course;
  }
  return topicSchema.parse(topic);
}

function normalizeBlocks(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map(block => {
    const record = asRecord(block);
    omitNull(record, ["md", "title", "alt", "kind", "svg", "path", "name", "note", "kept"]);
    return record;
  });
}

function loadAnswer(value: unknown, filename: string): Answer | null {
  const answer = asRecord(value);
  if (typeof answer.q !== "string") return null;
  answer.id ??= filename.slice(0, -5);
  answer.at ??= "";
  answer.blocks = normalizeBlocks(answer.blocks ?? []);
  omitNull(answer, ["thread", "interrupted", "anchor", "retell", "lesson", "extra"]);
  if (Array.isArray(answer.extra)) {
    answer.extra = answer.extra.map(entry => {
      const record = asRecord(entry);
      omitNull(record, ["blocks"]);
      if (record.blocks !== undefined) record.blocks = normalizeBlocks(record.blocks);
      return record;
    });
  }
  const parsed = answerSchema.safeParse(answer);
  if (!parsed.success) {
    console.warn(`Ignoring invalid Vibe Learning answer ${filename}`, parsed.error.issues);
    return null;
  }
  return parsed.data;
}

async function topics(root: string) {
  const records: { topic: Topic; dir: string }[] = [];
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory() || !SLUG.test(entry.name)) continue;
    try {
      const dir = await directory(root, [entry.name]);
      records.push({ topic: await loadTopic(dir, entry.name), dir });
    } catch (error) {
      if (!missing(error)) console.warn(`Unable to read Vibe Learning topic ${entry.name}`, error);
    }
  }
  return records;
}

async function answerRecords(dir: string) {
  const records: { answer: Answer; filename: string }[] = [];
  try {
    const qaDir = await directory(dir, ["data", "qa"]);
    for (const entry of await readdir(qaDir, { withFileTypes: true })) {
      if (!entry.isFile() || !ANSWER_FILE.test(entry.name)) continue;
      try {
        const answer = loadAnswer(await readJson(path.join(qaDir, entry.name)), entry.name);
        if (answer) records.push({ answer, filename: entry.name });
      } catch (error) {
        if (!missing(error)) console.warn(`Unable to read Vibe Learning answer ${entry.name}`, error);
      }
    }
  } catch (error) {
    if (!missing(error)) throw error;
  }
  return records;
}

async function openRecord(topic: Topic, dir: string) {
  const records = await answerRecords(dir);
  records.sort((a, b) => a.answer.at.localeCompare(b.answer.at) || a.filename.localeCompare(b.filename));
  return { topic, answers: records.map(record => record.answer), directory: dir };
}

async function learner(root: string): Promise<string> {
  try {
    const value = asRecord(await readJson(path.join(root, "profile.json"))).learner;
    if (typeof value === "string" && value.trim()) return value.trim();
  } catch (error) {
    if (!missing(error)) console.warn("Unable to read Vibe Learning learner profile", error);
  }
  return DEFAULT_LEARNER;
}

const setup: PluginDesktopNativeSetup = async (ctx) => {
  await mkdir(ctx.desktop.dataDirectory, { recursive: true, mode: 0o700 });
  const root = await realpath(ctx.desktop.dataDirectory);
  ctx.signal.throwIfAborted();

  // Serialize mutations so the project-id lookup and creation share one critical section.
  let mutations = Promise.resolve();
  function mutate<T>(operation: () => Promise<T>): Promise<T> {
    const result = mutations.then(() => {
      ctx.signal.throwIfAborted();
      return operation();
    });
    mutations = result.then(() => undefined, () => undefined);
    return result;
  }
  ctx.desktop.beforeStop(() => mutations);

  async function record(slug: string) {
    const dir = await directory(root, [slug]);
    return { topic: await loadTopic(dir, slug), dir };
  }

  ctx.handle(listHistory, async () => {
    const summaries: TopicSummary[] = [];
    for (const { topic, dir } of await topics(root)) {
      const records = await answerRecords(dir);
      const retold = new Set(records.flatMap(({ answer }) => answer.retell && answer.thread ? [answer.thread] : []));
      let latest = "";
      let count = 0;
      for (const { answer } of records) {
        if (answer.at.localeCompare(latest) > 0) latest = answer.at;
        if (!answer.lesson && (!answer.thread || !retold.has(answer.thread))) count++;
      }
      summaries.push({ ...topic, directory: dir, count, at: latest || (typeof topic.createdAt === "string" ? topic.createdAt : "") });
    }
    return summaries.sort((a, b) => b.at.localeCompare(a.at) || a.slug.localeCompare(b.slug));
  });

  ctx.handle(openTopic, async input => {
    if ("slug" in input) {
      const { topic, dir } = await record(input.slug);
      return openRecord(topic, dir);
    }
    const { topic, dir } = await mutate(async () => {
      const existing = (await topics(root)).find(({ topic }) => topic.projectId === input.projectId);
      if (existing) return existing;
      const slug = `project-${randomUUID()}`;
      const topic: Topic = {
        schema: 2, slug, projectId: input.projectId, title: input.title,
        scope: "", learner: await learner(root), brief: "", sources: [], starters: [],
        createdAt: new Date().toISOString(),
      };
      const dir = path.join(root, slug);
      await mkdir(dir, { mode: 0o700 });
      await directory(dir, ["files"], true);
      await atomicWrite(path.join(dir, "topic.json"), jsonText(topic));
      return { topic, dir };
    });
    return openRecord(topic, dir);
  });

  ctx.handle(saveAnswer, ({ slug, answer }) => mutate(async () => {
    const { dir } = await record(slug);
    const text = jsonText(answer);
    const notes = [...answer.blocks, ...(answer.extra?.flatMap(entry => entry.blocks ?? []) ?? [])]
      .filter(block => block.t === "file")
      .map(block => {
        if (typeof block.name !== "string" || !/\.md$/i.test(block.name) ||
            typeof block.md !== "string" || Buffer.byteLength(block.md) > MAX_NOTE) {
          throw new Error("只支持保存大小不超过 512 KiB 的 Markdown 学习资料");
        }
        const parts = segments(block.name);
        const name = parts.pop()!;
        return { parts, name, text: block.md };
      });
    const records = await answerRecords(dir);
    const existing = records.find(record => record.answer.id === answer.id);
    const filename = existing?.filename ?? `${answer.id}.json`;
    if (!existing && records.some(record => record.filename === filename)) {
      throw new Error("已有其他学习记录使用此文件名");
    }
    const qaDir = await directory(dir, ["data", "qa"], true);
    const files = [];
    for (const note of notes) {
      const parent = await directory(dir, ["files", ...note.parts], true);
      files.push({ file: path.join(parent, note.name), text: note.text });
    }
    for (const note of files) await atomicWrite(note.file, note.text);
    await atomicWrite(path.join(qaDir, filename), text);
    return null;
  }));

  ctx.handle(archiveTopic, ({ slug }) => mutate(async () => {
    const { dir } = await record(slug);
    const archived = await directory(root, ["_deleted"], true);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await rename(dir, path.join(archived, `${stamp}-${randomUUID()}-${slug}`));
    return null;
  }));

  ctx.handle(readAsset, async ({ slug, kind, name }) => {
    const { dir } = await record(slug);
    const parts = segments(name);
    const basename = parts.pop()!;
    if (kind === "notes") {
      const parent = await directory(dir, ["files", ...parts]);
      return (await readBounded(path.join(parent, basename), MAX_NOTE)).toString("utf8");
    }
    const mime = IMAGE_TYPES[path.extname(basename).toLowerCase()];
    if (!mime || parts.length > 0) throw new Error("无效的学习截图名称");
    const media = await directory(dir, ["media"]);
    const bytes = await readBounded(path.join(media, basename), MAX_IMAGE);
    return `data:${mime};base64,${bytes.toString("base64")}`;
  });

  ctx.handle(showVideo, async ({ slug }) => {
    const { topic } = await record(slug);
    const video = topic.course?.video;
    // Imported courses can reference a file outside plugin storage; only use the saved path.
    if (!video || !path.isAbsolute(video) || !VIDEO.test(video)) throw new Error("没有可打开的本地课程视频");
    if (process.platform === "win32" && !/^[A-Za-z]:[\\/]/.test(video)) throw new Error("没有可打开的本地课程视频");
    const resolved = await realpath(video);
    if (!VIDEO.test(resolved) || !(await stat(resolved)).isFile()) throw new Error("本地课程视频无效");
    const error = await shell.openPath(resolved);
    if (error) throw new Error(error);
    return null;
  });

  ctx.handle(openSource, async url => {
    const source = new URL(url);
    if (source.protocol !== "https:" && source.protocol !== "http:") throw new Error("只支持 HTTP 或 HTTPS 来源");
    await shell.openExternal(source.href);
    return null;
  });
};

export default setup;
