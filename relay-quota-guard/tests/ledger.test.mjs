import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  ActionSchema, beijingDayKey, beijingMonthKey, createLedger, filterCatalogForHost,
  authorizeBridge, getProtectedServerIds, mutateLedger, recordSoftUsage, settleBridge, summarizeHostUsage,
} from '../src/domain.mjs';
import { estimateInputTokens } from '../src/pricing.mjs';
import { createQuotaStore } from '../src/store.mjs';

const serverId = 'client-a';
const hostLabel = '远程主机 A';
const modelId = 'other/unknown';
const context = { messages: [{ role: 'user', content: '你好' }] };
const estimate = estimateInputTokens(context);
const request = (requestId, options = {}, overrides = {}) => ({
  serverId, hostLabel, requestId, body: { modelId, context, options }, ...overrides,
});
const upsert = (patch) => ({ type: 'upsertHost', serverId, patch });
const completed = (reservationId, usage) => ({ reservationId, outcome: 'completed', usage });

async function fixture(t, patch = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'quota-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'quota-ledger.json');
  const state = { at: '2026-12-31T15:59:59.000Z', file, writable: true };
  const native = {
    invoke(operation, input) {
      if (operation === 'files.list' && input.path === '.') return readdir(directory);
      assert.equal(input.path, 'quota-ledger.json');
      if (operation === 'files.readText') return readFile(file, 'utf8');
      if (operation === 'files.writeText' && state.writable) return writeFile(file, input.text, 'utf8');
      throw new Error(operation);
    },
  };
  state.restart = () => createQuotaStore(native, () => state.at);
  state.store = state.restart();
  await state.store.mutate(upsert({ protected: true, ...patch }));
  return state;
}

test('10 个并发请求共享同一笔可用额：仅允许 3 个，精确用尽美元和 Token 但绝不超支', async (t) => {
  const amount = (estimate * 5 + 100 * 25) * 3 / 1e6;
  const quotas = { dailyTokens: 3 * (estimate + 100), monthlyCostUsd: amount };
  const { store, at } = await fixture(t, { quotas });
  const decisions = await Promise.all(Array.from({ length: 10 }, (_, i) => store.authorize(request(`req-${i}`, { maxTokens: 100 }))));
  const accepted = decisions.filter((d) => d.allowed);
  assert.equal(accepted.length, 3);
  assert.deepEqual(decisions.filter((d) => !d.allowed).map((d) => d.status), Array(7).fill(429));
  const before = summarizeHostUsage((await store.get()).ledger, serverId, at);
  assert.equal(before.activeReservedCostUsd, amount);
  assert.equal(before.activeReservedTokens, quotas.dailyTokens);
  assert.equal(before.total.requests, 0);
  await Promise.all(accepted.map((d) => store.settle(completed(d.reservationId, { input: estimate, output: 100 }))));
  const after = summarizeHostUsage((await store.get()).ledger, serverId, at);
  assert.equal(after.activeReservationsCount, 0);
  assert.equal(after.monthly.costUsd, amount);
  assert.equal(after.daily.totalTokens, quotas.dailyTokens);
  assert.equal(after.total.requests, 3);
});

test('预占参与每日次数限制，派发前取消释放、重复结算幂等，派发后断流保守收费', async (t) => {
  const { store } = await fixture(t, { quotas: { dailyRequests: 1 } });
  const first = await store.authorize(request('one'));
  assert.equal((await store.authorize(request('two'))).status, 429);
  const cancelled = await store.settle({ reservationId: first.reservationId, outcome: 'cancelled_before_dispatch' });
  assert.equal(cancelled.ledger.hosts[serverId].total.requests, 0);
  const retry = await store.authorize(request('retry'));
  const payload = { reservationId: retry.reservationId, outcome: 'aborted_after_dispatch', usage: { input: 1, output: 2 } };
  const both = await Promise.all([store.settle(payload), store.settle(payload)]);
  assert.deepEqual(both.map((r) => r.settled), [true, false]);
  assert.equal(both[1].ledger.hosts[serverId].total.totalTokens, estimate + 2);
  assert.equal(both[1].ledger.audit[0].conservativeFallback, true);
  assert.equal((await store.authorize(request('again'))).status, 429);
});

test('短请求和低主机上限按实际目标预占，Token 或美元差一个输出时提示有效下限', () => {
  const now = '2026-12-01T00:00:00.000Z';
  for (const [options, maxOutputTokensPerRequest, target] of [[{ maxTokens: 16 }, 32, 16], [{}, 32, 32]]) {
    const authorize = (tokens, outputs) => {
      const quotas = { dailyTokens: estimate + tokens, dailyCostUsd: (estimate * 5 + outputs * 25) / 1e6 };
      const ledger = mutateLedger(createLedger(), upsert({ protected: true, maxOutputTokensPerRequest, quotas }), now);
      return authorizeBridge(ledger, request('short', options), now);
    };
    const result = authorize(target, target);
    assert.equal(result.allowed, true);
    assert.equal(result.rewrittenBody.options.maxTokens, target);
    for (const denied of [authorize(target - 1, target), authorize(target, target - 1)]) {
      assert.equal(denied.status, 429);
      assert.match(denied.message, new RegExp(`至少 ${target} 个输出`));
    }
  }
});

test('预占动态下调 maxTokens，额度余量小于下限就拒绝；价格与倍率在发起时锁定', async (t) => {
  const amount = (estimate * 5 + 70 * 25) * 6 / 1e6;
  const { store } = await fixture(t, { allowFastMode: true, quotas: { dailyCostUsd: amount } });
  const admitted = await store.authorize(request('a', { maxTokens: 2000, serviceTier: 'priority' }));
  assert.equal(admitted.rewrittenBody.options.maxTokens, 70);
  assert.equal((await store.authorize(request('b'))).allowed, false);
  await store.mutate({ type: 'updateSettings', patch: { tierMultipliers: { priority: 1 }, customModelPrices: { [modelId]: { input: 1, output: 1 } } } });
  const settled = await store.settle(completed(admitted.reservationId, { input: estimate, output: 70 }));
  assert.equal(settled.ledger.hosts[serverId].total.costUsd, amount);
  await store.mutate(upsert({ quotas: { dailyCostUsd: null, monthlyTokens: 2 * estimate + 70 + 63 } }));
  assert.equal((await store.authorize(request('c'))).status, 429);
});

test('北京时间跨年零点翻转按发起日归档，旧请求结算不污染新日新月，包干累计永不自动清零', async (t) => {
  const f = await fixture(t, { quotas: { dailyRequests: 1, monthlyTokens: estimate + 100, totalTokens: 2 * (estimate + 100) } });
  const older = await f.store.authorize(request('dec', { maxTokens: 100 }));
  assert.equal(beijingDayKey(f.at), '2026-12-31');
  f.at = '2026-12-31T16:00:00.000Z';
  assert.equal(beijingDayKey(f.at), '2027-01-01');
  assert.equal(beijingMonthKey(f.at), '2027-01');
  const newer = await f.store.authorize(request('jan', { maxTokens: 100 }));
  assert.equal(newer.allowed, true);
  const oldBill = await f.store.settle(completed(older.reservationId, { input: estimate, output: 100 }));
  assert.equal(summarizeHostUsage(oldBill.ledger, serverId, f.at).monthly.requests, 0);
  assert.equal(oldBill.ledger.hosts[serverId].daily['2026-12-31'].requests, 1);
  await f.store.settle(completed(newer.reservationId, { input: estimate, output: 100 }));
  f.at = '2027-01-31T16:00:00.000Z';
  const nextMonth = summarizeHostUsage((await f.store.get()).ledger, serverId, f.at);
  assert.equal(nextMonth.daily.requests, 0);
  assert.equal(nextMonth.monthly.requests, 0);
  assert.equal(nextMonth.total.requests, 2);
  assert.equal((await f.store.authorize(request('feb'))).status, 429);
});

test('充值包仅增加项目总 USD；日、月、项目及审计重置互相独立', async (t) => {
  const { store, at } = await fixture(t, { quotas: { totalCostUsd: 0, dailyRequests: 1 } });
  assert.equal((await store.authorize(request('denied'))).allowed, false);
  await store.mutate({ type: 'topUpHost', serverId, amountUsd: 0.1 });
  const admission = await store.authorize(request('paid'));
  assert.equal(admission.allowed, true);
  await store.settle(completed(admission.reservationId, { input: 100, output: 100 }));
  await store.mutate({ type: 'topUpHost', serverId, amountUsd: 0.2 });
  assert.equal((await store.authorize(request('still-limited'))).status, 429);
  const reset = async (scope) => summarizeHostUsage((await store.mutate({ type: 'resetHostUsage', serverId, scope })).ledger, serverId, at);
  const day = await reset('daily');
  assert.equal(day.daily.requests, 0);
  assert.equal(day.monthly.requests, 1);
  assert.equal(day.quotas.extraCostUsd, 0.3);
  const month = await reset('monthly');
  assert.equal(month.monthly.requests, 0);
  assert.equal(month.total.totalTokens, 200);
  assert.equal((await reset('audit')).total.totalTokens, 200);
  assert.deepEqual((await store.get()).ledger.audit, []);
  const total = await reset('total');
  assert.equal(total.total.costUsd, 0);
  assert.deepEqual(total.host.byModel, {});
});

test('未受控主机透传，默认保护新主机后，目录和请求都受精确规则、通配及参数锁约束', async (t) => {
  const { store } = await fixture(t, {
    modelMode: 'allowlist', allowedModels: ['openai/*', modelId], maxThinkingEffort: 'medium',
    allowImageInput: false, maxOutputTokensPerRequest: 250,
  });
  const catalog = [
    { provider: 'openai', id: 'o3', input: ['text', 'image'], serviceTiers: ['priority'], maxTokens: 4096,
      thinking: { efforts: ['low', 'medium', 'xhigh'], defaultLevel: 'xhigh', effortMap: { medium: 'medium', xhigh: 'xhigh' } } },
    { provider: 'other', id: 'unknown' }, { provider: 'openai-codex', id: 'gpt-6.3-astra' },
  ];
  const { ledger } = await store.get();
  assert.deepEqual(getProtectedServerIds(ledger), [serverId]);
  assert.deepEqual(filterCatalogForHost(ledger, 'new', '', catalog), catalog);
  const pass = await store.authorize(request('new', {}, { serverId: 'new' }));
  assert.equal(pass.reservationId, null);
  const filtered = filterCatalogForHost(ledger, serverId, hostLabel, catalog);
  assert.deepEqual(filtered.map((m) => m.id), ['o3', 'unknown']);
  assert.deepEqual(filtered[0].thinking, { efforts: ['low', 'medium'], defaultLevel: 'medium', effortMap: { medium: 'medium' } });
  assert.equal(filtered[0].serviceTiers, undefined);
  assert.deepEqual(filtered[0].input, ['text']);
  assert.equal(filtered[0].maxTokens, 250);
  assert.equal(catalog[0].thinking.defaultLevel, 'xhigh');
  const admission = await store.authorize(request('a', { reasoning: 'max', serviceTier: 'priority', thinkingBudgets: { medium: 99999 }, maxTokens: 4096 }));
  assert.deepEqual(admission.rewrittenBody.options, { reasoning: 'medium', maxTokens: 250 });
  await store.mutate({ type: 'updateSettings', patch: { defaultProtectNewHosts: true } });
  const protectedNew = await store.authorize(request('protected-new', {}, { serverId: 'new' }));
  assert.equal(protectedNew.ledger.hosts.new.protected, true);
  assert.equal(protectedNew.ledger.reservations[protectedNew.reservationId].serverId, 'new');
});

test('黑名单、超限拒绝、禁用思考、嵌套图片与暂停拦截；拒绝模板替换主机和限制变量', async (t) => {
  const { store } = await fixture(t, {
    alias: '协作设备 X', modelMode: 'blocklist', blockedModels: ['bad/*'], allowImageInput: false,
    maxThinkingEffort: 'low', thinkingEnforcement: 'reject', denialTemplates: { thinking: '{host}：{model} 最高 {limit}；{reason}' },
  });
  assert.equal((await store.authorize(request('bad', {}, { body: { modelId: 'bad/hidden', context } }))).status, 403);
  const high = await store.authorize(request('high', { reasoning: 'high' }));
  assert.equal(high.status, 403);
  assert.match(high.message, /协作设备 X：other\/unknown 最高 low；思考档位/);
  const images = { messages: [{ content: [{ result: { type: 'image', data: 'img' } }] }] };
  assert.equal((await store.authorize(request('image', {}, { body: { modelId, context: images } }))).status, 403);
  await store.mutate(upsert({ maxThinkingEffort: 'off', thinkingEnforcement: 'clamp' }));
  const off = await store.authorize(request('off', { reasoning: 'high' }));
  assert.equal(off.rewrittenBody.options.forceReasoningOff, true);
  assert.equal(off.rewrittenBody.options.reasoning, undefined);
  await store.mutate(upsert({ paused: true }));
  const paused = await store.authorize(request('paused'));
  assert.equal(paused.allowed, false);
  assert.deepEqual(filterCatalogForHost(paused.ledger, serverId, hostLabel, [{ provider: 'x', id: 'y' }]), []);
});

test('导入旧预占时补齐缺省缓存单价，孤儿结算金额可持久化', async (t) => {
  const f = await fixture(t);
  const ledger = mutateLedger(createLedger(), upsert({ protected: true }), f.at);
  const { reservationId } = authorizeBridge(ledger, request('legacy'), f.at);
  const reserved = ledger.reservations[reservationId];
  delete reserved.price.cacheRead;
  delete reserved.price.cacheWrite;
  const action = ActionSchema.parse({ type: 'importLedger', ledger });
  const price = action.ledger.reservations[reservationId].price;
  assert.equal(price.cacheRead, price.input);
  assert.equal(price.cacheWrite, price.input);
  await f.store.mutate(action);
  const restored = (await f.restart().get()).ledger;
  assert.equal(restored.audit[0].outcome, 'orphaned');
  assert.equal(restored.audit[0].costUsd, reserved.reservedCostUsd);
  assert.equal(restored.hosts[serverId].total.costUsd, reserved.reservedCostUsd);
});

test('启动时按全额清理孤儿预占，在途不可移除或被导入覆盖，重启不会重复扣费', async (t) => {
  const f = await fixture(t);
  const accepted = await f.store.authorize(request('orphan', { maxTokens: 200 }));
  const reserved = accepted.ledger.reservations[accepted.reservationId];
  await assert.rejects(f.store.mutate({ type: 'removeHost', serverId }), /在途/);
  await assert.rejects(f.store.mutate({ type: 'importLedger', ledger: createLedger() }), /在途/);
  const recovered = await f.restart().get();
  assert.deepEqual(recovered.ledger.reservations, {});
  assert.equal(recovered.ledger.hosts[serverId].total.totalTokens, estimate + 200);
  assert.equal(recovered.ledger.hosts[serverId].total.costUsd, reserved.reservedCostUsd);
  assert.equal(recovered.ledger.audit[0].outcome, 'orphaned');
  assert.equal((await f.restart().get()).ledger.hosts[serverId].total.requests, 1);
  const restored = await f.restart().mutate({ type: 'importLedger', ledger: accepted.ledger });
  assert.deepEqual(restored.ledger.reservations, {});
  assert.equal(restored.ledger.hosts[serverId].total.requests, 1);
});

test('软监控按主机、agent 和 turn 去重且重启有效，禁止自动停机时仍计费', async (t) => {
  const f = await fixture(t, { fallbackModel: 'other/low', quotas: { dailyRequests: 1 } });
  const input = { serverId, hostLabel, modelId, agentId: 'a', turnId: 'b', usage: { input: 50, output: 12, cost: { total: 0.1 } } };
  const first = await f.store.recordSoft(input);
  assert.equal(first.shouldStop, true);
  assert.equal(first.fallbackModel, 'other/low');
  assert.equal(first.ledger.hosts[serverId].total.costUsd, 0.1);
  const second = await f.restart().recordSoft(input);
  assert.equal(second.recorded, false);
  assert.equal(second.shouldStop, false);
  assert.equal(second.ledger.hosts[serverId].total.requests, 1);
  await f.store.mutate({ type: 'updateSettings', patch: { softGuardAutoStop: false } });
  const otherAgent = await f.store.recordSoft({ ...input, agentId: 'c' });
  assert.equal(otherAgent.shouldStop, false);
  assert.equal(otherAgent.ledger.hosts[serverId].total.requests, 2);
});

test('长期记账按北京时间保留 120 日、36 月、500 条审计和最近 500 个回合，迟到结算不挤掉新分桶', () => {
  const start = Date.parse('2023-12-31T16:00:00Z');
  const end = Date.parse('2027-01-30T16:00:00Z');
  const ledger = mutateLedger(createLedger(), upsert({ protected: true }), new Date(start).toISOString());
  const old = authorizeBridge(ledger, request('late'), new Date(start).toISOString());
  const soft = { serverId, hostLabel, modelId, agentId: 'a', usage: { input: 1, output: 2 } };
  let turns = 0;
  for (let time = start; time <= end; time += 86_400_000) {
    recordSoftUsage(ledger, { ...soft, turnId: String(++turns) }, new Date(time).toISOString());
  }
  const host = ledger.hosts[serverId];
  assert.equal(ledger.audit.length, 500);
  assert.equal(ledger.audit[0].requestId, String(turns));
  assert.equal(ledger.audit.at(-1).requestId, String(turns - 499));
  assert.equal(host.softTurns.length, 500);
  assert.equal(host.softTurns[0], JSON.stringify(['a', String(turns - 499)]));
  const now = new Date(end).toISOString();
  assert.equal(recordSoftUsage(ledger, { ...soft, turnId: String(turns) }, now).recorded, false);
  settleBridge(ledger, completed(old.reservationId, { input: 7 }), now);
  assert.equal(ledger.audit.length, 500);
  assert.equal(ledger.audit[0].requestId, 'late');
  assert.equal(Object.keys(host.daily).length, 120);
  assert.equal(host.daily['2026-10-04'].requests, 1);
  assert.equal(host.daily['2027-01-31'].requests, 1);
  assert.equal(host.daily['2024-01-01'], undefined);
  assert.equal(Object.keys(host.monthly).length, 36);
  assert.equal(host.monthly['2024-02'].requests, 29);
  assert.equal(host.monthly['2027-01'].requests, 31);
  assert.equal(host.monthly['2024-01'], undefined);
  assert.equal(host.total.requests, turns + 1);
  assert.equal(host.total.totalTokens, turns * 3 + 7);
  assert.deepEqual(host.byModel[modelId], host.total);
});

test('旧账本重启和导入都修剪超长历史，稀疏分桶也按自然周期过期', async (t) => {
  const f = await fixture(t);
  const { ledger } = await f.store.recordSoft({ serverId, hostLabel, modelId, agentId: 'a', turnId: 't', usage: { input: 5 } });
  const host = ledger.hosts[serverId];
  host.daily['2022-01-01'] = host.monthly['2022-01'] = host.total;
  host.softTurns.unshift(...Array.from({ length: 500 }, (_, i) => String(i)));
  ledger.audit.push(...Array(500).fill(ledger.audit[0]));
  await writeFile(f.file, JSON.stringify(ledger));
  await f.restart().get();
  const trimmed = JSON.parse(await readFile(f.file, 'utf8'));
  assert.equal(trimmed.audit.length, 500);
  assert.equal(trimmed.hosts[serverId].softTurns.length, 500);
  assert.equal(trimmed.hosts[serverId].softTurns[0], '1');
  assert.deepEqual(Object.keys(trimmed.hosts[serverId].daily), ['2026-12-31']);
  assert.deepEqual(Object.keys(trimmed.hosts[serverId].monthly), ['2026-12']);
  assert.deepEqual(trimmed.hosts[serverId].total, host.total);
  const restored = await f.store.mutate({ type: 'importLedger', ledger });
  assert.deepEqual(restored.ledger, trimmed);
});

test('CSV 按主机隔离，含 BOM，转义双引号及换行，用单引号中和前导空白和公式', async (t) => {
  const { store } = await fixture(t, { alias: ' =HYPERLINK("a,b")\n备注', paused: true, denialTemplates: { paused: '@SUM(1,2)' } });
  await store.authorize(request('+formula', {}, { body: { modelId: '-12', context } }));
  await store.mutate({ type: 'upsertHost', serverId: 'second', patch: { protected: true, paused: true } });
  await store.authorize(request('second-id', {}, { serverId: 'second' }));
  const { csv } = await store.exportCsv({ serverId });
  assert.deepEqual([...Buffer.from(csv).subarray(0, 3)], [239, 187, 191]);
  assert.ok(csv.includes(`"' =HYPERLINK(""a,b"")\n备注"`));
  for (const dangerous of ['+formula', '-12', '@SUM(1,2)']) assert.ok(csv.includes(`"'${dangerous}"`));
  assert.ok(!csv.includes('second-id'));
  assert.ok((await store.exportCsv({})).csv.includes('second-id'));
});

test('语法损坏和结构损坏都保留原文，拒绝初始化、变更、导入与准入；外部恢复后队列可继续', async (t) => {
  const f = await fixture(t);
  const original = await f.store.readOriginal();
  for (const corrupt of ['\uFEFF{"version":', '{"version":1,"hosts":{}}']) {
    await writeFile(f.file, corrupt, 'utf8');
    await assert.rejects(f.restart().get(), /配额账本损坏/);
    await assert.rejects(f.store.mutate(upsert({ paused: false })), /配额账本损坏/);
    await assert.rejects(f.store.mutate({ type: 'importLedger', ledger: createLedger() }), /配额账本损坏/);
    await assert.rejects(f.store.authorize(request('unsafe')), /配额账本损坏/);
    assert.equal(await f.store.readOriginal(), corrupt);
  }
  await writeFile(f.file, `\uFEFF${original}`, 'utf8');
  assert.equal((await f.store.authorize(request('restored'))).allowed, true);
});

test('不能持久化时不发放授权，保存失败不会改变后续预占余额', async (t) => {
  const f = await fixture(t, { quotas: { dailyRequests: 1 } });
  f.writable = false;
  await assert.rejects(f.store.authorize(request('fail')), /无法保存/);
  f.writable = true;
  const retry = await f.store.authorize(request('retry'));
  assert.equal(retry.allowed, true);
  assert.deepEqual(Object.keys(retry.ledger.reservations), [retry.reservationId]);
});

test('导入或修改拒绝负额度、零价兜底及危险字典键，不能靠非法输入清空策略', () => {
  assert.equal(ActionSchema.safeParse(upsert({ quotas: { monthlyCostUsd: -1 } })).success, false);
  assert.equal(ActionSchema.safeParse({ type: 'updateSettings', patch: { unpricedFallback: { input: 0, output: 0 } } }).success, false);
  assert.equal(ActionSchema.safeParse({ ...upsert({}), serverId: '__proto__' }).success, false);
  assert.equal(ActionSchema.safeParse({ type: 'importLedger', ledger: { ...createLedger(), version: 2 } }).success, false);
});
