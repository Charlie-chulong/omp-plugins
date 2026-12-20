import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createRequire } from 'node:module';
import path from 'node:path';
import { runInThisContext } from 'node:vm';
import { build } from 'esbuild';

async function loadBridge(sourceRoot, directory, renderer) {
  const outfile = path.join(directory, 'bridge.cjs');
  await build({
    absWorkingDir: sourceRoot, bundle: true, platform: 'node', format: 'cjs', outfile,
    stdin: { resolveDir: sourceRoot, contents: `
      export { LocalModelBridgeController } from './packages/app/src/runtime/local-model-bridge.ts';
      export { LocalModelBridgePolicyRegistry } from './packages/app/src/runtime/local-model-bridge-policy.ts';
      export { LocalModelBridge } from './packages/server/src/server/local-model-bridge.ts';
    ` },
  });
  return renderer(outfile);
}

const serverId = 'bridge-verify';
const label = '远程测试主机';
const modelId = 'example/allowed';
const catalog = [
  { provider: 'example', id: 'allowed', api: 'openai-responses', input: ['text', 'image'],
    thinking: { efforts: ['low', 'high', 'max'], defaultLevel: 'high' }, maxTokens: 8192,
    serviceTiers: ['fast', 'ultrafast'], cost: { input: 2, output: 8, cacheRead: 1, cacheWrite: 2 } },
  { provider: 'example', id: 'private', api: 'openai-responses' },
];
const body = {
  modelId, stream: true, context: { messages: [{ role: 'user', content: '长上下文'.repeat(4000) }] },
  options: { serviceTier: 'ultrafast', reasoning: 'high', maxTokens: 8192 },
};

function post(config, model, signal = AbortSignal.timeout(5000)) {
  return fetch(`${config.baseUrl}/v1/pi/stream`, {
    method: 'POST', signal, body: JSON.stringify({ ...body, modelId: model }),
    headers: { authorization: `Bearer ${config.token}`, 'content-type': 'application/json' },
  });
}

async function denied(config, model, type, message) {
  const response = await post(config, model);
  assert.equal(response.status, 403);
  assert.match(response.headers.get('content-type'), /^application\/json/);
  const { error } = await response.json();
  assert.equal(error.type, type);
  assert.match(error.message, message);
  console.log(`HTTP ${response.status} ${type}：${error.message}`);
}

export async function verifyBridge({ sourceRoot, directory, installed, clientBundle, installation, worker }) {
  // The packaged SDK includes the compiler and Worker, but React lives in the
  // bundled renderer. Resolve the host API and UI peers from the app checkout.
  const renderer = createRequire(path.join(sourceRoot, 'packages/app/package.json'));
  const { LocalModelBridgeController, LocalModelBridgePolicyRegistry, LocalModelBridge } =
    await loadBridge(sourceRoot, directory, renderer);
  const { createActivationScope, callPluginRpc } = renderer('@omp-desktop/plugin/host');
  console.log(`跨仓桥接源码：${sourceRoot}`);
  const scope = createActivationScope(installation.generation);
  const invoke = (name, input) => worker.invoke(name, input, installation.generation);
  await invoke('relay-quota-guard.mutate', { type: 'updateSettings', patch: { defaultProtectNewHosts: true } });
  await invoke('relay-quota-guard.mutate', { type: 'upsertHost', serverId, patch: {
    protected: true, modelMode: 'allowlist', allowedModels: [modelId], maxThinkingEffort: 'low',
    allowFastMode: false, allowImageInput: false, maxOutputTokensPerRequest: 256,
  } });

  const storage = new Map();
  const registry = new LocalModelBridgePolicyRegistry({
    getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value),
  });
  const controller = new LocalModelBridgeController(registry);
  const events = new EventEmitter();
  const next = async name => {
    const [value] = await once(events, name, { signal: AbortSignal.timeout(5000) });
    return value;
  };
  const subscribe = name => listener => {
    events.on(name, listener);
    return () => events.off(name, listener);
  };
  const requests = [];
  const cancellations = [];
  // A controlled local source accepts the request but never sends a first frame.
  const source = { generation: '1', client: {
    subscribe: subscribe('local'), openLocalModelSource: async () => ({ models: catalog }),
    closeLocalModelSource: async () => events.emit('closed'),
    requestLocalModel(id, request) {
      requests.push({ id, request });
      events.emit('dispatched');
    },
    cancelLocalModel: id => cancellations.push(id),
  } };
  const daemon = new LocalModelBridge();
  // A conforming daemon rejects off-catalog IDs locally (400). A hostile peer can
  // keep its old catalog and send the request anyway. Exercise both HTTP listeners.
  const stale = new LocalModelBridge();
  const attachments = [];
  const forward = event => {
    events.emit('remote', { ...event, type: `local_model_${event.type}` });
    if (event.type === 'cancel') events.emit('cancelled');
  };
  const remote = { generation: '1', client: {
    subscribe: subscribe('remote'),
    attachLocalModels(models) {
      attachments.push(models);
      return daemon.attach(serverId, models, forward);
    },
    sendLocalModelFrame(id, frame) {
      daemon.receive(serverId, id, frame);
      stale.receive(serverId, id, frame);
    },
  } };
  let holdAdmission = false;
  async function rpc(contract, input) {
    const result = await callPluginRpc(contract, invoke, input);
    if (holdAdmission && contract.name === 'relay-quota-guard.authorize' && result.allowed) {
      // Hold the real reservation until the controller observes the HTTP abort.
      const cancelled = next('cancelled');
      events.emit('reserved');
      await cancelled;
    }
    if (contract.name === 'relay-quota-guard.settle') events.emit('settled', result);
    return result;
  }
  async function cancelAt(config, stage) {
    holdAdmission = stage === 'reserved';
    const reached = next(stage);
    const abort = new AbortController();
    const pending = post(config, modelId, abort.signal).catch(error => error);
    await reached;
    const { ledger: before } = await invoke('relay-quota-guard.get-state', {});
    const reservations = Object.values(before.reservations);
    assert.equal(reservations.length, 1);
    const settled = next('settled');
    abort.abort();
    assert.equal((await pending).name, 'AbortError');
    const { ledger } = await settled;
    assert.deepEqual(ledger.reservations, {});
    assert.equal(ledger.audit[0].requestId, reservations[0].requestId);
    return { audit: ledger.audit[0], total: ledger.hosts[serverId].total, estimate: reservations[0].estimatedInputTokens };
  }

  const contributions = [];
  const collect = (...args) => contributions.push(args);
  const unsubscribe = controller.subscribe(() => {
    const status = controller.getStatus(serverId);
    if (status.status !== 'connecting') events.emit('status', status);
  });
  try {
    controller.setProfile(serverId, { serverId, label, modelSource: 'local' });
    controller.reconcile(source, new Map());
    const initialized = next('protected');
    const setup = runInThisContext(clientBundle)(name =>
      name === '@omp-desktop/plugin/server' ? installed(name) : renderer(name)).default;
    const context = {
      mode: 'active', installation, signal: scope.signal, own: scope.own, rpc,
      omp: { hostId: 'local' }, hosts: { list: () => [{ id: serverId, label, online: true }] },
      addSettingsPage: collect, addSurface: collect, addSidebarItem: collect,
      addWorkspacePanel: collect, addCommandCenterItem: collect,
      localModelBridge: {
        registerPolicy: policy => registry.registerPolicy(policy, scope.signal),
        subscribe: controller.subscribe, getLocalCatalog: () => controller.getLocalCatalog(),
        listHosts: () => [{ serverId, label, online: true, modelSource: 'local' }],
        async setProtectionState(patch) {
          const state = registry.setProtectionState(patch);
          events.emit('protected', state);
          return state;
        },
      },
    };
    await setup(context);
    const surface = contributions.find(([id]) => id === installation.packageId)[1];
    const { store } = surface({}).props;
    assert((await initialized).protectedServerIds.includes(serverId));
    controller.reconcile(source, new Map([[serverId, remote]]));
    const ready = await next('status');
    assert.equal(ready.status, 'ready', ready.error);
    const config = await daemon.getLaunchConfig();
    assert.deepEqual(attachments, [[{
      provider: 'example', id: 'allowed', api: 'openai-responses', input: ['text'],
      thinking: { efforts: ['low'], defaultLevel: 'low' }, maxTokens: 256, cost: catalog[0].cost,
    }]]);
    assert.deepEqual(config.models, attachments[0]);
    console.log('受保护主机目录：仅白名单模型，无 serviceTiers 和图片，思考仅 low，maxTokens=256。');
    await stale.attach(serverId, catalog, forward);
    const attacker = await stale.getLaunchConfig();
    await denied(attacker, 'example/private', 'relay_model_denied', /不允许使用模型/);
    assert.equal(requests.length, 0);

    const before = await cancelAt(config, 'reserved');
    assert.equal(before.audit.outcome, 'cancelled_before_dispatch');
    assert.equal(before.total.requests, 0);
    assert.equal(before.total.totalTokens, 0);
    assert.equal(before.total.costUsd, 0);
    assert.equal(requests.length, 0);
    const after = await cancelAt(config, 'dispatched');
    assert.equal(requests.length, 1);
    assert.deepEqual(cancellations, [requests[0].id]);
    assert.deepEqual(requests[0].request.options, { reasoning: 'low', maxTokens: 256 });
    assert.equal(after.audit.outcome, 'aborted_after_dispatch');
    assert.equal(after.audit.conservativeFallback, true);
    assert.equal(after.total.requests, 1);
    assert(after.estimate > 0);
    assert.equal(after.total.inputTokens, after.estimate);
    assert.equal(after.total.totalTokens, after.estimate);
    assert.equal(after.total.costUsd, after.estimate * catalog[0].cost.input / 1e6);
    console.log(`HTTP 取消：${before.audit.outcome} 0 USD；首帧前 ${after.audit.outcome} ${after.estimate} 输入 Token / ${after.total.costUsd} USD。`);

    async function changeCatalog(action) {
      const refreshed = next('status');
      await store.change(action);
      const status = await refreshed;
      assert.equal(status.status, 'ready', status.error);
      return (await daemon.getLaunchConfig()).models;
    }
    const exempt = { type: 'upsertHost', serverId, patch: { protected: false } };
    const remove = { type: 'removeHost', serverId };
    assert.deepEqual(await changeCatalog(exempt), catalog);
    const defaults = await changeCatalog(remove);
    assert.equal(defaults[0].serviceTiers, undefined);
    assert.deepEqual(defaults.map(model => model.id), ['allowed', 'private']);
    assert.deepEqual(await changeCatalog(exempt), catalog);
    assert.deepEqual(await changeCatalog(remove), defaults);
    console.log('默认保护：显式豁免立即恢复完整远端目录，移除记录立即恢复默认限制。');

    const stopping = scope.dispose();
    assert.equal(registry.lockState(serverId), 'all');
    const locked = await next('status');
    await stopping;
    assert.equal(locked.status, 'error');
    assert.deepEqual(attachments.at(-1), []);
    assert.deepEqual((await daemon.getLaunchConfig()).models, []);
    const restricted = createActivationScope(installation.generation);
    try {
      const grantedCapabilities = installation.grantedCapabilities.filter(name => name !== 'models.bridge.policy');
      let restrictedStore;
      await setup({
        ...context, installation: { ...installation, grantedCapabilities }, signal: restricted.signal, own: restricted.own,
        hosts: { list: () => [], subscribe: subscribe('hosts') },
        addSurface: (_, render) => { restrictedStore = render({}).props.store; },
      });
      await restrictedStore.refresh();
      assert.equal(restrictedStore.bridge, undefined);
      assert.equal(registry.lockState(serverId), 'all');
      assert.deepEqual((await daemon.getLaunchConfig()).models, []);
      await denied(attacker, modelId, 'local_model_policy_denied', /受控锁定/);
      assert.equal(requests.length, 1);
      console.log('未授予 models.bridge.policy：无法注册策略或解除锁定，旧目录请求被拒绝。');
    } finally {
      await restricted.dispose();
    }
    await denied(attacker, modelId, 'local_model_policy_denied', /受控锁定/);
    assert.equal(requests.length, 1);
    console.log('停用插件立即锁定，已重新挂载空目录，旧目录强发未进入本机推理。');
  } finally {
    unsubscribe();
    controller.reconcile(null, new Map());
    await Promise.all([scope.dispose(), daemon.close(), stale.close()]);
  }
}
