import { z } from 'zod';
import {
  DEFAULT_FALLBACK_PRICE, DEFAULT_TIER_MULTIPLIERS, DEFAULT_USD_TO_CNY_RATE,
  calculateReservation, countImageBlocks, estimateInputTokens, normalizeUsage, outputLimits,
  resolveModelPrice, roundUsd, tierMultiplier, usageCostUsd,
} from './pricing.mjs';

export const THINKING_EFFORT_ORDER = Object.freeze(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'persistent']);
export const IdSchema = z.string().min(1).refine((id) => !Object.hasOwn(Object.prototype, id), '标识符无效');
const count = z.int().nonnegative();
const usd = z.number().nonnegative();
const unit = z.number().positive();
const PriceSchema = z.strictObject({ input: unit, output: unit, cacheRead: usd.optional(), cacheWrite: usd.optional() });
const TierSchema = z.strictObject({ fast: unit, ultrafast: unit, priority: unit });
const SettingsSchema = z.strictObject({
  defaultProtectNewHosts: z.boolean(), usdToCnyRate: unit, minOutputTokensFloor: z.int().positive(),
  softGuardAutoStop: z.boolean(), unpricedFallback: PriceSchema, tierMultipliers: TierSchema,
  customModelPrices: z.record(IdSchema, PriceSchema),
});
const QuotasSchema = z.strictObject({
  dailyRequests: count.nullable(), dailyTokens: count.nullable(), dailyCostUsd: usd.nullable(),
  monthlyTokens: count.nullable(), monthlyCostUsd: usd.nullable(),
  totalTokens: count.nullable(), totalCostUsd: usd.nullable(), extraCostUsd: usd,
});
const TemplatesSchema = z.strictObject({
  paused: z.string(), model: z.string(), thinking: z.string(), image: z.string(), quota: z.string(),
});
const PolicySchema = z.strictObject({
  alias: z.string(), lastKnownLabel: z.string(), protected: z.boolean(), paused: z.boolean(),
  modelMode: z.enum(['all', 'allowlist', 'blocklist']), allowedModels: z.array(IdSchema), blockedModels: z.array(IdSchema),
  fallbackModel: IdSchema.nullable(), maxThinkingEffort: z.enum(['unlimited', ...THINKING_EFFORT_ORDER]),
  thinkingEnforcement: z.enum(['clamp', 'reject']), allowFastMode: z.boolean(), allowImageInput: z.boolean(),
  maxOutputTokensPerRequest: z.int().positive().nullable(), quotas: QuotasSchema, denialTemplates: TemplatesSchema,
});
const ChargeSchema = z.strictObject({
  inputTokens: count, outputTokens: count, cacheReadTokens: count, cacheWriteTokens: count,
  totalTokens: count, costUsd: usd,
});
const BucketSchema = ChargeSchema.extend({ requests: count });
const HostSchema = PolicySchema.extend({
  serverId: IdSchema, daily: z.record(z.iso.date(), BucketSchema),
  monthly: z.record(z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/), BucketSchema),
  total: BucketSchema, byModel: z.record(IdSchema, BucketSchema), softTurns: z.array(z.string()),
});
const ReservationSchema = z.strictObject({
  id: IdSchema, serverId: IdSchema, requestId: IdSchema, modelId: IdSchema, createdAt: z.iso.datetime(),
  price: PriceSchema.extend({
    source: z.enum(['catalog', 'custom', 'builtin', 'fallback']), cacheRead: usd.nullish(), cacheWrite: usd.nullish(),
  }).transform(price => ({
    ...price, cacheRead: price.cacheRead ?? price.input, cacheWrite: price.cacheWrite ?? price.input,
  })),
  multiplier: unit,
  estimatedInputTokens: count, effectiveMaxTokens: z.int().positive(), reservedTokens: count, reservedCostUsd: usd,
});
const AuditSchema = ChargeSchema.extend({
  at: z.iso.datetime(), serverId: IdSchema, modelId: z.string(), requestId: z.string(),
  outcome: z.string(), message: z.string(), conservativeFallback: z.boolean(),
});
export const LedgerSchema = z.strictObject({
  version: z.literal(1), settings: SettingsSchema, hosts: z.record(IdSchema, HostSchema),
  reservations: z.record(IdSchema, ReservationSchema), audit: z.array(AuditSchema),
}).refine(({ hosts, reservations }) =>
  Object.entries(hosts).every(([key, host]) => key === host.serverId) &&
  Object.entries(reservations).every(([key, r]) => key === r.id && Object.hasOwn(hosts, r.serverId)),
'主机或预占索引不一致');

export const ActionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('upsertHost'), serverId: IdSchema, patch: PolicySchema.partial().extend({
    quotas: QuotasSchema.partial().optional(), denialTemplates: TemplatesSchema.partial().optional(),
  }) }),
  z.strictObject({ type: z.literal('removeHost'), serverId: IdSchema }),
  z.strictObject({ type: z.literal('topUpHost'), serverId: IdSchema, amountUsd: unit }),
  z.strictObject({ type: z.literal('resetHostUsage'), serverId: IdSchema, scope: z.enum(['daily', 'monthly', 'total', 'audit']) }),
  z.strictObject({ type: z.literal('updateSettings'), patch: SettingsSchema.partial().extend({
    tierMultipliers: TierSchema.partial().optional(),
  }) }),
  z.strictObject({ type: z.literal('importLedger'), ledger: LedgerSchema }),
]);

export function beijingDayKey(iso) {
  return new Date(Date.parse(iso) + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
export function beijingMonthKey(iso) {
  return beijingDayKey(iso).slice(0, 7);
}

const blankCharge = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 0, costUsd: 0 };
const blankBucket = () => ({ requests: 0, ...blankCharge });
const AUDIT_LIMIT = 500;
const SOFT_TURN_LIMIT = 500;
const DAILY_LIMIT = 120;
const MONTHLY_LIMIT = 36;

export function createLedger() {
  return {
    version: 1, hosts: {}, reservations: {}, audit: [],
    settings: {
      defaultProtectNewHosts: false, usdToCnyRate: DEFAULT_USD_TO_CNY_RATE, minOutputTokensFloor: 64,
      softGuardAutoStop: true, unpricedFallback: { ...DEFAULT_FALLBACK_PRICE },
      tierMultipliers: { ...DEFAULT_TIER_MULTIPLIERS }, customModelPrices: {},
    },
  };
}

function hostFor(ledger, serverId, label = '') {
  if (Object.hasOwn(ledger.hosts, serverId)) return ledger.hosts[serverId];
  return {
    serverId, alias: '', lastKnownLabel: label, protected: ledger.settings.defaultProtectNewHosts, paused: false,
    modelMode: 'all', allowedModels: [], blockedModels: [], fallbackModel: null,
    maxThinkingEffort: 'unlimited', thinkingEnforcement: 'clamp', allowFastMode: false, allowImageInput: true,
    maxOutputTokensPerRequest: null,
    quotas: {
      dailyRequests: null, dailyTokens: null, dailyCostUsd: null, monthlyTokens: null,
      monthlyCostUsd: null, totalTokens: null, totalCostUsd: null, extraCostUsd: 0,
    },
    denialTemplates: { paused: '', model: '', thinking: '', image: '', quota: '' },
    daily: {}, monthly: {}, total: blankBucket(), byModel: {}, softTurns: [],
  };
}

export function getProtectedServerIds(ledger) {
  return Object.values(ledger.hosts).filter((host) => host.protected).map((host) => host.serverId);
}

function modelAllowed(host, modelId) {
  const matches = (rule) => rule === modelId || (rule.endsWith('/*') && modelId.startsWith(rule.slice(0, -1)));
  if (host.modelMode === 'allowlist') return host.allowedModels.some(matches);
  if (host.modelMode === 'blocklist') return !host.blockedModels.some(matches);
  return true;
}

function withinEffort(effort, limit) {
  const rank = THINKING_EFFORT_ORDER.indexOf(effort);
  return rank >= 0 && rank <= THINKING_EFFORT_ORDER.indexOf(limit);
}

export function filterCatalogForHost(ledger, serverId, hostLabel, models) {
  const host = hostFor(ledger, serverId, hostLabel);
  if (!host.protected) return models;
  if (host.paused) return [];
  const visible = [];
  for (const model of models) {
    if (!modelAllowed(host, `${model.provider}/${model.id}`)) continue;
    const next = { ...model };
    if (!host.allowFastMode) delete next.serviceTiers;
    if (!host.allowImageInput && model.input) {
      next.input = model.input.filter((type) => type !== 'image');
      if (!next.input.length) continue;
    }
    if (host.maxOutputTokensPerRequest != null) next.maxTokens = Math.min(model.maxTokens ?? Infinity, host.maxOutputTokensPerRequest);
    const limit = host.maxThinkingEffort;
    if (limit !== 'unlimited') {
      if (model.thinking) {
        const thinking = { ...model.thinking };
        if (thinking.efforts) thinking.efforts = thinking.efforts.filter((level) => withinEffort(level, limit));
        if (thinking.defaultLevel && !withinEffort(thinking.defaultLevel, limit)) {
          thinking.defaultLevel = thinking.efforts?.at(-1) ?? 'off';
        }
        if (thinking.effortMap) thinking.effortMap = Object.fromEntries(
          Object.entries(thinking.effortMap).filter(([level]) => withinEffort(level, limit)),
        );
        next.thinking = thinking;
      }
      if (limit === 'off' || next.thinking?.efforts?.length === 0) next.reasoning = false;
    }
    visible.push(next);
  }
  return visible;
}

export function summarizeHostUsage(ledger, serverId, nowIso) {
  const host = hostFor(ledger, serverId);
  const dayKey = beijingDayKey(nowIso);
  const monthKey = dayKey.slice(0, 7);
  let activeReservationsCount = 0;
  let activeReservedTokens = 0;
  let activeReservedCostUsd = 0;
  for (const r of Object.values(ledger.reservations)) {
    if (r.serverId !== serverId) continue;
    activeReservationsCount++;
    activeReservedTokens += r.reservedTokens;
    activeReservedCostUsd = roundUsd(activeReservedCostUsd + r.reservedCostUsd);
  }
  return {
    host, daily: { dayKey, ...(host.daily[dayKey] ?? blankBucket()) },
    monthly: { monthKey, ...(host.monthly[monthKey] ?? blankBucket()) }, total: host.total,
    activeReservationsCount, activeReservedTokens, activeReservedCostUsd, quotas: host.quotas,
  };
}

function remainingBudget(ledger, host, now) {
  const dayKey = beijingDayKey(now);
  const monthKey = dayKey.slice(0, 7);
  const daily = { ...(host.daily[dayKey] ?? blankBucket()) };
  const monthly = { ...(host.monthly[monthKey] ?? blankBucket()) };
  const total = { ...host.total };
  // An in-flight turn belongs to its admission period, even across Beijing midnight.
  for (const r of Object.values(ledger.reservations)) {
    if (r.serverId !== host.serverId) continue;
    const day = beijingDayKey(r.createdAt);
    const reserve = (bucket) => {
      bucket.requests++;
      bucket.totalTokens += r.reservedTokens;
      bucket.costUsd = roundUsd(bucket.costUsd + r.reservedCostUsd);
    };
    if (day === dayKey) reserve(daily);
    if (day.startsWith(monthKey)) reserve(monthly);
    reserve(total);
  }
  const q = host.quotas;
  const costs = [
    ['每日金额', q.dailyCostUsd, daily.costUsd], ['每月金额', q.monthlyCostUsd, monthly.costUsd],
    ['项目总金额', q.totalCostUsd == null ? null : roundUsd(q.totalCostUsd + q.extraCostUsd), total.costUsd],
  ];
  const tokens = [
    ['每日 Token', q.dailyTokens, daily.totalTokens], ['每月 Token', q.monthlyTokens, monthly.totalTokens],
    ['项目总 Token', q.totalTokens, total.totalTokens],
  ];
  const limits = [['每日请求数', q.dailyRequests, daily.requests], ...tokens, ...costs];
  const exhausted = limits.find(([, limit, used]) => limit != null && used >= limit);
  const remaining = (rows) => Math.min(...rows.map(([, limit, used]) => limit == null ? Infinity : limit - used));
  return {
    exhausted: exhausted ? `${exhausted[0]}（${exhausted[1]}）` : null,
    remainingTokens: remaining(tokens), remainingCostUsd: roundUsd(remaining(costs)),
  };
}

function audit(ledger, at, { serverId, requestId, modelId }, outcome, message, charge = blankCharge, conservativeFallback = false) {
  ledger.audit.unshift({ at, serverId, requestId, modelId, outcome, message, ...charge, conservativeFallback });
  if (ledger.audit.length > AUDIT_LIMIT) ledger.audit.length = AUDIT_LIMIT;
}

// Mutations below operate only on a store transaction's private, freshly parsed ledger.
export function mutateLedger(ledger, action, now) {
  const { serverId, patch } = action;
  switch (action.type) {
    case 'updateSettings': {
      const previous = ledger.settings;
      ledger.settings = { ...previous, ...patch, tierMultipliers: { ...previous.tierMultipliers, ...patch.tierMultipliers } };
      break;
    }
    case 'upsertHost': {
      const previous = hostFor(ledger, serverId);
      ledger.hosts[serverId] = {
        ...previous, ...patch, quotas: { ...previous.quotas, ...patch.quotas },
        denialTemplates: { ...previous.denialTemplates, ...patch.denialTemplates },
      };
      break;
    }
    case 'importLedger': {
      if (Object.keys(ledger.reservations).length) throw new Error('仍有在途请求，暂不能替换配额账本。');
      const imported = LedgerSchema.parse(action.ledger);
      recoverLedger(imported, now);
      return imported;
    }
    case 'removeHost': {
      if (Object.values(ledger.reservations).some((r) => r.serverId === serverId)) throw new Error('主机仍有在途请求，暂不能移除。');
      delete ledger.hosts[serverId];
      ledger.audit = ledger.audit.filter((row) => row.serverId !== serverId);
      break;
    }
    case 'topUpHost':
    case 'resetHostUsage': {
      const host = ledger.hosts[serverId];
      if (!host) throw new Error('请先保存主机策略。');
      if (action.type === 'topUpHost') {
        host.quotas.extraCostUsd = roundUsd(host.quotas.extraCostUsd + action.amountUsd);
        audit(ledger, now, { serverId, modelId: '', requestId: '' }, 'topup', `项目额度增加 ${action.amountUsd} USD`);
      } else if (action.scope === 'daily') delete host.daily[beijingDayKey(now)];
      else if (action.scope === 'monthly') delete host.monthly[beijingMonthKey(now)];
      else if (action.scope === 'total') {
        host.total = blankBucket();
        host.byModel = {};
      } else ledger.audit = ledger.audit.filter((row) => row.serverId !== serverId);
      break;
    }
  }
  return ledger;
}

function denial(host, model, type, reason, limit = '') {
  const params = { host: host.alias || host.lastKnownLabel || host.serverId, model, limit, reason };
  const template = host.denialTemplates[type].trim() || '主机「{host}」：{reason}';
  return template.replace(/\{(host|model|limit|reason)\}/g, (_, key) => params[key]);
}

export function authorizeBridge(ledger, { serverId, hostLabel, requestId, body, catalogCost }, now) {
  const host = hostFor(ledger, serverId, hostLabel);
  if (!host.protected) return { allowed: true, reservationId: null, estimatedInputTokens: 0, ledger };
  ledger.hosts[serverId] = host;
  host.lastKnownLabel = hostLabel;
  const { modelId, context } = body;
  const reject = (type, reason, limit) => {
    const message = denial(host, modelId, type, reason, limit);
    audit(ledger, now, { serverId, requestId, modelId }, 'denied', message);
    return { allowed: false, status: type === 'quota' ? 429 : 403, errorType: `relay_${type}_denied`, message, ledger };
  };
  if (host.paused) return reject('paused', '已暂停模型中转。');
  if (!modelAllowed(host, modelId)) return reject('model', `不允许使用模型 ${modelId}。`);
  const images = countImageBlocks(context);
  if (!host.allowImageInput && images) return reject('image', '不允许图片输入。');
  const options = { ...body.options };
  const limit = host.maxThinkingEffort;
  if (limit !== 'unlimited') {
    // Client-supplied token budgets can override the provider's effort presets.
    delete options.thinkingBudgets;
    if (options.reasoning != null && !withinEffort(options.reasoning, limit)) {
      if (host.thinkingEnforcement === 'reject') return reject('thinking', `思考档位不得高于 ${limit}。`, limit);
      options.reasoning = limit;
    }
    if (limit === 'off' || options.reasoning === 'off') {
      delete options.reasoning;
      options.disableReasoning = true;
      options.forceReasoningOff = true;
    }
  }
  if (!host.allowFastMode) delete options.serviceTier;
  const budget = remainingBudget(ledger, host, now);
  if (budget.exhausted) return reject('quota', `${budget.exhausted}已用尽。`, budget.exhausted);
  const estimatedInputTokens = estimateInputTokens(context, images);
  const price = resolveModelPrice(modelId, { ...ledger.settings, catalogCost });
  const multiplier = tierMultiplier(options.serviceTier, ledger.settings.tierMultipliers);
  const reservationInput = {
    estimatedInputTokens, price, multiplier, requestedMaxTokens: options.maxTokens,
    maxOutputTokensPerRequest: host.maxOutputTokensPerRequest,
    minOutputTokensFloor: ledger.settings.minOutputTokensFloor, ...budget,
  };
  const reservation = calculateReservation(reservationInput);
  if (!reservation) {
    const { floor } = outputLimits(reservationInput);
    return reject('quota', `可用额度不足以容纳输入及至少 ${floor} 个输出 Token。`, floor);
  }
  options.maxTokens = reservation.effectiveMaxTokens;
  const id = crypto.randomUUID();
  ledger.reservations[id] = {
    id, serverId, requestId, modelId, createdAt: now, price, multiplier, estimatedInputTokens, ...reservation,
  };
  return { allowed: true, reservationId: id, rewrittenBody: { ...body, options }, estimatedInputTokens, ledger };
}

// Beijing keys are already normalized. Anchor at the newest period, not the last
// insertion: a delayed settlement may belong to a much older admission period.
function trimPeriods(buckets) {
  const keys = Object.keys(buckets);
  if (keys.length < 2) return false;
  const latest = keys.reduce((a, b) => a > b ? a : b);
  const cutoff = new Date(latest);
  if (latest.length === 7) cutoff.setUTCMonth(cutoff.getUTCMonth() - MONTHLY_LIMIT + 1);
  else cutoff.setUTCDate(cutoff.getUTCDate() - DAILY_LIMIT + 1);
  const earliest = cutoff.toISOString().slice(0, latest.length);
  let changed = false;
  for (const key of keys) {
    if (key >= earliest) continue;
    delete buckets[key];
    changed = true;
  }
  return changed;
}

function periodBucket(buckets, key) {
  if (buckets[key]) return buckets[key];
  const bucket = blankBucket();
  buckets[key] = bucket;
  trimPeriods(buckets);
  return bucket;
}

function recordCharge(host, date, modelId, usage, costUsd) {
  const charge = {
    inputTokens: usage.input, outputTokens: usage.output, cacheReadTokens: usage.cacheRead,
    cacheWriteTokens: usage.cacheWrite, totalTokens: usage.totalTokens, costUsd,
  };
  const day = beijingDayKey(date);
  const buckets = [periodBucket(host.daily, day), periodBucket(host.monthly, day.slice(0, 7)),
    host.total, host.byModel[modelId] ??= blankBucket()];
  for (const bucket of buckets) {
    bucket.requests++;
    for (const key of Object.keys(charge)) bucket[key] += charge[key];
    bucket.costUsd = roundUsd(bucket.costUsd);
  }
  return charge;
}

export function settleBridge(ledger, { reservationId, outcome, usage, errorMessage }, now) {
  const r = ledger.reservations[reservationId];
  if (!r) return { settled: false, ledger };
  delete ledger.reservations[reservationId];
  if (outcome === 'cancelled_before_dispatch') {
    audit(ledger, now, r, outcome, '派发前取消，已释放预占。');
    return { settled: true, ledger };
  }
  const observed = normalizeUsage(usage ?? {});
  const conservative = outcome !== 'completed' || !!usage?.conservativeFallback || !observed.totalTokens;
  const final = conservative ? normalizeUsage({ ...observed, input: Math.max(observed.input, r.estimatedInputTokens) }) : observed;
  const charge = recordCharge(ledger.hosts[r.serverId], r.createdAt, r.modelId, final, usageCostUsd(final, r.price, r.multiplier));
  const message = conservative ? '缺少完整终态用量，按保守估算结算。' : errorMessage ? '上游报错，按终态用量结算。' : '';
  audit(ledger, now, r, outcome, message, charge, conservative);
  return { settled: true, ledger };
}

export function recoverLedger(ledger, now) {
  let changed = false;
  if (ledger.audit.length > AUDIT_LIMIT) {
    ledger.audit.length = AUDIT_LIMIT;
    changed = true;
  }
  for (const host of Object.values(ledger.hosts)) {
    if (host.softTurns.length > SOFT_TURN_LIMIT) {
      host.softTurns.splice(0, host.softTurns.length - SOFT_TURN_LIMIT);
      changed = true;
    }
    if (trimPeriods(host.daily)) changed = true;
    if (trimPeriods(host.monthly)) changed = true;
  }
  const orphans = Object.values(ledger.reservations);
  for (const r of orphans) {
    settleBridge(ledger, {
      reservationId: r.id, outcome: 'orphaned', usage: { input: r.estimatedInputTokens, output: r.effectiveMaxTokens },
    }, now);
  }
  return changed || orphans.length > 0;
}

export function recordSoftUsage(ledger, { serverId, hostLabel, agentId, turnId, modelId, usage }, now) {
  const host = hostFor(ledger, serverId, hostLabel);
  const turn = JSON.stringify([agentId, turnId]);
  if (!host.protected || host.softTurns.includes(turn)) {
    return { recorded: false, shouldStop: false, fallbackModel: null, reason: null, ledger };
  }
  ledger.hosts[serverId] = host;
  host.lastKnownLabel = hostLabel;
  host.softTurns.push(turn);
  if (host.softTurns.length > SOFT_TURN_LIMIT) host.softTurns.splice(0, host.softTurns.length - SOFT_TURN_LIMIT);
  const observed = normalizeUsage(usage);
  const price = resolveModelPrice(modelId, ledger.settings);
  const reported = usage.cost?.total ?? usage.totalCostUsd;
  const cost = price.source !== 'custom' && reported > 0 ? reported : usageCostUsd(observed, price);
  const charge = recordCharge(host, now, modelId, observed, cost);
  const { exhausted } = remainingBudget(ledger, host, now);
  let reason = null;
  if (host.paused) reason = denial(host, modelId, 'paused', '已暂停模型中转。');
  else if (!modelAllowed(host, modelId)) reason = denial(host, modelId, 'model', `不允许使用模型 ${modelId}。`);
  else if (exhausted) reason = denial(host, modelId, 'quota', `${exhausted}已用尽。`, exhausted);
  const shouldStop = !!reason && ledger.settings.softGuardAutoStop;
  const fallbackModel = shouldStop && host.fallbackModel && modelAllowed(host, host.fallbackModel) ? host.fallbackModel : null;
  audit(ledger, now, { serverId, requestId: turnId, modelId }, 'soft', reason ?? '', charge);
  return { recorded: true, shouldStop, fallbackModel, reason, ledger };
}

function csvField(value) {
  let text = String(value);
  if (/^[\s\u0000-\u001f]*[=+@-]|^[\t\n\r]/u.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function exportCsv(ledger, serverId, now) {
  const rows = [['北京时间', '主机 ID', '主机名称', '请求 ID', '模型', '结果', '输入', '输出', '缓存读', '缓存写', '总 Token', '费用 USD', '保守估算', '说明']];
  for (const row of ledger.audit) {
    if (serverId && row.serverId !== serverId) continue;
    const host = ledger.hosts[row.serverId];
    const time = new Date(Date.parse(row.at) + 8 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
    rows.push([time, row.serverId, host?.alias || host?.lastKnownLabel || '', row.requestId, row.modelId, row.outcome,
      row.inputTokens, row.outputTokens, row.cacheReadTokens, row.cacheWriteTokens, row.totalTokens,
      row.costUsd, row.conservativeFallback ? '是' : '否', row.message]);
  }
  const csv = `\uFEFF${rows.map((row) => row.map(csvField).join(',')).join('\r\n')}\r\n`;
  return { filename: `relay-quota-${beijingDayKey(now)}.csv`, csv };
}
