import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateReservation, countImageBlocks, estimateInputTokens,
  resolveModelPrice, tierMultiplier, usageCostUsd,
} from '../src/pricing.mjs';
import { createPiNativeSseUsageTracker } from '../src/sse-usage.mjs';

const frame = (event) => `data: ${JSON.stringify(event)}\r\n\r\n`;
const partial = (usage) => frame({ type: 'text_delta', partial: { usage } });

test('128 KiB 边界切断 UTF-8 汉字，按两字节继续送入，仍识别终态而非估算值', () => {
  const tracker = createPiNativeSseUsageTracker({ estimatedInputTokens: 500 });
  const header = ': keepalive\r\n\r\n' + partial({ input: 27, output: 1 }) + 'data: {"type":"done","message":{"text":"';
  const bytes = Buffer.from(header + 'a'.repeat(128 * 1024 - Buffer.byteLength(header) - 1) +
    '中转计费","usage":{"input":30,"output":8,"cacheRead":20,"cacheWrite":2}}}\r\n\r\ndata: [DONE]\n\n');
  tracker.pushChunk(bytes.subarray(0, 128 * 1024));
  assert.equal(tracker.getSummary().observedUsage.input, 27);
  for (let i = 128 * 1024; i < bytes.length; i += 2) tracker.pushChunk(bytes.subarray(i, i + 2));
  const result = tracker.finish('end');
  assert.equal(result.completed, true);
  assert.deepEqual(result.settlementUsage, {
    input: 30, output: 8, cacheRead: 20, cacheWrite: 2, totalTokens: 60, conservativeFallback: false,
  });
});

test('无换行的 error 终态保留实际用量，重复结束和迟到的帧不改变账单', () => {
  const tracker = createPiNativeSseUsageTracker({ estimatedInputTokens: 99 });
  const event = frame({ type: 'error', error: { errorMessage: '超时', usage: { input: 8, output: 3 } } }).trimEnd();
  for (let i = 0; i < event.length; i += 2) tracker.pushChunk(event.slice(i, i + 2));
  const result = tracker.finish('end');
  assert.equal(result.completed, true);
  assert.equal(result.errorMessage, '超时');
  assert.equal(result.settlementUsage.totalTokens, 11);
  tracker.pushChunk(partial({ input: 900 }));
  assert.deepEqual(tracker.finish('aborted'), result);
});

test('中途断流、截断 JSON 及 [DONE] 单独出现都不能免单；累计快照逐项取上界', () => {
  const tracker = createPiNativeSseUsageTracker({ estimatedInputTokens: 110 });
  tracker.pushChunk(': keepalive\n' + partial({ input: 90, output: 3, cacheRead: 80 }));
  tracker.pushChunk(partial({ input: 30, output: 9, cacheWrite: 4 }) + 'data: [DONE]\r');
  tracker.pushChunk('\n\ndata: {"type":"done","message":');
  tracker.markErrorFrame('source_disconnect');
  const result = tracker.finish('error');
  assert.equal(result.errorMessage, 'source_disconnect');
  assert.equal(result.completed, false);
  assert.equal(result.observedUsage.totalTokens, 183);
  assert.deepEqual(result.settlementUsage, {
    input: 110, output: 9, cacheRead: 80, cacheWrite: 4, totalTokens: 203, conservativeFallback: true,
  });
});

test('上游仅发送 error 信封或空终态时，不丢失超过预估的已观测输入和总量', () => {
  const tracker = createPiNativeSseUsageTracker({ estimatedInputTokens: 5 });
  tracker.pushChunk(partial({ input: 7, totalTokens: 200 }));
  tracker.pushChunk(frame({ type: 'error', errorMessage: '上游连接中断' }));
  const result = tracker.finish('end');
  assert.equal(result.conservativeFallback, true);
  assert.equal(result.settlementUsage.input, 7);
  assert.equal(result.settlementUsage.totalTokens, 200);
  const empty = createPiNativeSseUsageTracker({ estimatedInputTokens: 120 });
  empty.pushChunk(frame({ type: 'done', message: { usage: { input: 0, output: 0 } } }));
  assert.equal(empty.finish('end').settlementUsage.input, 120);
});

test('按上下文 UTF-8 字节加递归图片块预估，包括工具消息中的多层图片', () => {
  const context = {
    systemPrompt: ['严谨'], messages: [{ role: 'toolResult', content: [
      { type: 'text', text: '内容' }, { type: 'image', data: 'abc', mimeType: 'image/png' },
      { wrapper: [{ type: 'input_image' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,abc' } }] },
    ] }], tools: [{ name: '图片说明' }],
  };
  assert.equal(countImageBlocks(context), 3);
  const text = JSON.stringify(context).replaceAll('abc', '');
  assert.equal(estimateInputTokens(context), Math.ceil(Buffer.byteLength(text) / 2.5) + 4800);
});

test('1 MiB 截图只按图片估算，保留普通文本与原始请求', () => {
  const data = Buffer.alloc(1024 * 1024).toString('base64');
  const url = `data:image/png;base64,${data}`;
  for (const block of [
    { type: 'image', data }, { type: 'image', source: { type: 'base64', data } },
    { type: 'input_image', image_url: url }, { type: 'image_url', image_url: { url } },
    { mimeType: 'image/png', data }, { url },
  ]) {
    const before = structuredClone(block);
    const estimate = estimateInputTokens([block]);
    assert(estimate >= 1600 && estimate < 1700, `截图估算 ${estimate}`);
    assert.deepEqual(block, before);
  }
  const text = { data: '普通数据', text: url, url: 'https://example.org/image' };
  assert.equal(estimateInputTokens(text), Math.ceil(Buffer.byteLength(JSON.stringify(text)) / 2.5));
});

test('缓存缺价按输入计，显式零价不被覆盖', () => {
  const price = { input: 2, output: 5, cacheRead: null };
  assert.equal(usageCostUsd({ input: 1, cacheRead: 2, cacheWrite: 3 }, price), 0.000012);
  const free = resolveModelPrice('test/model', { catalogCost: { ...price, cacheRead: 0, cacheWrite: 0 } });
  assert.equal(usageCostUsd({ input: 1, cacheRead: 2, cacheWrite: 3 }, free), 0.000002);
});

test('定价优先级：自定义覆盖目录，目录零价不能遮蔽内置价或绕过未知模型计费', () => {
  const id = 'openai-codex/gpt-6.3-astra';
  const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const catalogCost = { input: 3, output: 6 };
  assert.equal(resolveModelPrice(id, { catalogCost: zero }).source, 'builtin');
  assert.equal(resolveModelPrice(id, { catalogCost }).source, 'catalog');
  assert.equal(resolveModelPrice(id, { catalogCost, customModelPrices: { [id]: { input: 7, output: 21 } } }).output, 21);
  const unknown = resolveModelPrice('x/not-listed', { catalogCost: zero, unpricedFallback: zero });
  assert.equal(unknown.source, 'fallback');
  assert.equal(usageCostUsd({ input: 1_000_000, output: 1_000_000 }, unknown), 30);
  assert.equal(usageCostUsd({ cacheRead: 10, cacheWrite: 10 }, unknown), 0.0001);
  assert.equal(usageCostUsd({ totalTokens: 300 }, unknown), 0.0075);
});

test('模型缓存单价、加速倍率、自定义倍率和编排 Token 按各自维度计费', () => {
  const price = resolveModelPrice('anthropic/claude-sonnet-4-6');
  const usage = { input: 90, output: 10, cacheRead: 1000, cacheWrite: 100, orchestration: { input: 10 } };
  assert.equal(usageCostUsd(usage, price, tierMultiplier('fast')), 0.00225);
  assert.equal(usageCostUsd(usage, price, tierMultiplier('ultrafast')), 0.00675);
  assert.equal(usageCostUsd(usage, price, tierMultiplier('priority')), 0.00675);
  assert.equal(usageCostUsd(usage, price, tierMultiplier('priority', { priority: 3 })), 0.003375);
});

test('Token 和美元同时接近上限时，精确允许最后一个可负担 Token，低于底线拒绝', () => {
  const input = {
    estimatedInputTokens: 25, requestedMaxTokens: 1000, maxOutputTokensPerRequest: 300,
    minOutputTokensFloor: 64, remainingTokens: 130, remainingCostUsd: 0.00345,
    price: resolveModelPrice('another/unknown'), multiplier: 2,
  };
  assert.deepEqual(calculateReservation(input), { effectiveMaxTokens: 64, reservedTokens: 89, reservedCostUsd: 0.00345 });
  assert.equal(calculateReservation({ ...input, remainingCostUsd: 0.00344999 }), null);
  assert.equal(calculateReservation({ ...input, remainingCostUsd: 1 }).effectiveMaxTokens, 105);
  assert.equal(calculateReservation({ ...input, remainingCostUsd: 1, remainingTokens: 500 }).effectiveMaxTokens, 300);
});
