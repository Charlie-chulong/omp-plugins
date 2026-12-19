import { defineRpc } from "@omp-desktop/plugin";
import { z } from "zod";
import { manifestSchema } from "./manifest-schema.js";
import type { PetTeamCommand } from "./types.js";

const petId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,80}$/);
const pngDataUrl = z.string().startsWith("data:image/png;base64,");
const descriptor = manifestSchema.omit({ version: true, spritesheet: true }).extend({
  id: petId,
  description: z.string(),
  builtIn: z.boolean(),
  spriteUrl: pngDataUrl,
  previewUrl: pngDataUrl,
  sheetWidth: z.number().int().min(1).max(4096),
  sheetHeight: z.number().int().min(1).max(4096),
});

export const petListRpc = defineRpc({ name: "pet.list", input: z.object({}), output: z.array(descriptor) });
export const petImportRpc = defineRpc({ name: "pet.import", input: z.object({ directory: z.string().trim().min(1) }), output: descriptor });
export const petSelectedRpc = defineRpc({ name: "pet.selected", input: z.object({ id: petId }), output: descriptor });
export const petActivityRpc = defineRpc({ name: "pet.activity", input: z.object({ senderId: z.number().int(), activity: z.unknown() }), output: z.object({ revalidate: z.array(z.object({ serverId: z.string(), generation: z.string() })) }) });

const commandId = z.string().min(1).max(512);
const command = { id: commandId, serverId: commandId };
const teamCommand = { ...command, leadId: commandId };
export const petTeamCommandSchema = z.discriminatedUnion("kind", [
  z.object({ ...teamCommand, kind: z.literal("team.pause") }),
  z.object({ ...teamCommand, kind: z.literal("team.resume") }),
  z.object({ ...teamCommand, kind: z.literal("team.stop") }),
  z.object({ ...teamCommand, kind: z.literal("team.cancelWorker"), workerId: commandId }),
  z.object({
    ...teamCommand, kind: z.literal("team.sendMessage"), to: commandId,
    text: z.string().trim().min(1).max(2048), urgent: z.boolean().optional(),
  }),
  z.object({
    ...teamCommand, kind: z.literal("team.setNote"),
    key: z.string().trim().min(1).max(80), value: z.string().trim().min(1).max(4096),
  }),
  z.object({ ...teamCommand, kind: z.literal("team.deleteNote"), key: commandId }),
  z.object({
    ...command, kind: z.literal("agent.respondPermission"), agentId: commandId,
    requestId: commandId, allow: z.boolean(), optionId: z.string().optional(),
  }),
]) satisfies z.ZodType<PetTeamCommand>;

export const petPollCommandRpc = defineRpc({
  name: "pet.poll-command",
  input: z.object({ senderId: z.number().int(), serverIds: z.array(z.string()) }),
  output: z.object({ command: petTeamCommandSchema.nullable() }),
});

export const petCompleteCommandRpc = defineRpc({
  name: "pet.complete-command",
  input: z.object({
    senderId: z.number().int(),
    id: z.string(), ok: z.boolean(), message: z.string().optional(), error: z.string().optional(),
  }),
  output: z.object({ acknowledged: z.literal(true) }),
});
