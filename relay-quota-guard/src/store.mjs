import {
  LedgerSchema, authorizeBridge, createLedger, exportCsv, mutateLedger,
  recordSoftUsage, recoverLedger, settleBridge,
} from './domain.mjs';

const file = 'quota-ledger.json';
const recovery = '配额账本损坏，原文件未修改。请先下载原文件，再修复或恢复备份。';

export function createQuotaStore(native, now = () => new Date().toISOString()) {
  let tail = Promise.resolve();
  let initialized = false;
  const exclusive = (operation) => {
    const result = tail.then(operation);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };

  async function readText() {
    try {
      return await native.invoke('files.readText', { path: file });
    } catch (cause) {
      throw new Error('无法读取配额账本原文件，请检查文件是否存在及是否可读。', { cause });
    }
  }

  async function readCurrent() {
    let entries;
    try {
      entries = await native.invoke('files.list', { path: '.' });
    } catch (cause) {
      throw new Error('无法打开配额账本目录，请检查本机文件权限。', { cause });
    }
    if (!entries.some((name) => name.toLowerCase() === file)) {
      if (initialized) throw new Error('配额账本丢失，已暂停中转。请先恢复原文件。');
      return null;
    }
    const raw = await readText();
    try {
      return LedgerSchema.parse(JSON.parse(raw.replace(/^\uFEFF/u, '')));
    } catch (cause) {
      throw new Error(recovery, { cause });
    }
  }

  async function write(ledger) {
    const checked = LedgerSchema.parse(ledger);
    try {
      await native.invoke('files.writeText', { path: file, text: `${JSON.stringify(checked)}\n` });
    } catch (cause) {
      throw new Error('无法保存配额账本，请检查本机文件权限和可用空间。', { cause });
    }
  }

  // Read, check every outstanding reservation, mutate and persist under one lock.
  const transaction = (operation, changed = () => false) => exclusive(async () => {
    const current = await readCurrent();
    const ledger = current ?? createLedger();
    const at = now();
    const recovered = !initialized && recoverLedger(ledger, at);
    const result = operation(ledger, at);
    if (!current || recovered || changed(result)) await write(result.ledger ?? ledger);
    initialized = true;
    return result;
  });

  return {
    get: () => transaction((ledger, serverNow) => ({ ledger, serverNow })),
    mutate: (action) => transaction((ledger, at) => ({ ledger: mutateLedger(ledger, action, at) }), () => true),
    authorize: (input) => transaction((ledger, at) => authorizeBridge(ledger, input, at), (r) => !r.allowed || r.reservationId),
    settle: (input) => transaction((ledger, at) => settleBridge(ledger, input, at), (r) => r.settled),
    recordSoft: (input) => transaction((ledger, at) => recordSoftUsage(ledger, input, at), (r) => r.recorded),
    exportCsv: ({ serverId }) => transaction((ledger, at) => exportCsv(ledger, serverId, at)),
    readOriginal: () => exclusive(readText),
  };
}
