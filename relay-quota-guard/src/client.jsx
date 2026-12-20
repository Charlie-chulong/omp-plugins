import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getGuardState, mutateGuardPolicy, authorizeBridgeRpc, settleBridgeRpc, recordSoftUsageRpc, exportCsvRpc, readOriginalRpc } from './rpc.mjs';
import { THINKING_EFFORT_ORDER, filterCatalogForHost, getProtectedServerIds, summarizeHostUsage } from './domain.mjs';
import { createPiNativeSseUsageTracker } from './sse-usage.mjs';
import { styles, themeStyle } from './styles.mjs';
import { Badge, Modal, QuotaBar, Switch, cny, copyText, downloadText, usd } from './ui.jsx';

const ID = 'relay-quota-guard';
const TITLE = '中转额度管家';
const QUICK_TITLE = '中转额度速查';
const KEYWORDS = ['中转', '额度', '配额', '共享', 'quota', 'relay'];
const ICON = 'ShieldCheck';
const PANEL = `${ID}.quick`;
const modelKey = model => `${model.provider}/${model.id}`;
const message = error => error instanceof Error ? error.message : String(error);

function createPolicy(getLedger, subscribe, rpc, report) {
  return {
    id: ID,
    subscribe,
    filterModels({ serverId, hostLabel, models }) {
      const ledger = getLedger();
      return ledger ? filterCatalogForHost(ledger, serverId, hostLabel, models) : [];
    },
    async authorizeRequest({ serverId, hostLabel, requestId, body, advertisedModels }) {
      if (!getLedger()) return { allowed: false, status: 503, errorType: 'quota_unavailable', message: '额度账本尚未就绪。' };
      const catalogCost = advertisedModels.find(model => modelKey(model) === body.modelId)?.cost;
      const result = await rpc(authorizeBridgeRpc, { serverId, hostLabel, requestId, body, catalogCost });
      if (!result.allowed) {
        const { status, errorType, message } = result;
        return { allowed: false, status, errorType, message };
      }
      const { reservationId, estimatedInputTokens, rewrittenBody } = result;
      const decision = { allowed: true, request: rewrittenBody ?? body };
      if (!reservationId) return decision;
      const tracker = createPiNativeSseUsageTracker({ estimatedInputTokens });
      let terminal = false;
      let receivedFrame = false;
      function settle(reason, cancelled = false, wasDispatched = true) {
        if (terminal) return;
        terminal = true;
        const { completed, settlementUsage, errorMessage } = tracker.finish(reason);
        const outcome = cancelled && !wasDispatched ? 'cancelled_before_dispatch'
          : !cancelled && completed ? 'completed' : 'aborted_after_dispatch';
        void rpc(settleBridgeRpc, { reservationId, outcome, usage: settlementUsage, catalogCost,
          errorMessage: errorMessage || (cancelled ? reason : undefined) }).catch(report);
      }
      return {
        ...decision,
        onFrame(frame) {
          if (terminal) return;
          receivedFrame = true;
          if (frame.type === 'chunk') tracker.pushChunk(frame.data);
          if (frame.type === 'error') {
            tracker.markErrorFrame(frame.message);
            settle('error');
          } else if (frame.type === 'end') settle('end');
        },
        onCancel: (reason, info) => settle(reason, true, info ? info.dispatched : receivedFrame),
      };
    },
  };
}

// 旧宿主没有转发前钩子。只观察受控主机的活动会话，不把会话累计用量重复记成单轮费用。
function watchHost(agents, host, rpc, report) {
  const observed = new Map();
  let disposed = false;
  let unwatch;
  function remove(id) {
    const item = observed.get(id);
    observed.delete(id);
    item?.unsubscribe?.();
  }
  async function observe(snapshot) {
    if (disposed) return;
    if (snapshot.archivedAt) return remove(snapshot.id);
    const current = observed.get(snapshot.id);
    if (current) { current.model = snapshot.model; return; }
    if (!snapshot.activeTurn && snapshot.status !== 'running') return;
    const agent = agents.ref(snapshot);
    const item = { model: snapshot.model };
    observed.set(snapshot.id, item);
    const live = () => !disposed && observed.get(snapshot.id) === item;
    async function record(event) {
      if (!live() || event.type !== 'turn_completed' || !event.turnId || event.usage?.scope === 'session') return;
      const usage = event.usage ?? {};
      const result = await rpc(recordSoftUsageRpc, {
        serverId: host.serverId, hostLabel: host.label, agentId: snapshot.id, turnId: event.turnId,
        modelId: item.model || 'unknown', usage: { input: usage.inputTokens ?? 0, output: usage.outputTokens ?? 0,
          cacheRead: usage.cachedInputTokens ?? 0, cacheWrite: usage.cacheWriteTokens ?? 0,
          ...(usage.totalCostUsd == null ? {} : { cost: { total: usage.totalCostUsd } }) },
      });
      if (!live() || !result.shouldStop) return;
      if (result.fallbackModel) {
        try { await agent.setModel(result.fallbackModel); } catch (error) { report(error); }
      }
      if (live()) await agent.stop();
    }
    try {
      const observation = await agent.observe(({ event }) => { void record(event).catch(report); });
      if (!live()) observation.unsubscribe();
      else item.unsubscribe = observation.unsubscribe;
    } catch (error) {
      if (live()) { remove(snapshot.id); report(error); }
    }
  }
  async function start() {
    unwatch = await agents.watch(update => {
      if (update.kind === 'remove') remove(update.agentId);
      else void observe(update.agent).catch(report);
    });
    if (disposed) return unwatch();
    const { entries } = await agents.list();
    for (const { agent } of entries) if (!observed.has(agent.id)) void observe(agent).catch(report);
  }
  void start().catch(report);
  return () => {
    disposed = true;
    unwatch?.();
    for (const id of observed.keys()) remove(id);
  };
}

function createStore(ctx) {
  // 部分宿主会保留 API 对象，直到调用方法时才校验授权。
  const granted = ctx.installation?.grantedCapabilities;
  const bridge = !granted || granted.includes('models.bridge.policy') ? ctx.localModelBridge : undefined;
  const listeners = new Set();
  const policies = new Set();
  const watchers = new Map();
  let snapshot = { ledger: null, hosts: [], catalog: [], loading: true, error: '', syncError: '', clockOffset: 0 };
  let protectionKey;
  let catalogPolicyKey;
  function publish(patch) {
    if (ctx.signal.aborted) return;
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  }
  const report = error => publish({ error: message(error) });
  const subscribe = set => listener => { set.add(listener); return () => set.delete(listener); };

  function syncHosts() {
    if (ctx.signal.aborted) return;
    const { ledger } = snapshot;
    const directory = new Map();
    let localId;
    try { localId = ctx.omp.hostId; } catch { /* 本机守护进程尚未连接。 */ }
    const remote = bridge?.listHosts();
    const remoteIds = remote && !localId ? new Set(remote.map(item => item.serverId)) : null;
    for (const { id, label, online } of ctx.hosts.list()) {
      if (id === localId || (remoteIds && !remoteIds.has(id))) continue;
      directory.set(id, { serverId: id, label, online });
    }
    for (const item of remote ?? []) directory.set(item.serverId, item);
    for (const host of Object.values(ledger?.hosts ?? {})) {
      if (host.serverId !== localId && !directory.has(host.serverId)) {
        directory.set(host.serverId, { serverId: host.serverId, label: host.lastKnownLabel || host.serverId, online: false });
      }
    }
    if (!bridge) {
      const wanted = new Map();
      if (ledger?.settings.softGuardAutoStop) {
        for (const host of directory.values()) {
          if (!host.online || !(ledger.hosts[host.serverId]?.protected ?? ledger.settings.defaultProtectNewHosts)) continue;
          const connection = ctx.hosts.get(host.serverId);
          if (connection) wanted.set(host.serverId, connection);
        }
      }
      for (const [id, watcher] of watchers) {
        if (watcher.connection === wanted.get(id)) continue;
        watcher.stop();
        watchers.delete(id);
      }
      for (const [id, connection] of wanted) {
        if (!watchers.has(id)) watchers.set(id, { connection, stop: watchHost(connection.omp.agents, directory.get(id), rpc, report) });
      }
    }
    const hosts = [...directory.values()];
    if (hosts.length !== snapshot.hosts.length || hosts.some((item, index) => {
      const previous = snapshot.hosts[index];
      return Object.keys(item).some(key => item[key] !== previous[key]) || previous.modelSource !== item.modelSource;
    })) publish({ hosts });
  }

  function syncProtection(ledger) {
    if (!bridge) return;
    const state = { defaultProtectAll: ledger.settings.defaultProtectNewHosts, protectedServerIds: getProtectedServerIds(ledger).sort() };
    const key = JSON.stringify(state);
    if (protectionKey === key) return;
    protectionKey = key;
    void bridge.setProtectionState(state).then(() => {
      if (key === protectionKey && snapshot.syncError) publish({ syncError: '' });
    }).catch(error => {
      if (key !== protectionKey) return;
      protectionKey = undefined;
      publish({ syncError: `宿主保护状态同步失败：${message(error)}` });
    });
  }

  async function rpc(contract, input) {
    const result = await ctx.rpc(contract, input);
    if (ctx.signal.aborted || !result.ledger) return result;
    const { ledger, serverNow } = result;
    publish({ ledger, loading: false, ...(serverNow ? { clockOffset: Date.parse(serverNow) - Date.now(), error: '' } : {}) });
    syncProtection(ledger);
    if (contract === mutateGuardPolicy || contract === getGuardState) {
      syncHosts();
      // 桥接订阅失效会撤销在途授权。只有会改变模型目录的策略才通知桥接。
      const key = JSON.stringify([ledger.settings.defaultProtectNewHosts,
        ...Object.values(ledger.hosts).sort((a, b) => a.serverId.localeCompare(b.serverId)).map(host => [
          host.serverId, host.protected, host.paused, host.modelMode, host.allowedModels, host.blockedModels,
          host.maxThinkingEffort, host.allowFastMode, host.allowImageInput, host.maxOutputTokensPerRequest,
        ])]);
      if (key !== catalogPolicyKey) {
        catalogPolicyKey = key;
        for (const listener of policies) listener();
      }
    }
    return result;
  }
  async function refresh() {
    try { await rpc(getGuardState, {}); } catch (error) { publish({ loading: false, error: message(error) }); }
  }
  async function loadCatalog() {
    if (bridge) publish({ catalog: await bridge.getLocalCatalog() });
  }
  if (bridge) {
    ctx.own(bridge.registerPolicy(createPolicy(() => snapshot.ledger, subscribe(policies), rpc, report)));
    ctx.own(bridge.subscribe(syncHosts));
    void loadCatalog().catch(report);
  } else ctx.own(ctx.hosts.subscribe(syncHosts));
  ctx.own(() => { for (const watcher of watchers.values()) watcher.stop(); watchers.clear(); });
  void refresh();
  return {
    bridge, subscribe: subscribe(listeners), getSnapshot: () => snapshot, refresh, loadCatalog,
    change: action => rpc(mutateGuardPolicy, action),
    original: () => ctx.rpc(readOriginalRpc, {}),
    csv: serverId => ctx.rpc(exportCsvRpc, { serverId }),
    clearError: () => publish({ error: '' }),
  };
}

const priceNames = { input: '输入', output: '输出', cacheRead: '缓存读取', cacheWrite: '缓存写入' };
const quotaNames = {
  dailyRequests: '每日请求数', dailyTokens: '每日 Token', dailyCostUsd: '每日 USD',
  monthlyTokens: '每月 Token', monthlyCostUsd: '每月 USD',
  totalTokens: '包干总 Token', totalCostUsd: '包干基础 USD',
};
const templateNames = { paused: '已暂停', model: '模型未开放', thinking: '思考强度超限', image: '图片输入', quota: '额度不足' };
const outcomeNames = {
  completed: '已结算', denied: '已拦截', reserved: '预占', aborted_after_dispatch: '中途终止',
  cancelled_before_dispatch: '已释放', soft: '软管控', topup: '充值', orphaned: '孤儿预占结算',
};
const splitModels = text => [...new Set(text.split(/[\s,，]+/).filter(Boolean))];

function Rates({ settings, save, close }) {
  return <Modal title="汇率与兜底单价" close={close}>
    <form className="flow" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const unpricedFallback = Object.fromEntries(Object.keys(priceNames).map(key => [key, Number(data.get(key))]));
      save({ usdToCnyRate: Number(data.get('rate')), unpricedFallback });
    }}>
      <label>1 USD 折合人民币（元）<input type="number" name="rate" defaultValue={settings.usdToCnyRate} min="0.000001" step="any" required /></label>
      <p>未知模型兜底单价 · 每百万 Token 美元</p>
      <div className="fields">{Object.entries(priceNames).map(([key, name]) => <label key={key}>{name}
        <input type="number" name={key} defaultValue={settings.unpricedFallback[key]} min="0.000001" step="any" required />
      </label>)}</div>
      <button className="primary">保存计价设置</button>
    </form>
  </Modal>;
}

function HostCard({ item, selected, choose, change, store, run, busy }) {
  const { host, daily, total, quotas } = item.summary;
  const { serverId, label, online, modelSource } = item;
  const patch = values => change({ type: 'upsertHost', serverId, patch: { lastKnownLabel: label, ...values } });
  const effective = { ...quotas, totalCostUsd: quotas.totalCostUsd == null ? null : quotas.totalCostUsd + quotas.extraCostUsd };
  return <article className={`card flow ${selected ? 'selected' : ''}`}>
    <div className="row spread"><button className="link grow" aria-pressed={selected} onClick={choose}>{host.alias || label}</button>
      <Badge tone={online ? 'good' : ''}>{online ? '在线' : '离线'}</Badge></div>
    <small>{host.alias && `${label} · `}{serverId}</small>
    <Switch checked={modelSource === 'local'} disabled={busy || !modelSource}
      onChange={enabled => run(() => store.bridge.setHostModelSource(serverId, enabled ? 'local' : 'remote'))}>共享本机模型</Switch>
    {item.bridgeError && <small role="alert">{item.bridgeError}</small>}
    <div className="row spread">
      <Switch checked={host.protected} disabled={busy} onChange={value => patch({ protected: value })}>受控保护</Switch>
      <Switch checked={host.paused} disabled={busy || !host.protected} onChange={value => patch({ paused: value })}>一键暂停</Switch>
    </div>
    <QuotaBar title="今日" period="daily" usage={daily} quotas={effective} />
    <QuotaBar title="总额度" period="total" usage={total} quotas={effective} />
  </article>;
}

function ModelRules({ policy, update, catalog, reload }) {
  const [search, setSearch] = useState('');
  const key = policy.modelMode === 'blocklist' ? 'blockedModels' : 'allowedModels';
  const rules = policy[key];
  const selected = new Set(rules);
  const groups = useMemo(() => {
    const result = new Map();
    const query = search.trim().toLowerCase();
    for (const model of catalog) {
      if (!`${modelKey(model)} ${model.name ?? ''}`.toLowerCase().includes(query)) continue;
      if (!result.has(model.provider)) result.set(model.provider, []);
      result.get(model.provider).push(model);
    }
    return result;
  }, [catalog, search]);
  function apply(list) {
    update({ [key]: [...new Set(list)], modelMode: key === 'allowedModels' ? 'allowlist' : 'blocklist' });
  }
  return <section className="flow">
    <div className="row spread"><h3>模型白名单</h3>
      <select aria-label="模型访问模式" style={{ width: 'auto' }} value={policy.modelMode} onChange={e => update({ modelMode: e.target.value })}>
        <option value="all">全部开放</option><option value="allowlist">仅允许下列模型</option><option value="blocklist">禁止下列模型</option>
      </select></div>
    <div className="row"><input className="grow" type="search" aria-label="搜索模型" placeholder="搜索提供商、模型名或 ID" value={search} onChange={e => setSearch(e.target.value)} />
      {reload && <button type="button" onClick={reload}>刷新目录</button>}</div>
    <div className="row">
      <button type="button" onClick={() => apply([...rules, ...[...groups.values()].flat().map(modelKey)])}>全选当前可见</button>
      <button type="button" onClick={() => apply([])}>清空</button>
      {key === 'allowedModels' && <button type="button" disabled={!catalog.length}
        onClick={() => apply(catalog.filter(model => /sonnet|haiku|medium/i.test(model.id)).map(modelKey))}>仅选高性价比主力模型</button>}
    </div>
    <div className="scroll">{[...groups].map(([provider, models]) => <details open key={provider}>
      <summary>{provider} · {models.length}</summary>
      <div className="models">{models.map(model => {
        const id = modelKey(model);
        return <label key={id} title={model.name}><input type="checkbox" checked={selected.has(id)}
          onChange={e => apply(e.target.checked ? [...rules, id] : rules.filter(rule => rule !== id))} /> {model.id}</label>;
      })}</div>
    </details>)}
    {!groups.size && <small>{catalog.length ? '没有匹配的模型' : '未获取到本机目录，可手动输入规则。'}</small>}</div>
    <label>规则与通配符 · 每行一条
      <textarea rows={3} placeholder="anthropic/*" value={rules.join('\n')} onChange={e => {
        // 保留换行及输入中的空白，直到提交时再去重。
        update({ [key]: e.target.value.split('\n'), modelMode: key === 'allowedModels' ? 'allowlist' : 'blocklist' });
      }} /></label>
    <small>勾选框显示精确规则，通配符另行生效。{policy.modelMode === 'all' ? '编辑规则将切换到白名单。' : policy.modelMode === 'allowlist' ? '空白名单不开放任何模型。' : '当前勾选的是禁止使用的模型。'}</small>
  </section>;
}

function PolicyEditor({ item, rate, store, catalog, run, busy }) {
  const { host } = item.summary;
  const [draft, setDraft] = useState({});
  const policy = { ...host, ...draft };
  function update(patch) { setDraft(current => ({ ...current, ...patch })); }
  function save(event) {
    event.preventDefault();
    const patch = { ...draft, lastKnownLabel: item.label };
    for (const key of ['allowedModels', 'blockedModels']) if (patch[key]) patch[key] = splitModels(patch[key].join('\n'));
    if (patch.quotas) {
      // 充值包由单独动作管理；不提交表单打开时的旧余额。
      patch.quotas = Object.fromEntries(Object.keys(quotaNames).map(key => [key, patch.quotas[key] === '' ? null : patch.quotas[key]]));
    }
    if (patch.fallbackModel === '') patch.fallbackModel = null;
    run(async () => {
      await store.change({ type: 'upsertHost', serverId: item.serverId, patch });
      setDraft({});
    }, '策略已保存');
  }
  return <form className="card flow" onSubmit={save}>
    <div className="row spread"><h2>主机策略</h2>{!host.protected && <Badge tone="warn">未受控 · 策略暂不生效</Badge>}</div>
    <label>远程主机备注名<input value={policy.alias} placeholder="例如：远程开发机 / 协作设备 A" onChange={e => update({ alias: e.target.value })} /></label>
    <ModelRules policy={policy} update={update} catalog={catalog} reload={store.bridge && (() => run(store.loadCatalog))} />
    <h3>参数锁</h3>
    <div className="fields">
      <label>最高思考强度<select value={policy.maxThinkingEffort} onChange={e => update({ maxThinkingEffort: e.target.value })}>
        <option value="unlimited">不限</option>{THINKING_EFFORT_ORDER.map(level => <option key={level}>{level}</option>)}
      </select></label>
      <label>超限处理<select value={policy.thinkingEnforcement} onChange={e => update({ thinkingEnforcement: e.target.value })}>
        <option value="clamp">自动降档</option><option value="reject">直接拒绝</option>
      </select></label>
      <label>单次最大输出 Token<input type="number" min="1" placeholder="不限" value={policy.maxOutputTokensPerRequest ?? ''}
        onChange={e => update({ maxOutputTokensPerRequest: e.target.value === '' ? null : e.target.valueAsNumber })} /></label>
    </div>
    <Switch checked={policy.allowFastMode} onChange={allowFastMode => update({ allowFastMode })}>允许 Fast / 极速模式（可能消耗 6 倍额度）</Switch>
    <Switch checked={policy.allowImageInput} onChange={allowImageInput => update({ allowImageInput })}>允许图片输入</Switch>
    {!store.bridge && <label>软管控回退模型<input placeholder="提供商/模型 ID" value={policy.fallbackModel ?? ''} onChange={e => update({ fallbackModel: e.target.value })} /></label>}
    <h3>预算上限 · 北京时间</h3>
    <small>留空表示不限，0 表示禁止。充值包另计，不会提高每日或每月限额。</small>
    <div className="fields">{Object.entries(quotaNames).map(([key, name]) => {
      const value = policy.quotas[key] ?? '';
      const money = key.endsWith('Usd');
      return <label key={key}>{name} {money && value !== '' && <small>≈ {cny(value, rate)}</small>}
        <input type="number" min="0" step={money ? 'any' : 1} value={value} placeholder="不限"
          onChange={e => update({ quotas: { ...policy.quotas, [key]: e.target.value === '' ? '' : e.target.valueAsNumber } })} />
      </label>;
    })}</div>
    <details><summary>自定义中文拒绝提示</summary><div className="flow">
      <small>可用变量：{'{host}、{model}、{limit}、{reason}'}</small>
      {Object.entries(templateNames).map(([key, title]) => <label key={key}>{title}
        <textarea rows={2} value={policy.denialTemplates[key] ?? ''} onChange={e => update({ denialTemplates: { ...policy.denialTemplates, [key]: e.target.value } })} />
      </label>)}
    </div></details>
    <div className="row"><button className="primary" disabled={busy}>保存主机策略</button>
      {Object.keys(draft).length > 0 && <button type="button" disabled={busy} onClick={() => setDraft({})}>放弃修改</button>}</div>
  </form>;
}

function Billing({ item, ledger, store, run, confirm, busy }) {
  const { serverId, summary } = item;
  const { host, quotas, activeReservationsCount, activeReservedTokens, activeReservedCostUsd } = summary;
  const rate = ledger.settings.usdToCnyRate;
  const [amount, setAmount] = useState('');
  const byModel = Object.entries(host.byModel).sort((a, b) => b[1].costUsd - a[1].costUsd);
  const audit = ledger.audit.filter(entry => entry.serverId === serverId).slice(0, 80);
  function topUp(amountUsd) {
    confirm(`给「${host.alias || item.label}」追加 ${usd(amountUsd)} 充值包？这只调整账本，不会发生支付。`,
      () => store.change({ type: 'topUpHost', serverId, amountUsd }));
  }
  async function exportBill() {
    const { filename, csv } = await store.csv(serverId);
    downloadText(filename, csv, 'text/csv');
  }
  return <section className="card flow">
    <div className="row spread"><h2>用量与对账</h2><button disabled={busy} onClick={() => run(exportBill)}>导出主机对账单 CSV</button></div>
    <div className="fields">{[['daily', '今日'], ['monthly', '本月'], ['total', '累计']].map(([key, label]) => {
      const usage = summary[key];
      return <div key={key}><small>{label} · {usage.requests} 次</small>
        <h2>{usd(usage.costUsd)} <small>≈ {cny(usage.costUsd, rate)}</small></h2>{usage.totalTokens.toLocaleString()} Token</div>;
    })}</div>
    <p className="notice">活跃预占 {activeReservationsCount} 笔 · {activeReservedTokens.toLocaleString()} Token · {usd(activeReservedCostUsd)}（未计入已结算费用）</p>
    <h3>一键追加充值包 · 已追加 {usd(quotas.extraCostUsd)}</h3>
    {quotas.totalCostUsd == null && <small>包干总金额不限。请先设置并保存包干基础 USD。</small>}
    <form className="row" onSubmit={e => { e.preventDefault(); topUp(Number(amount)); }}>
      {[5, 20].map(value => <button type="button" key={value} disabled={busy || quotas.totalCostUsd == null} onClick={() => topUp(value)}>+${value}</button>)}
      <input className="grow" type="number" min="0.01" step="0.01" required placeholder="自定义 USD" aria-label="自定义充值金额" value={amount} onChange={e => setAmount(e.target.value)} />
      <button disabled={busy || quotas.totalCostUsd == null}>追加充值包</button>
    </form>
    <div className="row">{[['daily', '今日'], ['monthly', '本月'], ['total', '总']].map(([scope, label]) => <button key={scope} disabled={busy || activeReservationsCount > 0}
      onClick={() => confirm(`确认重置「${host.alias || item.label}」的${label}账单？无法撤销，建议先导出 JSON 备份。`,
        () => store.change({ type: 'resetHostUsage', serverId, scope }))}>重置{label}账单</button>)}</div>
    <h3>按模型统计</h3>
    {byModel.length ? <div className="scroll"><table>
      <thead><tr>{['模型', '请求数', '输入', '输出', '缓存读', '缓存写', '总 Token', '金额'].map(title => <th key={title}>{title}</th>)}</tr></thead>
      <tbody>{byModel.map(([id, usage]) => <tr key={id}><td>{id}</td><td>{usage.requests}</td>
        <td>{usage.inputTokens}</td><td>{usage.outputTokens}</td><td>{usage.cacheReadTokens}</td><td>{usage.cacheWriteTokens}</td>
        <td>{usage.totalTokens}</td><td>{usd(usage.costUsd)}</td></tr>)}</tbody>
    </table></div> : <small>暂无已结算用量。</small>}
    <h3>最近请求与拦截 · 北京时间</h3>
    {audit.length ? <div className="scroll"><table>
      <thead><tr>{['时间', '结果', '模型', 'Token', '费用', '详情'].map(title => <th key={title}>{title}</th>)}</tr></thead>
      <tbody>{audit.map((entry, index) => <tr key={`${entry.requestId}-${index}`}>
        <td>{new Date(entry.at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}</td>
        <td><Badge tone={entry.outcome === 'denied' ? 'bad' : ''}>{outcomeNames[entry.outcome] ?? entry.outcome}</Badge></td>
        <td>{entry.modelId}</td><td>{entry.totalTokens}</td><td>{usd(entry.costUsd ?? 0)}</td><td>{entry.message || entry.requestId}</td>
      </tr>)}</tbody>
    </table></div> : <small>暂无审计记录。</small>}
  </section>;
}

function Dashboard({ theme, store, quick, host }) {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const { ledger, loading, error, syncError, hosts, catalog, clockOffset } = state;
  const [selected, setSelected] = useState(host?.id);
  const [modal, setModal] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [clock, setClock] = useState(Date.now);
  const file = useRef(null);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const items = useMemo(() => {
    if (!ledger) return [];
    const now = new Date(Math.max(clock, Date.now()) + clockOffset).toISOString();
    return hosts.map(item => ({ ...item, summary: summarizeHostUsage(ledger, item.serverId, now) }));
  }, [ledger, hosts, clock, clockOffset]);
  const item = items.find(candidate => candidate.serverId === selected) ?? items[0];
  const settings = ledger?.settings;
  async function run(action, success) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await action();
      if (success) setNotice({ text: success });
    } catch (error) { setNotice({ text: message(error), failed: true }); }
    finally { setBusy(false); }
  }
  const change = action => run(() => store.change(action), '已更新');
  const updateSettings = patch => change({ type: 'updateSettings', patch });
  const close = () => setModal(null);
  const confirm = (text, action) => setModal({ text, action });
  function importFile(event) {
    const backup = event.target.files[0];
    event.target.value = '';
    if (!backup) return;
    confirm(`使用「${backup.name}」覆盖全部主机策略、费用和流水？请先停止共享并备份当前账本。`, async () => {
      const ledger = JSON.parse(await backup.text());
      await store.change({ type: 'importLedger', ledger });
    });
  }
  return <div className="rqg" style={themeStyle(theme)}>
    <style>{styles}</style>
    <div className="wrap flow">
      <header className="row spread"><h1>{TITLE}{quick && ' · 速查'}</h1>
        <Badge tone={!store.bridge ? 'warn' : !ledger || syncError ? 'bad' : 'good'}>
          {!store.bridge ? '软管控' : !ledger || syncError ? '硬管控未就绪' : '硬管控已启用'}</Badge></header>
      {!store.bridge && <div className="notice warn" role="alert">未获得本机模型桥接权限。旧宿主只能在会话回合结束后尽力记账、切换模型和停止会话，无法在请求前拦截或保证不超支。请升级宿主并授权 models.bridge.policy。</div>}
      {notice && <div className={`notice feedback row spread ${notice.failed ? 'bad' : 'good'}`} role={notice.failed ? 'alert' : 'status'}>
        <span className="grow">{notice.text}</span><button onClick={() => setNotice(null)}>关闭</button></div>}
      {(error || syncError) && <div className="notice bad flow" role="alert">
        {error && <p>{error}</p>}{syncError && <p>{syncError}</p>}
        <p>如账本损坏，请先导出原始文件，离线修复或用完整备份替换 quota-ledger.json，再重新读取。不要清除插件数据。</p>
        <div className="row"><button disabled={busy} onClick={() => run(store.refresh)}>重新读取</button>
          <button disabled={busy} onClick={() => run(async () => downloadText('relay-quota-original.json', await store.original()))}>导出原始文件</button>
          {ledger && error && <button onClick={store.clearError}>关闭提示</button>}</div>
      </div>}
      {loading && <p role="status">正在读取额度账本…</p>}
      {ledger && <>
        {!quick && <section className="card flow">
          <div className="row spread">
            <Switch disabled={busy} checked={settings.defaultProtectNewHosts} onChange={defaultProtectNewHosts => updateSettings({ defaultProtectNewHosts })}>新配对远程主机默认纳入受控保护</Switch>
            <button disabled={busy} onClick={() => setModal({ rates: true })}>汇率与兜底价 · $1 ≈ {cny(1, settings.usdToCnyRate)}</button>
          </div>
          <div className="row">
            {!store.bridge && <Switch disabled={busy} checked={settings.softGuardAutoStop} onChange={softGuardAutoStop => updateSettings({ softGuardAutoStop })}>软管控记账与自动停止</Switch>}
            <button onClick={() => downloadText('relay-quota-guard.json', JSON.stringify(ledger, null, 2))}>导出 JSON 备份</button>
            <button disabled={busy || Object.keys(ledger.reservations).length > 0} onClick={() => file.current.click()}>导入 JSON</button>
            <input hidden style={{ display: 'none' }} type="file" ref={file} accept=".json,application/json" onChange={importFile} />
            <button disabled={busy} onClick={() => run(store.refresh)}>重新读取</button>
          </div>
        </section>}
        {!items.length ? <div className="notice">尚无远程主机。请先在宿主中配对远程主机，再配置额度与模型共享。</div> :
          <div className={quick ? 'flow' : 'layout'}>
            <aside className="flow"><h2>远程主机 · {items.length}</h2>
              {items.map(candidate => <HostCard key={candidate.serverId} item={candidate} selected={candidate === item}
                choose={() => setSelected(candidate.serverId)} change={change} store={store} run={run} busy={busy} />)}
            </aside>
            {!quick && <main className="flow" key={item.serverId}>
              <div className="row spread"><h2>{item.summary.host.alias || item.label}</h2>
                <button onClick={() => run(() => copyText(item.serverId), '已复制主机 ID')}>复制主机 ID</button></div>
              <PolicyEditor item={item} rate={settings.usdToCnyRate} store={store} catalog={catalog} run={run} busy={busy} />
              <Billing item={item} ledger={ledger} store={store} run={run} confirm={confirm} busy={busy} />
            </main>}
          </div>}
      </>}
      {modal?.rates && <Rates settings={settings} close={close} save={patch => { close(); updateSettings(patch); }} />}
      {modal?.action && <Modal title="确认操作" close={close}><p>{modal.text}</p>
        <div className="row"><button onClick={close}>取消</button>
          <button className="primary" disabled={busy} onClick={() => { close(); run(modal.action, '已更新账本'); }}>确认</button></div></Modal>}
    </div>
  </div>;
}

function Settings({ theme }) {
  return <section className="rqg" style={themeStyle(theme)}><style>{styles}</style>
    <div className="wrap flow"><h2>{TITLE}</h2>
      <p>授予 models.bridge.policy 并启用插件，从左侧栏打开「{TITLE}」。先保存模型、参数和预算，再开启受控保护与本机模型共享。</p>
      <p>只有硬管控能在转发前拦截。请定期导出 JSON，清除插件数据会删除本机账本。</p>
    </div></section>;
}

export default function setup(ctx) {
  ctx.addSettingsPage({ id: `${ID}.settings`, title: TITLE, icon: ICON, Component: Settings });
  if (ctx.mode !== 'active') return;
  const store = createStore(ctx);
  ctx.addSurface(ID, props => <Dashboard {...props} store={store} />);
  ctx.addSidebarItem({ id: ID, title: TITLE, icon: ICON, surface: ID });
  ctx.addWorkspacePanel({ id: PANEL, title: QUICK_TITLE, icon: ICON, context: 'workspace',
    Component: props => <Dashboard {...props} store={store} quick /> });
  ctx.addCommandCenterItem({ id: `${ID}.open`, title: `打开${TITLE}`, icon: ICON, context: 'global',
    keywords: KEYWORDS, onSelect: ({ openSurface }) => openSurface(ID) });
  ctx.addCommandCenterItem({ id: `${ID}.quick-open`, title: `打开${QUICK_TITLE}`, icon: ICON, context: 'workspace',
    keywords: KEYWORDS, onSelect: ({ openPanel }) => openPanel(PANEL) });
}
