import {
  authorizeBridgeRpc, exportCsvRpc, getGuardState, mutateGuardPolicy,
  readOriginalRpc, recordSoftUsageRpc, settleBridgeRpc,
} from './rpc.mjs';
import { createQuotaStore } from './store.mjs';

export default async function setup(ctx) {
  const store = createQuotaStore(ctx.native);
  ctx.handle(getGuardState, store.get);
  ctx.handle(mutateGuardPolicy, store.mutate);
  ctx.handle(authorizeBridgeRpc, store.authorize);
  ctx.handle(settleBridgeRpc, store.settle);
  ctx.handle(recordSoftUsageRpc, store.recordSoft);
  ctx.handle(exportCsvRpc, store.exportCsv);
  ctx.handle(readOriginalRpc, store.readOriginal);
  try {
    await store.get();
  } catch (error) {
    // Keep read-original registered for recovery. Normal RPCs repeat the guarded read.
    console.warn(error.message);
  }
}
