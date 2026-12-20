import { defineRpc } from '@omp-desktop/plugin/server';
import { z } from 'zod';
import { ActionSchema, IdSchema, LedgerSchema } from './domain.mjs';

const empty = z.strictObject({});
const ledger = LedgerSchema;
const serverId = IdSchema;
const hostLabel = z.string();
const count = z.int().nonnegative();
const cost = z.number().nonnegative();
const catalogCost = z.object({ input: cost, output: cost, cacheRead: cost.optional(), cacheWrite: cost.optional() }).nullish();
const body = z.looseObject({
  modelId: IdSchema, context: z.looseObject({ messages: z.array(z.unknown()) }),
  options: z.looseObject({ maxTokens: z.int().positive().nullish(), serviceTier: z.string().nullish() }).optional(),
});
const usage = z.looseObject({
  input: count.optional(), output: count.optional(), cacheRead: count.optional(), cacheWrite: count.optional(),
  inputTokens: count.optional(), outputTokens: count.optional(), cacheReadTokens: count.optional(), cacheWriteTokens: count.optional(),
  totalTokens: count.optional(), conservativeFallback: z.boolean().optional(),
  totalCostUsd: cost.nullish(), cost: z.object({ total: cost.optional() }).nullish(),
});

export const getGuardState = defineRpc({
  name: 'relay-quota-guard.get-state', input: empty, output: z.strictObject({ ledger, serverNow: z.iso.datetime() }),
});
export const mutateGuardPolicy = defineRpc({
  name: 'relay-quota-guard.mutate', input: ActionSchema, output: z.strictObject({ ledger }),
});
export const authorizeBridgeRpc = defineRpc({
  name: 'relay-quota-guard.authorize',
  input: z.strictObject({ serverId, hostLabel, requestId: IdSchema, body, catalogCost }),
  output: z.discriminatedUnion('allowed', [
    z.strictObject({ allowed: z.literal(true), reservationId: IdSchema.nullable(), rewrittenBody: body.optional(), estimatedInputTokens: count, ledger }),
    z.strictObject({ allowed: z.literal(false), status: z.int().min(400).max(599), errorType: z.string(), message: z.string(), ledger }),
  ]),
});
export const settleBridgeRpc = defineRpc({
  name: 'relay-quota-guard.settle',
  input: z.strictObject({
    reservationId: IdSchema, outcome: z.enum(['completed', 'aborted_after_dispatch', 'cancelled_before_dispatch']),
    usage: usage.nullish(), catalogCost, errorMessage: z.string().nullish(),
  }),
  output: z.strictObject({ settled: z.boolean(), ledger }),
});
export const recordSoftUsageRpc = defineRpc({
  name: 'relay-quota-guard.record-soft',
  input: z.strictObject({ serverId, hostLabel, agentId: IdSchema, turnId: IdSchema, modelId: IdSchema, usage }),
  output: z.strictObject({
    recorded: z.boolean(), shouldStop: z.boolean(), fallbackModel: IdSchema.nullable(), reason: z.string().nullable(), ledger,
  }),
});
export const exportCsvRpc = defineRpc({
  name: 'relay-quota-guard.export-csv', input: z.strictObject({ serverId: serverId.nullish() }),
  output: z.strictObject({ filename: z.string(), csv: z.string() }),
});
export const readOriginalRpc = defineRpc({ name: 'relay-quota-guard.read-original', input: empty, output: z.string() });
