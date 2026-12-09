import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { errorMessage } from './client-store.mjs';
import { extractVariables } from './domain.mjs';
import { Icon } from './ui.jsx';

function initialDraft(prompt, defaultCategory) {
  return {
    title: prompt?.title ?? '',
    category: prompt?.category ?? defaultCategory ?? '',
    tags: prompt?.tags ?? [],
    sourceNote: prompt?.sourceNote ?? '',
    content: prompt?.content ?? '',
  };
}

function appendTags(tags, text) {
  const collected = new Set(tags);
  for (const part of text.split(/[,，]/)) {
    const tag = part.trim();
    if (tag) collected.add(tag);
  }
  return [...collected];
}

export function PromptEditor({ prompt, categories, defaultCategory, onSave, onCancel, onDirtyChange, onBusyChange }) {
  const [original] = useState(() => initialDraft(prompt, defaultCategory));
  const [draft, setDraft] = useState(original);
  const [newCategory, setNewCategory] = useState(null);
  const [tagInput, setTagInput] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const composing = useRef(false);
  const categoryInput = useRef(null);
  const tagInputId = useId();
  const contentId = useId();
  const variables = useMemo(() => extractVariables(draft.content), [draft.content]);
  const creatingCategory = newCategory !== null;
  const dirty = draft.title !== original.title || draft.category !== original.category ||
    draft.content !== original.content || draft.sourceNote !== original.sourceNote ||
    draft.tags.length !== original.tags.length || draft.tags.some((tag, index) => tag !== original.tags[index]) ||
    creatingCategory || Boolean(tagInput.trim());
  const categoryMissing = draft.category !== '' && !categories.includes(draft.category);

  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { categoryInput.current?.focus(); }, [creatingCategory]);

  function update(field, value) {
    setDraft(current => ({ ...current, [field]: value }));
    setError('');
  }

  async function submit(event) {
    event.preventDefault();
    if (saving.current || composing.current) return;
    if (!draft.title.trim() || !draft.content.trim()) {
      setError('请填写标题和正文。');
      return;
    }
    if (newCategory === null && categoryMissing) {
      setError('原分类已移除，请选择一个现有分类或新建分类。');
      return;
    }
    const category = newCategory?.trim();
    if (newCategory !== null && !category) {
      setError('请输入新分类的名称。');
      return;
    }
    saving.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setError('');
    try {
      const next = { ...draft, tags: appendTags(draft.tags, tagInput) };
      if (category) next.category = category;
      await onSave({ draft: next, ...(category ? { newCategory: category } : {}) });
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      saving.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  function addTags(text) {
    setDraft(current => ({ ...current, tags: appendTags(current.tags, text) }));
    setError('');
  }

  function updateTagInput(text) {
    const separator = Math.max(text.lastIndexOf(','), text.lastIndexOf('，'));
    if (!composing.current && separator >= 0) {
      addTags(text.slice(0, separator));
      setTagInput(text.slice(separator + 1));
    } else {
      setTagInput(text);
      setError('');
    }
  }

  function handleTagKey(event) {
    if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (!['Enter', ',', '，'].includes(event.key)) return;
    event.preventDefault();
    addTags(tagInput);
    setTagInput('');
  }

  return (
    <form className="pl-main-editor" onSubmit={submit} aria-label={prompt ? '编辑提示词' : '新建提示词'} aria-busy={busy}>
      <fieldset className="pl-main-edit-fields" disabled={busy}>
        <label className="pl-main-field">
          <span>标题 <span className="pl-muted">（必填）</span></span>
          <input autoFocus required value={draft.title} onChange={event => update('title', event.currentTarget.value)} />
        </label>
        <div className="pl-main-field">
          {newCategory === null ? (
            <div className="pl-main-field-row">
              <label className="pl-main-field">
                <span>分类</span>
                <select value={draft.category} onChange={event => update('category', event.currentTarget.value)}>
                  <option value="">未分类</option>
                  {categoryMissing && <option value={draft.category} disabled>{draft.category}（已移除）</option>}
                  {categories.map(category => <option key={category} value={category}>{category}</option>)}
                </select>
              </label>
              <button type="button" onClick={() => { setNewCategory(''); setError(''); }}><Icon name="plus" /> 新建分类</button>
            </div>
          ) : (
            <div className="pl-main-field-row">
              <label className="pl-main-field">
                <span>新分类名称 <span className="pl-muted">（必填）</span></span>
                <input ref={categoryInput} required value={newCategory} onChange={event => { setNewCategory(event.currentTarget.value); setError(''); }} />
              </label>
              <button type="button" onClick={() => { setNewCategory(null); setError(''); }}>选择已有分类</button>
            </div>
          )}
        </div>
        <div className="pl-main-field">
          <label htmlFor={tagInputId}>标签</label>
          <div className="pl-main-tag-editor">
            {draft.tags.map(tag => (
              <span className="pl-chip pl-main-edit-tag" key={tag}>
                <span>{tag}</span>
                <button type="button" className="pl-icon-button" aria-label={`移除标签：${tag}`} title={`移除标签：${tag}`} onClick={() => update('tags', draft.tags.filter(item => item !== tag))}>
                  <Icon name="close" size={12} />
                </button>
              </span>
            ))}
            <input
              id={tagInputId}
              value={tagInput}
              aria-describedby={`${tagInputId}-hint`}
              placeholder="添加标签"
              onChange={event => updateTagInput(event.currentTarget.value)}
              onCompositionStart={() => { composing.current = true; }}
              onCompositionEnd={event => { composing.current = false; updateTagInput(event.currentTarget.value); }}
              onKeyDown={handleTagKey}
            />
          </div>
          <span id={`${tagInputId}-hint`} className="pl-main-hint">按 Enter 或输入逗号添加标签。</span>
        </div>
        <label className="pl-main-field">
          <span>来源备注</span>
          <textarea rows={2} value={draft.sourceNote} onChange={event => update('sourceNote', event.currentTarget.value)} />
        </label>
        <div className="pl-main-field">
          <label htmlFor={contentId}>正文 <span className="pl-muted">（必填）</span></label>
          <textarea id={contentId} className="pl-main-edit-content" required rows={8} value={draft.content} onChange={event => update('content', event.currentTarget.value)} aria-describedby={`${contentId}-hint`} />
          <span id={`${contentId}-hint`} className="pl-main-hint">用 <code>{'{{变量名}}'}</code> 留出可在复制时填写的位置。</span>
          {variables.length > 0 && <div className="pl-main-chip-row" role="group" aria-label="已识别的变量">{variables.map(variable => <code className="pl-chip" key={variable}>{variable}</code>)}</div>}
        </div>
      </fieldset>
      <div className="pl-main-editor-footer">
        {error && <p className="pl-error" role="alert">{error}</p>}
        <div className="pl-main-form-actions">
          <button type="button" onClick={onCancel} disabled={busy}>取消</button>
          <button type="submit" className="pl-primary" disabled={busy}>{busy ? '正在保存…' : '保存提示词'}</button>
        </div>
      </div>
    </form>
  );
}
