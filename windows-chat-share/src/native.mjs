import { randomUUID } from 'node:crypto';
import { lstat, mkdir, realpath, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import { createInbox } from './inbox.mjs';
import { search, readFile } from './rpc.mjs';

async function removePermit(file) {
  try { await unlink(file); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function enableReceiver(ctx, directory) {
  const receiver = path.join(directory, 'receiver');
  let receiverInfo;
  try { receiverInfo = await lstat(receiver); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  if (!receiverInfo.isDirectory() || path.relative(receiver, await realpath(receiver)) !== '') {
    throw new Error('聊天分享接收器目录不可用。');
  }
  const marker = path.join(receiver, 'enabled.txt');
  const deactivate = () => removePermit(marker);
  ctx.desktop.beforeStop(deactivate);
  ctx.own(deactivate);
  const profile = await realpath(app.getPath('userData'));
  const exe = await realpath(process.execPath);
  ctx.signal.throwIfAborted();
  const pending = path.join(receiver, `${randomUUID()}.partial`);
  try {
    await writeFile(pending, `${exe}\n${profile}\n`, { flag: 'wx' });
    ctx.signal.throwIfAborted();
    await rename(pending, marker);
    if (ctx.signal.aborted) await deactivate();
  } finally {
    await removePermit(pending);
  }
}

export default async function setup(ctx) {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('聊天分享接收器只支持 Windows x64。');
  await mkdir(ctx.desktop.dataDirectory, { recursive: true });
  const directory = await realpath(ctx.desktop.dataDirectory);
  const inbox = createInbox(directory);
  ctx.handle(search, async ({ query }) => ({ items: await inbox.search(query, ctx.signal) }));
  ctx.handle(readFile, async (input) => ({ data: (await inbox.read(input, ctx.signal)).toString('base64') }));
  await enableReceiver(ctx, directory);
}
