import { defineAttachmentSource, defineRpc, PluginAttachmentSearchPayloadSchema } from '@omp-desktop/plugin/server';
import { z } from 'zod';
import { ChangeSchema, CountSchema, LibrarySchema, PromptIdSchema } from './domain.mjs';

const empty = z.strictObject({});
export const getLibrary = defineRpc({ name: 'prompt-library.get', input: empty, output: LibrarySchema });
export const changeLibrary = defineRpc({
  name: 'prompt-library.change',
  input: ChangeSchema,
  output: z.strictObject({
    library: LibrarySchema,
    id: PromptIdSchema.optional(),
    added: CountSchema.optional(),
    skipped: CountSchema.optional(),
  }),
});
export const readOriginal = defineRpc({ name: 'prompt-library.read-original', input: empty, output: z.string() });
export const attachmentSearch = defineRpc({
  name: 'prompt-library.attachment-search',
  input: z.strictObject({ query: z.string({ error: '搜索词应为文字。' }) }),
  output: PluginAttachmentSearchPayloadSchema,
});
export const attachmentSource = defineAttachmentSource({
  id: 'prompts',
  title: '提示词库',
  icon: 'BookOpen',
  pickerTitle: '选择要挂载的提示词',
  searchPlaceholder: '搜索标题、正文、分类、标签或来源',
  search: attachmentSearch,
});
