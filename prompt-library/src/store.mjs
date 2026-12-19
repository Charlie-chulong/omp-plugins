import { applyChange, LibrarySchema, seedLibrary } from './domain.mjs';

const file = 'prompts.json';
const recovery = '提示词库文件损坏，原文件未修改。请先下载原文件，再修复或恢复备份。';

export function createPromptStore(native) {
  let tail = Promise.resolve();
  const exclusive = (operation) => {
    const result = tail.then(operation);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };

  const readText = async () => {
    try {
      return await native.invoke('files.readText', { path: file });
    } catch (cause) {
      throw new Error('无法读取提示词库原文件，请检查文件是否存在及是否可读。', { cause });
    }
  };

  const readCurrent = async () => {
    let entries;
    try {
      entries = await native.invoke('files.list', { path: '.' });
    } catch (cause) {
      throw new Error('无法打开提示词库目录，请检查本机文件权限。', { cause });
    }
    if (!entries.some((name) => name.toLowerCase() === file)) return null;
    const raw = await readText();
    let value;
    try {
      value = JSON.parse(raw.replace(/^\uFEFF/u, ''));
    } catch (cause) {
      throw new Error(recovery, { cause });
    }
    const parsed = LibrarySchema.safeParse(value);
    if (!parsed.success) throw new Error(`${recovery} ${parsed.error.issues[0].message}`);
    return parsed.data;
  };

  const write = async (library) => {
    try {
      await native.invoke('files.writeText', { path: file, text: `${JSON.stringify(library, null, 2)}\n` });
    } catch (cause) {
      throw new Error('无法保存提示词库，请检查本机文件权限和可用空间。', { cause });
    }
  };

  return {
    get: () => exclusive(async () => {
      const current = await readCurrent();
      if (current) return current;
      const library = seedLibrary(new Date().toISOString());
      await write(library);
      return library;
    }),
    change: (action) => exclusive(async () => {
      const current = await readCurrent();
      const now = new Date().toISOString();
      const library = current ?? seedLibrary(now);
      const result = applyChange(library, action, now, () => crypto.randomUUID());
      if (current !== result.library) await write(result.library);
      return result;
    }),
    readOriginal: () => exclusive(readText),
  };
}
