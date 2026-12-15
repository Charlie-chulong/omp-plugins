import { lstat, open, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { PLUGIN_FILE_ATTACHMENT_CHUNK_BYTES as chunkSize } from '@omp-desktop/plugin/server';

const archiveId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const zipHeader = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const maxSize = 50 * 1024 * 1024;
const maxResults = 50;
const invalidEntry = '这份聊天记录不可读取。请检查原件或重新分享。';
class InboxEntryError extends Error {
  constructor() { super(invalidEntry); }
}

function sameFile(a, b) {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs;
}

async function ordinary(p, directory) {
  const info = await lstat(p);
  if (!(directory ? info.isDirectory() : info.isFile()) || path.relative(p, await realpath(p)) !== '') throw new InboxEntryError();
  return info;
}

async function readExactly(file, bytes, position) {
  for (let cursor = 0; cursor < bytes.length;) {
    const { bytesRead } = await file.read(bytes, cursor, bytes.length - cursor, position + cursor);
    if (bytesRead === 0) throw new InboxEntryError();
    cursor += bytesRead;
  }
}

async function readOpened(p, info, length, offset) {
  const file = await open(p, 'r');
  try {
    const opened = await file.stat();
    if (!opened.isFile() || !sameFile(opened, info)) throw new InboxEntryError();
    const bytes = Buffer.allocUnsafe(length);
    await readExactly(file, bytes, offset);
    if (!sameFile(await file.stat(), opened)) throw new InboxEntryError();
    return bytes;
  } finally {
    await file.close();
  }
}

export function createInbox(directory) {
  async function record(root, id) {
    const folder = path.join(root, id);
    await ordinary(folder, true);
    const archive = path.join(folder, 'archive.zip');
    const info = await ordinary(archive, false);
    if (info.size < zipHeader.length || info.size > maxSize) throw new InboxEntryError();
    return { folder, archive, info };
  }

  return {
    async search(query, signal) {
      const root = path.join(await realpath(directory), 'inbox');
      try { await ordinary(root, true); }
      catch (error) { if (error.code === 'ENOENT') return []; throw error; }
      const ids = await readdir(root, { withFileTypes: true });
      const filter = query.trim().toLowerCase();
      const items = [];
      for (const entry of ids) {
        signal.throwIfAborted();
        if (!entry.isDirectory() || !archiveId.test(entry.name)) continue;
        try {
          const { folder, info } = await record(root, entry.name);
          const namePath = path.join(folder, 'name.txt');
          const nameInfo = await ordinary(namePath, false);
          if (nameInfo.size < 1 || nameInfo.size > 1020) continue;
          const name = new TextDecoder('utf-8', { fatal: true }).decode(await readOpened(namePath, nameInfo, nameInfo.size, 0));
          if (!/^[^\\/:*?"<>|\u0000-\u001f\u007f-\u009f]+\.zip$/iu.test(name) || !name.toLowerCase().includes(filter)) continue;
          items.push({
            date: info.mtimeMs,
            item: {
              kind: 'file', id: entry.name, title: name, fileName: name, mimeType: 'application/zip', size: info.size,
              identifier: new Date(info.mtimeMs).toLocaleString(), subtitle: `${(info.size / 1024 / 1024).toFixed(2)} MiB`,
            },
          });
        } catch (error) {
          // A removed or unreadable item cannot prevent other receipts from being listed.
          if (!(error instanceof InboxEntryError) && error.code !== 'ENOENT' && error.code !== 'ERR_ENCODING_INVALID_ENCODED_DATA') throw error;
        }
      }
      return items.sort((a, b) => b.date - a.date || a.item.id.localeCompare(b.item.id)).slice(0, maxResults).map(({ item }) => item);
    },
    async read({ id, offset, size }, signal) {
      if (!archiveId.test(id) || offset >= size || offset % chunkSize !== 0) throw new InboxEntryError();
      signal.throwIfAborted();
      const root = path.join(await realpath(directory), 'inbox');
      try {
        await ordinary(root, true);
        const { archive, info } = await record(root, id);
        if (info.size !== size) throw new InboxEntryError();
        const bytes = await readOpened(archive, info, Math.min(chunkSize, size - offset), offset);
        if (offset === 0 && !bytes.subarray(0, zipHeader.length).equals(zipHeader)) throw new InboxEntryError();
        signal.throwIfAborted();
        return bytes;
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof InboxEntryError) throw error;
        if (error.code === 'ENOENT' || error.code === 'EACCES' || error.code === 'EPERM') throw new InboxEntryError();
        throw error;
      }
    },
  };
}
