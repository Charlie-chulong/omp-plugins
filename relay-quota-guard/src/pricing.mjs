export const DEFAULT_USD_TO_CNY_RATE = 7.25;
export const DEFAULT_TIER_MULTIPLIERS = Object.freeze({ fast: 2, ultrafast: 6, priority: 6 });
export const DEFAULT_FALLBACK_PRICE = Object.freeze({ input: 5, output: 25, cacheRead: 5, cacheWrite: 5 });

// USD / 1M tokens. Reference rates from the OMP model catalog, not a billing API.
// A missing cache rate means budgeting those tokens as ordinary input, not free usage.
const prices = {};
function register(providers, models, input, output, cacheRead = input, cacheWrite = input) {
  const price = Object.freeze({ input, output, cacheRead, cacheWrite });
  for (const provider of providers.split(' ')) {
    for (const id of models.split(' ')) prices[`${provider}/${id}`] = price;
  }
}

const openai = 'openai openai-codex';
register(openai, 'gpt-6.3-astra gpt-6.2-astra', 8, 40, 0.4, 10);
register(openai, 'gpt-6.2-sol gpt-6.1-sol', 2, 10, 0.1, 2.5);
register(openai, 'gpt-6.1-terra', 1, 5, 0.05, 1.25);
register(openai, 'gpt-6-astra', 10, 50, 1, 12.5);
register(openai, 'gpt-6-sol', 2, 10, 0.2, 2.5);
register(openai, 'gpt-6-luna', 0.1, 0.5, 0.01, 0.125);
register(openai, 'gpt-5.6 gpt-5.6-sol gpt-5.6-sol-pro', 4, 20, 0.4, 5);
register(openai, 'gpt-5.6-terra gpt-5.6-terra-pro', 2, 12, 0.2, 2.5);
register(openai, 'gpt-5.6-luna gpt-5.6-luna-pro', 0.2, 1.2, 0.02, 0.25);
register(openai, 'gpt-5.6-cyber', 12.5, 75, 1.25, 15.625);
register(openai, 'gpt-5.5', 5, 30, 0.5);
register(openai, 'gpt-5.4-pro gpt-5.5-pro', 30, 180);
register(openai, 'gpt-5.4', 2.5, 15, 0.25);
register(openai, 'gpt-5.4-mini', 0.75, 4.5, 0.075);
register(openai, 'gpt-5.4-nano', 0.2, 1.25, 0.02);
register(openai, 'gpt-5.3-codex gpt-5.3-codex-spark gpt-5.3-chat-latest gpt-5.2 gpt-5.2-codex gpt-5.2-chat-latest', 1.75, 14, 0.175);
register(openai, 'gpt-5.2-pro', 21, 168);
register(openai, 'gpt-5 gpt-5-codex gpt-5-chat-latest gpt-5.1 gpt-5.1-codex gpt-5.1-codex-max gpt-5.1-chat-latest', 1.25, 10, 0.125);
register(openai, 'gpt-5-mini gpt-5.1-codex-mini', 0.25, 2, 0.025);
register(openai, 'gpt-5-nano', 0.05, 0.4, 0.005);
register(openai, 'gpt-5-pro', 15, 120);
register(openai, 'o3 o4-mini-deep-research', 2, 8, 0.5);
register(openai, 'o3-mini', 1.1, 4.4, 0.55);
register(openai, 'o3-pro', 20, 80);
register(openai, 'o3-deep-research', 10, 40, 2.5);
register(openai, 'o4-mini', 1.1, 4.4, 0.275);
register(openai, 'gpt-4o', 2.5, 10, 1.25);
register(openai, 'gpt-4o-mini', 0.15, 0.6, 0.075);
register(openai, 'gpt-4.1', 2, 8, 0.5);
register(openai, 'gpt-4.1-mini', 0.4, 1.6, 0.1);

register('anthropic', 'claude-opus-4 claude-opus-4-1', 15, 75, 1.5, 18.75);
register('anthropic', 'claude-opus-4-5 claude-opus-4-6 claude-opus-4-7 claude-opus-4-8', 5, 25, 0.5, 6.25);
register('anthropic', 'claude-sonnet-4 claude-sonnet-4-5 claude-sonnet-4-6 claude-3-7-sonnet', 3, 15, 0.3, 3.75);
register('anthropic', 'claude-haiku-4-5', 1, 5, 0.1, 1.25);
register('anthropic', 'claude-3-5-haiku', 0.8, 4, 0.08, 1);

register('google', 'gemini-4-neon', 3, 15, 0.15);
register('google', 'gemini-4-argon gemini-4-carbon', 2, 10, 0.1);
register('google', 'gemini-4-hydrogen', 1.5, 7.5, 0.075);
register('google', 'gemini-3.8-flash gemini-3.7-flash gemini-3.6-flash', 0.75, 3.75, 0.075);
register('google', 'gemini-3.5-flash', 1.5, 9, 0.15);
register('google', 'gemini-3.5-flash-lite gemini-2.5-flash', 0.3, 2.5, 0.03);
register('google', 'gemini-3.1-flash-lite gemini-3.1-flash-lite-preview', 0.25, 1.5, 0.025);
register('google', 'gemini-3.1-pro gemini-3.1-pro-preview gemini-3-pro gemini-3-pro-preview', 2, 12, 0.2);
register('google', 'gemini-3-flash gemini-3-flash-preview', 0.5, 3, 0.05);
register('google', 'gemini-2.5-pro', 1.25, 10, 0.125);
register('google', 'gemini-2.5-flash-lite', 0.1, 0.4, 0.01);

register('deepseek', 'deepseek-v4-pro', 1.32, 3.96, 0.044);
register('deepseek', 'deepseek-flash deepseek-v4-flash deepseek-v4-flash-vision-exp', 0.3, 1.2, 0.006);
register('deepseek', 'deepseek-chat deepseek-v3 deepseek-v3.2', 0.28, 0.42, 0.028);
register('deepseek', 'deepseek-reasoner deepseek-r1', 0.55, 2.19, 0.14);
register('qwen', 'qwen-max', 1.04, 4.16, 0.208);
register('qwen', 'qwen-plus', 0.26, 0.78, 0.052, 0.325);
register('qwen', 'qwen-turbo', 0.0325, 0.13, 0.0065);
register('qwen', 'qwen3-coder', 0.3, 1, 0.1);
register('qwen', 'qwen3-coder-plus', 0.65, 3.25, 0.13, 0.8125);
register('qwen', 'qwen3-coder-flash', 0.195, 0.975, 0.039, 0.24375);
register('qwen', 'qwen3-coder-next', 0.12, 0.8, 0.07);
register('qwen', 'qwen3-max qwen3-max-thinking', 0.78, 3.9, 0.156, 0.975);
register('qwen', 'qwen3.5-plus', 0.3, 1.8, 0.3, 0.375);
register('qwen', 'qwen3.6-plus', 0.325, 1.95, 0.325, 0.40625);
register('qwen', 'qwen3.6-flash', 0.1875, 1.125, 0.1875, 0.234375);
register('cursor', 'composer-2.5', 0.5, 2.5, 0.2);
register('cursor', 'composer-2.5-fast', 3, 15, 0.5);
register('cursor', 'claude-opus-4-6 claude-opus-4-7 claude-opus-4-8', 5, 25, 0.5, 6.25);
register('cursor', 'claude-sonnet-4-6', 3, 15, 0.3, 3.75);
register('cursor', 'gpt-5.4', 2.5, 15, 0.25);
register('cursor', 'gpt-5.5', 5, 30, 0.5);
register('cursor', 'gemini-4-carbon gemini-4-argon', 2, 10, 0.1);
export const BUILTIN_MODEL_PRICES = Object.freeze(prices);

function positive(rate) {
  return Number.isFinite(rate) && rate > 0;
}

export function resolveModelPrice(modelId, { customModelPrices, catalogCost, unpricedFallback } = {}) {
  const id = modelId.replace(/-(?:wm|\d{8}|\d{4}-\d{2}-\d{2})$/, '');
  const alias = id.replace(/^(?:google-ai-ultra|antigravity|google-gemini-cli)\/gemini-/, 'google/gemini-');
  const candidates = [
    ['custom', customModelPrices?.[modelId]],
    ['catalog', catalogCost],
    ['builtin', prices[alias]],
    ['fallback', unpricedFallback],
    ['fallback', DEFAULT_FALLBACK_PRICE],
  ];
  const [source, rate] = candidates.find(([, item]) => positive(item?.input) && positive(item?.output));
  const { input, output, cacheRead, cacheWrite } = rate;
  return { input, output, cacheRead: cacheRead ?? input, cacheWrite: cacheWrite ?? input, source };
}

export function tierMultiplier(serviceTier, multipliers = DEFAULT_TIER_MULTIPLIERS) {
  const tier = String(serviceTier ?? '').toLowerCase();
  if (!Object.hasOwn(DEFAULT_TIER_MULTIPLIERS, tier)) return 1;
  return positive(multipliers[tier]) ? multipliers[tier] : DEFAULT_TIER_MULTIPLIERS[tier];
}

const imagePrefix = /^data:image\/[^,]+;base64,/i;
const inlineImage = value => typeof value === 'string' && imagePrefix.test(value);

function imageBlock(value) {
  return value.type === 'image' || value.type === 'image_url' || value.type === 'input_image' ||
    (typeof value.mimeType === 'string' && value.mimeType.startsWith('image/') && value.data) ||
    inlineImage(value.url) || inlineImage(value.image_url);
}

export function countImageBlocks(value) {
  if (!value || typeof value !== 'object') return 0;
  if (imageBlock(value)) return 1;
  let count = 0;
  for (const child of Object.values(value)) count += countImageBlocks(child);
  return count;
}

function omitImagePayload(key, value) {
  if ((key === 'url' || key === 'image_url') && inlineImage(value)) return imagePrefix.exec(value)[0];
  if (key === 'data' && typeof value === 'string' && imageBlock(this)) return '';
  if (key === 'source' && typeof value?.data === 'string' && imageBlock(this)) return { ...value, data: '' };
  return value;
}

const encoder = new TextEncoder();
export function estimateInputTokens(context, imageCount = countImageBlocks(context)) {
  const bytes = encoder.encode(JSON.stringify(context, imageCount ? omitImagePayload : undefined)).byteLength;
  return Math.max(1, Math.ceil(bytes / 2.5)) + imageCount * 1600;
}

const tokens = (value) => Number.isSafeInteger(value) && value > 0 ? value : 0;
export function normalizeUsage(usage = {}) {
  const input = tokens(usage.input ?? usage.inputTokens) + tokens(usage.orchestration?.input);
  const output = tokens(usage.output ?? usage.outputTokens) + tokens(usage.orchestration?.output);
  const cacheRead = tokens(usage.cacheRead ?? usage.cacheReadTokens) + tokens(usage.orchestration?.cacheRead);
  const cacheWrite = tokens(usage.cacheWrite ?? usage.cacheWriteTokens);
  const totalTokens = Math.max(tokens(usage.totalTokens), input + output + cacheRead + cacheWrite);
  return { input, output, cacheRead, cacheWrite, totalTokens };
}

// Keep sub-cent charges across summation/subtraction, including cheap cache hits.
export const roundUsd = (value) => Math.round(value * 1e12) / 1e12;

export function usageCostUsd(usage, price, multiplier = 1) {
  const { input, output, cacheRead, cacheWrite, totalTokens } = normalizeUsage(usage);
  const unclassified = totalTokens - input - output - cacheRead - cacheWrite;
  const amount = (input * price.input + output * price.output + cacheRead * (price.cacheRead ?? price.input) +
    cacheWrite * (price.cacheWrite ?? price.input) + unclassified * Math.max(price.input, price.output)) * multiplier / 1_000_000;
  return totalTokens ? Math.max(1e-12, roundUsd(amount)) : 0;
}

export function outputLimits({ requestedMaxTokens, maxOutputTokensPerRequest, minOutputTokensFloor }) {
  const requested = requestedMaxTokens ?? maxOutputTokensPerRequest ?? 8192;
  const target = Math.min(requested, maxOutputTokensPerRequest ?? Infinity);
  return { target, floor: Math.min(minOutputTokensFloor, target) };
}

export function calculateReservation(input) {
  const { estimatedInputTokens, remainingTokens, remainingCostUsd, price, multiplier } = input;
  const { target, floor } = outputLimits(input);
  const cap = Math.min(target, remainingTokens - estimatedInputTokens);
  if (!Number.isSafeInteger(cap) || cap < floor) return null;
  const cost = (output) => usageCostUsd({ input: estimatedInputTokens, output }, price, multiplier);
  let effectiveMaxTokens = cap;
  if (cost(cap) > remainingCostUsd) {
    // Search against the same rounded USD charge used at settlement; dividing a
    // decimal remainder by a unit rate can reject an exact-fit final token.
    let low = floor;
    let high = cap - 1;
    if (cost(low) > remainingCostUsd) return null;
    while (low < high) {
      const mid = low + Math.ceil((high - low) / 2);
      if (cost(mid) <= remainingCostUsd) low = mid;
      else high = mid - 1;
    }
    effectiveMaxTokens = low;
  }
  return { effectiveMaxTokens, reservedTokens: estimatedInputTokens + effectiveMaxTokens, reservedCostUsd: cost(effectiveMaxTokens) };
}
