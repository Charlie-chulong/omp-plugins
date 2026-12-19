import { searchPrompts, UNCATEGORIZED } from './domain.mjs';
import { attachmentSearch, changeLibrary, getLibrary, readOriginal } from './rpc.mjs';
import { createPromptStore } from './store.mjs';

const ATTACHMENT_LIMIT = 30;

export default function setup(ctx) {
  const store = createPromptStore(ctx.native);
  ctx.handle(getLibrary, () => store.get());
  ctx.handle(changeLibrary, (action) => store.change(action));
  ctx.handle(readOriginal, () => store.readOriginal());
  ctx.handle(attachmentSearch, async ({ query }) => {
    const library = await store.get();
    const items = searchPrompts(library, query).slice(0, ATTACHMENT_LIMIT).map((prompt) => {
      const subtitle = [...prompt.tags, prompt.sourceNote].filter(Boolean).join(' · ');
      return {
        id: prompt.id,
        identifier: prompt.category || UNCATEGORIZED,
        title: prompt.title,
        // The desktop bridge turns explicit undefined into null, which the picker rejects.
        ...(subtitle ? { subtitle } : {}),
        url: `https://prompt-library.omp.local/prompts/${encodeURIComponent(prompt.id)}`,
        text: prompt.content,
        resourceType: 'prompt',
      };
    });
    return { items };
  });
}
