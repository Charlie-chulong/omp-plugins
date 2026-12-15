import { defineRpc, PluginFileAttachmentItemSchema, PluginFileAttachmentReadSchema, PluginFileAttachmentChunkSchema } from '@omp-desktop/plugin/server';
import { z } from 'zod';

export const search = defineRpc({
  name: 'windows-chat-share.search',
  input: z.object({ query: z.string() }),
  output: z.object({ items: z.array(PluginFileAttachmentItemSchema) }),
});

export const readFile = defineRpc({
  name: 'windows-chat-share.read-file',
  input: PluginFileAttachmentReadSchema,
  output: PluginFileAttachmentChunkSchema,
});
