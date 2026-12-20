import { normalizeUsage } from './pricing.mjs';

function upperBound(previous, next) {
  return normalizeUsage({
    input: Math.max(previous.input, next.input),
    output: Math.max(previous.output, next.output),
    cacheRead: Math.max(previous.cacheRead, next.cacheRead),
    cacheWrite: Math.max(previous.cacheWrite, next.cacheWrite),
    totalTokens: Math.max(previous.totalTokens, next.totalTokens),
  });
}

export function createPiNativeSseUsageTracker({ estimatedInputTokens = 0 } = {}) {
  const decoder = new TextDecoder();
  let pending = '';
  let observedUsage = normalizeUsage();
  let terminalUsage = null;
  let errorMessage = null;
  let reason = null;
  let finished = false;

  function consumeLine(line) {
    if (!line.startsWith('data:') || terminalUsage) return;
    const data = line.slice(5).trim();
    if (!data || data === '[DONE]') return;
    let event;
    try {
      event = JSON.parse(data);
    } catch {
      // A truncated line is not evidence of completion. Retain earlier observations.
      return;
    }
    if (event?.partial?.usage) observedUsage = upperBound(observedUsage, normalizeUsage(event.partial.usage));
    if (event?.type !== 'done' && event?.type !== 'error') return;
    const message = event.type === 'done' ? event.message : event.error;
    if (event.type === 'error') errorMessage = message?.errorMessage ?? event.errorMessage ?? '推理失败';
    const usage = normalizeUsage(message?.usage ?? {});
    if (usage.totalTokens > 0) {
      terminalUsage = usage;
      observedUsage = upperBound(observedUsage, usage);
    }
  }

  function pushChunk(chunk) {
    if (finished) return;
    const text = typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
    // A bridge frame is not an SSE event: even the CR and LF can be separated.
    let start = 0;
    for (let end = text.indexOf('\n'); end !== -1; end = text.indexOf('\n', start)) {
      consumeLine(pending + text.slice(start, end));
      pending = '';
      start = end + 1;
    }
    pending += text.slice(start);
  }

  function getSummary() {
    const completed = terminalUsage !== null;
    const usage = terminalUsage ?? upperBound(observedUsage, normalizeUsage({ input: estimatedInputTokens }));
    return {
      completed, conservativeFallback: !completed, reason, errorMessage,
      observedUsage: { ...observedUsage }, settlementUsage: { ...usage, conservativeFallback: !completed },
    };
  }

  return {
    pushChunk,
    markErrorFrame(message) { if (!finished) errorMessage = message; },
    finish(endReason) {
      if (!finished) {
        consumeLine(pending + decoder.decode());
        pending = '';
        reason = endReason;
        finished = true;
      }
      return getSummary();
    },
    getSummary,
  };
}
