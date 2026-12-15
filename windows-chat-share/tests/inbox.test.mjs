import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PLUGIN_FILE_ATTACHMENT_CHUNK_BYTES as chunkSize } from '@omp-desktop/plugin/server';
import { createInbox } from '../src/inbox.mjs';

async function fixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'omp 聊天分享 '));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = path.join(directory, 'inbox');
  await mkdir(root);
  const inbox = createInbox(directory);
  const signal = new AbortController().signal;
  return { directory, root, inbox, signal };
}

test('a published receipt keeps the exact binary bytes and Unicode filename; an unfinished one is invisible', async (t) => {
  const { inbox, root, signal } = await fixture(t);
  const id = randomUUID();
  const blob = Buffer.alloc(chunkSize + 7, 0xa8);
  Buffer.from([0x50, 0x4b, 0x03, 0x04]).copy(blob);
  const partial = path.join(root, `${id}.partial`);
  await mkdir(partial);
  await writeFile(path.join(partial, 'archive.zip'), blob);
  await writeFile(path.join(partial, 'name.txt'), '工单复盘.ZIP');
  assert.deepEqual(await inbox.search('', signal), []);
  await rename(partial, path.join(root, id));
  const [item] = await inbox.search('工单', signal);
  assert.equal(item.fileName, '工单复盘.ZIP');
  assert.deepEqual(await inbox.search('未匹配', signal), []);
  const chunks = await Promise.all([0, chunkSize].map(offset => inbox.read({ id, offset, size: item.size }, signal)));
  assert.deepEqual(Buffer.concat(chunks), blob);
  await writeFile(path.join(root, id, 'archive.zip'), blob.subarray(0, -1));
  await assert.rejects(inbox.read({ id, offset: chunkSize, size: item.size }, signal), /不可读取/);
});

test('only committed directories under the real inbox can be listed or read', async (t) => {
  const { directory, root, inbox, signal } = await fixture(t);
  const id = randomUUID();
  const foreign = path.join(directory, 'unshared');
  const blob = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0]);
  await mkdir(foreign);
  await writeFile(path.join(foreign, 'archive.zip'), blob);
  await writeFile(path.join(foreign, 'name.txt'), '未分享.zip');
  await symlink(foreign, path.join(root, id), process.platform === 'win32' ? 'junction' : 'dir');
  assert.deepEqual(await inbox.search('', signal), []);
  for (const receipt of [id, '../unshared']) {
    await assert.rejects(inbox.read({ id: receipt, offset: 0, size: blob.length }, signal), /不可读取/);
  }
});
