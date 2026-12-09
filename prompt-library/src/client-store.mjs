import { changeLibrary, getLibrary, readOriginal } from './rpc.mjs';

export function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

export function createClientStore(ctx) {
  let snapshot = { library: null, loading: true, error: '' };
  let tail = Promise.resolve();
  let reading = null;
  let disposed = false;
  let invalidated = false;
  const listeners = new Set();
  // Only invalidate another window's snapshot; prompt text never goes through this channel.
  const channel = typeof BroadcastChannel === 'function'
    ? new BroadcastChannel(`omp-desktop.prompt-library.${ctx.installation.id}`) : null;

  function publish(next) {
    if (disposed || ctx.signal.aborted) return;
    snapshot = next;
    for (const listener of listeners) listener();
  }

  function enqueue(run) {
    const pending = tail.then(() => {
      ctx.signal.throwIfAborted();
      return run();
    });
    tail = pending.catch(() => {});
    return pending;
  }

  function refresh() {
    if (reading) return reading;
    reading = enqueue(async () => {
      try {
        const library = await ctx.rpc(getLibrary, {});
        publish({ library, loading: false, error: '' });
      } catch (error) {
        publish({ library: snapshot.library, loading: false, error: errorMessage(error) });
      } finally {
        reading = null;
        if (invalidated) {
          invalidated = false;
          void refresh().catch(() => {});
        }
      }
    });
    return reading;
  }

  const refreshVisible = () => {
    if (listeners.size > 0) void refresh().catch(() => {});
  };
  const viewWindow = typeof window === 'undefined' ? null : window;
  viewWindow?.addEventListener('focus', refreshVisible);
  if (channel) channel.onmessage = () => {
    if (reading) invalidated = true;
    else refreshVisible();
  };

  ctx.own(() => {
    disposed = true;
    viewWindow?.removeEventListener('focus', refreshVisible);
    channel?.close();
    listeners.clear();
  });

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      // Another process can update the file without a client notification.
      refreshVisible();
      return () => listeners.delete(listener);
    },
    refresh,
    async change(action) {
      try {
        return await enqueue(async () => {
          const result = await ctx.rpc(changeLibrary, action);
          if (!disposed && !ctx.signal.aborted) {
            publish({ library: result.library, loading: false, error: '' });
            channel?.postMessage('changed');
          }
          return result;
        });
      } catch (error) {
        // Do not throw away a draft on a rejected edit. Check storage health in the background.
        if (!disposed && !ctx.signal.aborted) void refresh().catch(() => {});
        throw error;
      }
    },
    original: () => ctx.rpc(readOriginal, {}),
  };
}
