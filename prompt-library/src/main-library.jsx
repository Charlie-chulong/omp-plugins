import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { errorMessage } from './client-store.mjs';
import { extractVariables, searchPrompts } from './domain.mjs';
import { CategoryDialog, ConfirmDialog, downloadPrompt, ExportDialog, ImportDialog } from './main-dialogs.jsx';
import { PromptEditor } from './main-editor.jsx';
import { Icon } from './ui.jsx';

const views = [
  { id: 'all', label: '全部提示词', icon: 'list' },
  { id: 'pinned', label: '收藏置顶', icon: 'star' },
  { id: 'recent', label: '最近常用', icon: 'clock' },
];
const allFilters = { view: 'all', category: undefined, tag: undefined };
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const numberFormat = new Intl.NumberFormat('zh-CN');
const tagOrder = new Intl.Collator('zh-CN');

function categoryLabel(category) {
  return category || '未分类';
}

function readStats(prompts) {
  const counts = { all: prompts.length, pinned: 0, recent: 0 };
  const categories = new Map();
  const tags = new Set();
  for (const prompt of prompts) {
    if (prompt.pinned) counts.pinned++;
    if (prompt.lastUsedAt) counts.recent++;
    categories.set(prompt.category, (categories.get(prompt.category) ?? 0) + 1);
    for (const tag of prompt.tags) tags.add(tag);
  }
  return { counts, categories, tags: [...tags].sort(tagOrder.compare) };
}

function NavChoice({ icon, label, count, active, onClick }) {
  return (
    <button type="button" className="pl-main-nav-choice" aria-pressed={active} onClick={onClick} title={label}>
      <Icon name={icon} />
      <span className="pl-main-nav-label">{label}</span>
      <span className="pl-main-count">{numberFormat.format(count)}</span>
    </button>
  );
}

function Sidebar({ id, library, stats, filters, onView, onCategory, onTag, onManageCategory, onImport, onExport, onClose }) {
  return (
    <aside id={id} className="pl-main-side" aria-label="提示词库导航">
      <header className="pl-main-side-header">
        <span className="pl-main-brand-icon"><Icon name="book" size={18} /></span>
        <strong>提示词库</strong>
        <button type="button" className="pl-icon-button pl-main-side-close" aria-label="关闭筛选" onClick={onClose}><Icon name="close" /></button>
      </header>
      <nav className="pl-main-side-scroll" aria-label="提示词筛选">
        <div className="pl-main-nav-group">
          {views.map(view => <NavChoice key={view.id} {...view} count={stats.counts[view.id]} active={filters.category === undefined && filters.view === view.id} onClick={() => onView(view.id)} />)}
        </div>
        <section className="pl-main-nav-section" aria-label="分类">
          <div className="pl-main-nav-heading">
            <h2>分类</h2>
            <button type="button" className="pl-icon-button" aria-label="新建分类" title="新建分类" onClick={() => onManageCategory()}><Icon name="plus" size={15} /></button>
          </div>
          <div className="pl-main-nav-group">
            <NavChoice icon="folder" label="未分类" count={stats.categories.get('') ?? 0} active={filters.category === ''} onClick={() => onCategory('')} />
            {library.categories.map(category => (
              <div key={category} className="pl-main-category-row">
                <NavChoice icon="folder" label={category} count={stats.categories.get(category) ?? 0} active={filters.category === category} onClick={() => onCategory(category)} />
                <button type="button" className="pl-icon-button pl-main-category-action" aria-label={`编辑分类：${category}`} title={`编辑分类：${category}`} onClick={() => onManageCategory(category)}>
                  <Icon name="edit" size={13} />
                </button>
              </div>
            ))}
          </div>
        </section>
        <section className="pl-main-nav-section" aria-label="标签">
          <div className="pl-main-nav-heading"><h2>标签</h2></div>
          {stats.tags.length ? (
            <div className="pl-main-chip-row pl-main-tag-nav">
              {stats.tags.map(tag => <button key={tag} type="button" className="pl-chip pl-main-tag-filter" aria-pressed={filters.tag === tag} title={tag} onClick={() => onTag(tag)}>{tag}</button>)}
            </div>
          ) : <p className="pl-main-hint pl-main-tag-nav">暂无标签</p>}
        </section>
      </nav>
      <footer className="pl-main-side-footer">
        <button type="button" onClick={onImport}><Icon name="upload" size={15} /> 导入</button>
        <button type="button" onClick={onExport}><Icon name="download" size={15} /> 导出</button>
      </footer>
    </aside>
  );
}

function excerpt(content) {
  return content.length > 200 ? `${content.slice(0, 200).replace(/[\uD800-\uDBFF]$/, '')}…` : content;
}

function PromptRow({ prompt, active, pinBusy, onSelect, onPin, onCopy }) {
  return (
    <li className="pl-main-result" data-active={active || undefined}>
      <button type="button" className="pl-main-result-open" aria-current={active || undefined} onClick={onSelect}>
        <strong className="pl-main-result-title" title={prompt.title}>{prompt.title}</strong>
        <span className="pl-chip pl-main-result-category" title={categoryLabel(prompt.category)}>{categoryLabel(prompt.category)}</span>
        <span className="pl-main-excerpt">{excerpt(prompt.content)}</span>
        <span className="pl-main-result-meta">
          <span className="pl-main-result-source" title={prompt.sourceNote || undefined}>{prompt.sourceNote ? `来源：${prompt.sourceNote}` : '无来源备注'}</span>
          <span className="pl-main-use">{numberFormat.format(prompt.useCount)} 次使用</span>
        </span>
      </button>
      <div className="pl-main-result-actions">
        <button type="button" className="pl-icon-button pl-main-pin" aria-pressed={prompt.pinned} aria-label={`收藏置顶：${prompt.title}`} title={prompt.pinned ? '取消收藏置顶' : '收藏置顶'} disabled={pinBusy} onClick={onPin}>
          <Icon name={prompt.pinned ? 'star-filled' : 'star'} size={15} />
        </button>
        <button type="button" className="pl-icon-button" aria-label={`直接复制原文：${prompt.title}`} title="直接复制原文" onClick={onCopy}><Icon name="copy" size={15} /></button>
      </div>
    </li>
  );
}

function DateValue({ value }) {
  return value ? <time dateTime={value}>{dateFormat.format(new Date(value))}</time> : '尚未使用';
}

function PromptReader({ prompt, headingRef, pinBusy, duplicating, onEdit, onPin, onCopy, onDuplicate, onDelete, onExport, onTag }) {
  const variables = useMemo(() => extractVariables(prompt.content), [prompt.content]);
  const characters = useMemo(() => {
    let count = 0;
    for (let index = 0; index < prompt.content.length; index++, count++) {
      if (prompt.content.codePointAt(index) > 0xffff) index++;
    }
    return count;
  }, [prompt.content]);
  return (
    <article className="pl-main-reader">
      <header className="pl-main-reader-header">
        <div className="pl-main-reader-kicker">
          <span><Icon name="folder" size={14} /> {categoryLabel(prompt.category)}</span>
          {prompt.pinned && <span className="pl-main-pinned-label"><Icon name="star-filled" size={13} /> 收藏置顶</span>}
        </div>
        <h2 ref={headingRef} tabIndex={-1}>{prompt.title}</h2>
        <div className="pl-main-reader-actions" role="group" aria-label="提示词操作">
          <button type="button" className="pl-primary" onClick={() => onCopy(prompt)}><Icon name="copy" /> {variables.length ? '填空并复制' : '一键复制'}</button>
          {variables.length > 0 && <button type="button" onClick={() => onCopy(prompt, { raw: true })}>直接复制原文</button>}
          <button type="button" onClick={onEdit}><Icon name="edit" /> 编辑</button>
          <button type="button" className="pl-main-pin" aria-pressed={prompt.pinned} aria-label="收藏置顶" disabled={pinBusy} onClick={onPin}>
            <Icon name={prompt.pinned ? 'star-filled' : 'star'} /> {prompt.pinned ? '取消收藏' : '收藏置顶'}
          </button>
        </div>
      </header>
      <dl className="pl-main-reader-meta">
        <div className="pl-main-meta-wide">
          <dt>标签</dt>
          <dd>{prompt.tags.length ? <div className="pl-main-chip-row">{prompt.tags.map(tag => <button key={tag} type="button" className="pl-chip pl-main-tag-filter" onClick={() => onTag(tag)} title={`按标签筛选：${tag}`}>{tag}</button>)}</div> : '无'}</dd>
        </div>
        <div className="pl-main-meta-wide"><dt>来源备注</dt><dd className="pl-main-source-note">{prompt.sourceNote || '无'}</dd></div>
        <div><dt>使用次数</dt><dd>{numberFormat.format(prompt.useCount)} 次</dd></div>
        <div><dt>最近使用</dt><dd><DateValue value={prompt.lastUsedAt} /></dd></div>
        <div><dt>创建时间</dt><dd><DateValue value={prompt.createdAt} /></dd></div>
        <div><dt>最近修改</dt><dd><DateValue value={prompt.updatedAt} /></dd></div>
      </dl>
      <section className="pl-main-reader-content" aria-label="提示词正文">
        <div className="pl-main-content-heading">
          <h3>提示词正文</h3><span className="pl-main-use">{numberFormat.format(characters)} 个字符</span>
        </div>
        {variables.length > 0 && <div className="pl-main-chip-row" aria-label="提示词变量">{variables.map(variable => <code key={variable} className="pl-chip">{`{{${variable}}}`}</code>)}</div>}
        <pre>{prompt.content}</pre>
      </section>
      <footer className="pl-main-reader-actions pl-main-reader-footer" aria-label="管理此提示词">
        <button type="button" disabled={duplicating} onClick={onDuplicate}><Icon name="copy" /> {duplicating ? '正在创建副本…' : '另存为副本'}</button>
        <button type="button" onClick={onExport}><Icon name="download" /> 导出 Markdown</button>
        <button type="button" className="pl-danger" onClick={onDelete}><Icon name="trash" /> 删除</button>
      </footer>
    </article>
  );
}

export function MainLibrary({ library, change, onCopy, notify }) {
  const [filters, setFilters] = useState(allFilters);
  const { view, category, tag } = filters;
  const [query, setQuery] = useState('');
  const [queryComposition, setQueryComposition] = useState(null);
  const composingQuery = useRef(false);
  const [sortChoice, setSortChoice] = useState(null);
  const sort = sortChoice ?? (view === 'recent' ? 'recent' : 'modified');
  const [selectedId, setSelectedId] = useState(null);
  const [editor, setEditor] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [duplicating, setDuplicating] = useState(false);
  const [pins, setPins] = useState(() => new Set());
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const editorSequence = useRef(0);
  const resultsHeading = useRef(null);
  const detailHeading = useRef(null);
  const backButton = useRef(null);
  const resultsScroll = useRef(null);
  const sideId = useId();

  const stats = useMemo(() => readStats(library.prompts), [library.prompts]);
  const results = useMemo(() => searchPrompts(library, query, { ...filters, sort }), [library, query, filters, sort]);
  const current = results.find(prompt => prompt.id === selectedId) ?? results[0];
  const heading = category === undefined ? views.find(entry => entry.id === view).label : categoryLabel(category);
  const filtered = Boolean(query.trim() || tag !== undefined || category !== undefined || view !== 'all');
  const hasTextFilter = Boolean(query.trim() || tag !== undefined);

  useEffect(() => { if (resultsScroll.current) resultsScroll.current.scrollTop = 0; }, [query, view, category, tag, sort]);

  function clearEditor() {
    setEditor(null);
    setDirty(false);
  }

  function leaveEditor(next) {
    if (saving) return;
    if (editor && dirty) {
      setDialog({ kind: 'discard', next });
    } else {
      clearEditor();
      next();
    }
  }

  function focusResults() {
    requestAnimationFrame(() => resultsHeading.current?.focus());
  }

  function focusCompactReader() {
    requestAnimationFrame(() => {
      if (backButton.current?.getClientRects().length) detailHeading.current?.focus();
    });
  }

  function closeFilters() {
    setFiltersOpen(false);
    focusResults();
  }

  function applyFilters(next) {
    if (next.view === view && next.category === category && next.tag === tag) {
      if (filtersOpen) closeFilters();
      return;
    }
    leaveEditor(() => {
      setFilters(next);
      setDetailOpen(false);
      if (filtersOpen) closeFilters();
      else if (backButton.current?.getClientRects().length) focusResults();
    });
  }

  function toggleTag(value) {
    applyFilters({ ...filters, tag: tag === value ? undefined : value });
  }

  function commitQuery(next) {
    if (next === query) return;
    leaveEditor(() => { setQuery(next); setDetailOpen(false); });
  }

  function clearFilters() {
    leaveEditor(() => {
      setFilters(allFilters);
      setQuery('');
      setDetailOpen(false);
      focusResults();
    });
  }

  function select(id) {
    const show = () => {
      setSelectedId(id);
      setFiltersOpen(false);
      setDetailOpen(true);
      focusCompactReader();
    };
    if (editor?.prompt?.id === id) show();
    else leaveEditor(show);
  }

  function openEditor(prompt) {
    editorSequence.current++;
    setDirty(false);
    setEditor({ prompt, category, key: editorSequence.current });
    setFiltersOpen(false);
    setDetailOpen(true);
  }

  async function saveEditor(fields) {
    const id = editor.prompt?.id;
    const result = await change({ type: 'save', ...(id ? { id } : {}), ...fields });
    clearEditor();
    // Leave the editor directly: its save is still marked in flight in this render.
    const visible = searchPrompts(result.library, query, { ...filters, sort });
    if (!visible.some(prompt => prompt.id === result.id)) {
      setFilters(allFilters);
      setQuery('');
    }
    setSelectedId(result.id);
    setDetailOpen(true);
    focusCompactReader();
    notify(id ? '已保存提示词' : '已创建提示词');
  }

  async function togglePin(prompt) {
    if (pins.has(prompt.id)) return;
    setPins(currentPins => new Set(currentPins).add(prompt.id));
    try {
      await change({ type: 'pin', id: prompt.id, pinned: !prompt.pinned });
      notify(prompt.pinned ? '已取消收藏置顶' : '已收藏置顶');
    } catch (failure) {
      notify(errorMessage(failure), true);
    } finally {
      setPins(currentPins => {
        const next = new Set(currentPins);
        next.delete(prompt.id);
        return next;
      });
    }
  }

  async function duplicate(prompt) {
    if (duplicating) return;
    setDuplicating(true);
    try {
      await change({ type: 'duplicate', id: prompt.id });
      notify('已创建副本');
    } catch (failure) {
      notify(errorMessage(failure), true);
    } finally {
      setDuplicating(false);
    }
  }

  async function deletePrompt(id) {
    await change({ type: 'delete', id });
    if (selectedId === id) setSelectedId(null);
    setDialog(null);
    if (backButton.current?.getClientRects().length) {
      setDetailOpen(false);
      focusResults();
    }
    notify('已删除提示词');
  }

  async function applyCategory(action) {
    await change(action);
    if (action.type !== 'category.add') {
      setFilters(currentFilters => currentFilters.category === action.name
        ? { ...currentFilters, category: action.type === 'category.rename' ? action.to : '' }
        : currentFilters);
    }
    setDialog(null);
    notify(action.type === 'category.add' ? '已创建分类' : action.type === 'category.rename' ? '已重命名分类' : '已删除分类');
  }

  async function importLibrary(action) {
    const result = await change(action);
    setDialog(null);
    notify(`导入完成：新增 ${result.added} 条，跳过 ${result.skipped} 条`);
  }

  function exportOne(prompt) {
    try {
      downloadPrompt(library, prompt);
    } catch (failure) {
      notify(errorMessage(failure), true);
    }
  }

  return (
    <>
      <section className="pl-main-shell" aria-label="提示词库" data-filters={filtersOpen || undefined} data-detail={detailOpen || undefined}>
        <Sidebar
          id={sideId}
          library={library}
          stats={stats}
          filters={filters}
          onView={next => applyFilters({ ...filters, view: next, category: undefined })}
          onCategory={next => applyFilters({ ...filters, view: 'all', category: next })}
          onTag={toggleTag}
          onManageCategory={name => setDialog({ kind: 'category', name })}
          onImport={() => setDialog({ kind: 'import' })}
          onExport={() => setDialog({ kind: 'export' })}
          onClose={closeFilters}
        />
        <section className="pl-main-results" aria-label="提示词列表">
          <header className="pl-main-results-header">
            <div className="pl-main-results-title">
              <div>
                <h1 ref={resultsHeading} tabIndex={-1}>{heading}</h1>
                <p className="pl-main-result-count" aria-live="polite">{numberFormat.format(results.length)} 条提示词</p>
              </div>
              <div className="pl-main-results-buttons">
                <button type="button" className="pl-main-filter-toggle" aria-controls={sideId} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>筛选</button>
                <button type="button" className="pl-primary" aria-label="新建提示词" disabled={saving} onClick={() => leaveEditor(() => openEditor())}><Icon name="plus" /> 新建</button>
              </div>
            </div>
            <label className="pl-main-search">
              <Icon name="search" />
              <input
                type="search"
                aria-label="搜索提示词"
                disabled={saving}
                placeholder="搜索标题、正文、标签…"
                value={queryComposition ?? query}
                onChange={event => {
                  const text = event.currentTarget.value;
                  if (composingQuery.current) setQueryComposition(text);
                  else commitQuery(text);
                }}
                onCompositionStart={() => { composingQuery.current = true; }}
                onCompositionEnd={event => {
                  composingQuery.current = false;
                  setQueryComposition(null);
                  commitQuery(event.currentTarget.value);
                }}
              />
            </label>
            <div className="pl-main-results-tools">
              <label className="pl-main-sort"><span>排序</span>
                <select value={sort} onChange={event => setSortChoice(event.currentTarget.value)}>
                  <option value="modified">最近修改</option>
                  <option value="frequent">最常用</option>
                  <option value="recent">最近使用</option>
                </select>
              </label>
              {hasTextFilter && <button type="button" className="pl-main-clear" onClick={clearFilters}>清除筛选</button>}
            </div>
            {tag !== undefined && <div className="pl-main-chip-row">
              <button type="button" className="pl-chip pl-main-tag-filter" aria-pressed="true" aria-label={`移除标签筛选：${tag}`} onClick={() => toggleTag(tag)}><Icon name="tag" size={13} /> {tag} <Icon name="close" size={12} /></button>
            </div>}
          </header>
          <div className="pl-main-results-scroll" ref={resultsScroll}>
            {results.length ? (
              <ul className="pl-main-result-list">
                {results.map(prompt => <PromptRow
                  key={prompt.id}
                  prompt={prompt}
                  active={(editor ? editor.prompt?.id : current?.id) === prompt.id}
                  pinBusy={pins.has(prompt.id)}
                  onSelect={() => select(prompt.id)}
                  onPin={() => togglePin(prompt)}
                  onCopy={() => onCopy(prompt, { raw: true })}
                />)}
              </ul>
            ) : (
              <div className="pl-main-empty pl-main-results-empty">
                <Icon name={hasTextFilter ? 'search' : view === 'pinned' ? 'star' : view === 'recent' ? 'clock' : 'book'} size={24} />
                <strong>{hasTextFilter ? '没有匹配的提示词' : view === 'pinned' ? '还没有收藏置顶' : view === 'recent' ? '还没有使用记录' : category !== undefined ? '此分类暂无提示词' : '还没有提示词'}</strong>
                <span>{hasTextFilter ? '试试其他关键词，或移除筛选。' : view === 'pinned' ? '收藏后，提示词会出现在这里。' : view === 'recent' ? '复制过的提示词会出现在这里。' : '新建一条提示词，随时查找和复用。'}</span>
                {filtered && <button type="button" onClick={clearFilters}>查看全部提示词</button>}
              </div>
            )}
          </div>
        </section>
        <section className="pl-main-detail" aria-label={editor ? '提示词编辑器' : '提示词详情'}>
          <div className="pl-main-detail-bar">
            <button ref={backButton} type="button" disabled={saving} onClick={() => leaveEditor(() => { setDetailOpen(false); focusResults(); })}><Icon name="back" /> 返回列表</button>
          </div>
          {editor ? (
            <div className="pl-main-edit-pane">
              <h2>{editor.prompt ? '编辑提示词' : '新建提示词'}</h2>
              <PromptEditor
                key={editor.key}
                prompt={editor.prompt}
                categories={library.categories}
                defaultCategory={editor.category}
                onSave={saveEditor}
                onCancel={() => leaveEditor(() => {
                  if (!editor.prompt || !current) {
                    setDetailOpen(false);
                    if (backButton.current?.getClientRects().length) focusResults();
                  } else focusCompactReader();
                })}
                onDirtyChange={setDirty}
                onBusyChange={setSaving}
              />
            </div>
          ) : current ? (
            <div key={current.id} className="pl-main-detail-scroll">
              <PromptReader
                prompt={current}
                headingRef={detailHeading}
                pinBusy={pins.has(current.id)}
                duplicating={duplicating}
                onEdit={() => openEditor(current)}
                onPin={() => togglePin(current)}
                onCopy={onCopy}
                onDuplicate={() => duplicate(current)}
                onDelete={() => setDialog({ kind: 'delete', prompt: current })}
                onExport={() => exportOne(current)}
                onTag={value => applyFilters({ ...filters, tag: value })}
              />
            </div>
          ) : (
            <div className="pl-main-empty pl-main-empty-reader">
              <Icon name="book" size={28} />
              <strong>没有可查看的提示词</strong>
              <span>从列表中选择一条，或新建提示词。</span>
            </div>
          )}
        </section>
      </section>
      {dialog?.kind === 'discard' && (
        <ConfirmDialog title="放弃未保存的更改？" confirmText="放弃更改" onClose={() => setDialog(null)} onConfirm={() => { setDialog(null); clearEditor(); dialog.next(); }}>
          已输入但未保存的内容将丢失。取消可继续编辑。
        </ConfirmDialog>
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog title="删除提示词？" confirmText="删除提示词" onClose={() => setDialog(null)} onConfirm={() => deletePrompt(dialog.prompt.id)}>
          「{dialog.prompt.title}」将从提示词库删除，此操作无法撤销。
        </ConfirmDialog>
      )}
      {dialog?.kind === 'category' && <CategoryDialog category={dialog.name} count={stats.categories.get(dialog.name) ?? 0} onClose={() => setDialog(null)} onApply={applyCategory} />}
      {dialog?.kind === 'import' && <ImportDialog onClose={() => setDialog(null)} onImport={importLibrary} />}
      {dialog?.kind === 'export' && <ExportDialog library={library} onClose={() => setDialog(null)} />}
    </>
  );
}
