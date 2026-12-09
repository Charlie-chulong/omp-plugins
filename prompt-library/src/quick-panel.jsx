import { useMemo, useState } from 'react';
import { extractVariables, searchPrompts } from './domain.mjs';
import { errorMessage } from './client-store.mjs';
import { PromptEditor } from './main-editor.jsx';
import { Icon, Modal } from './ui.jsx';

function QuickEditor({ prompt, library, category, change, close, notify }) {
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const cancel = () => {
    if (!busy) {
      if (dirty) setConfirm(true);
      else close();
    }
  };
  return <Modal title={prompt ? '编辑提示词' : '新建提示词'} onClose={cancel}>
    <div hidden={confirm}>
      <PromptEditor prompt={prompt} categories={library.categories} defaultCategory={category}
        onSave={async ({ draft, newCategory }) => {
          await change({ type: 'save', id: prompt?.id, draft, newCategory });
          close();
          notify('提示词已保存');
        }} onCancel={cancel} onDirtyChange={setDirty} onBusyChange={setBusy} />
    </div>
    {confirm && <div className="pl-fields" role="group" aria-label="未保存的改动">
      <p>这份编辑还没保存。要继续编辑，还是放弃改动？</p>
      <div className="pl-row"><button type="button" className="pl-primary" autoFocus onClick={() => setConfirm(false)}>继续编辑</button>
        <button type="button" className="pl-danger" onClick={close}>放弃改动</button></div>
    </div>}
  </Modal>;
}

export function QuickPanel({ library, change, onCopy, notify }) {
  const [query, setQuery] = useState('');
  const [pinned, setPinned] = useState(false);
  const [category, setCategory] = useState(undefined);
  const [expanded, setExpanded] = useState(null);
  const [editor, setEditor] = useState(null);
  const [deletion, setDeletion] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const selectedCategory = category === '' || library.categories.includes(category) ? category : undefined;
  const results = useMemo(() => searchPrompts(library, query, { view: pinned ? 'pinned' : 'all', category: selectedCategory, sort: 'recent' }), [library, query, pinned, selectedCategory]);

  async function remove() {
    setDeleting(true);
    setDeleteError('');
    try {
      await change({ type: 'delete', id: deletion.id });
      setDeletion(null);
      notify('提示词已删除');
    } catch (error) {
      setDeleteError(errorMessage(error));
    } finally {
      setDeleting(false);
    }
  }

  return <section className="pl-quick" aria-label="提示词速查">
    <header className="pl-quick-head">
      <div className="pl-quick-title"><h1><Icon name="book" />提示词速查</h1>
        <button type="button" title="新建提示词" className="pl-icon-button" aria-label="新建提示词" onClick={() => setEditor({})}><Icon name="plus" /></button></div>
      <label className="pl-quick-search"><Icon name="search" /><input type="search" aria-label="搜索提示词" placeholder="搜索标题、正文、标签…" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <div className="pl-row pl-quick-filters">
        <button type="button" aria-pressed={!pinned} onClick={() => setPinned(false)}>全部</button>
        <button type="button" aria-pressed={pinned} onClick={() => setPinned(true)}><Icon name={pinned ? 'star-filled' : 'star'} />收藏</button>
        <select aria-label="速查分类" value={selectedCategory === undefined ? 'all' : `category:${selectedCategory}`} onChange={(event) => setCategory(event.target.value === 'all' ? undefined : event.target.value.slice(9))}>
          <option value="all">全部分类</option><option value="category:">未分类</option>
          {library.categories.map((name) => <option key={name} value={`category:${name}`}>{name}</option>)}
        </select>
      </div>
      <small className="pl-muted">{results.length} 条提示词 · 复制后可粘贴到聊天</small>
    </header>
    {results.length === 0 ? <div className="pl-load pl-muted" role="status">{library.prompts.length ? '没有匹配的提示词。试试清除搜索或切换分类。' : '库里还没有提示词。点右上角「+」新建。'}</div> :
      <ul className="pl-quick-results" aria-label="速查结果">
        {results.map((prompt) => <li className="pl-quick-card" key={prompt.id}>
          <div className="pl-row">
            <button type="button" className="pl-quick-name" aria-expanded={expanded === prompt.id} onClick={() => setExpanded(expanded === prompt.id ? null : prompt.id)}><Icon name="chevron" /><span>{prompt.title}</span></button>
            <button type="button" className="pl-icon-button" aria-label={`一键复制 ${prompt.title}`} title="一键复制原文" onClick={() => onCopy(prompt, { raw: true })}><Icon name="copy" /></button>
            <button type="button" className="pl-icon-button" aria-label={`收藏 ${prompt.title}`} aria-pressed={prompt.pinned} title={prompt.pinned ? '取消收藏' : '收藏'}
              onClick={() => void change({ type: 'pin', id: prompt.id, pinned: !prompt.pinned }).catch((error) => notify(errorMessage(error), true))}><Icon name={prompt.pinned ? 'star-filled' : 'star'} /></button>
          </div>
          <div className="pl-quick-meta pl-muted">{prompt.category || '未分类'} · 使用 {prompt.useCount} 次</div>
          {expanded === prompt.id && <div className="pl-fields pl-quick-preview">
            {prompt.sourceNote && <small className="pl-muted">来源 / 备注：{prompt.sourceNote}</small>}
            {prompt.tags.length > 0 && <div className="pl-row">{prompt.tags.map((tag) => <span className="pl-chip" key={tag}>{tag}</span>)}</div>}
            <pre className="pl-body pl-preview">{prompt.content}</pre>
            <div className="pl-row"><button type="button" onClick={() => onCopy(prompt)}><Icon name="copy" />{extractVariables(prompt.content).length ? '填空并复制' : '一键复制'}</button>
              <button type="button" onClick={() => setEditor({ prompt })}><Icon name="edit" />编辑</button>
              <button type="button" className="pl-danger" onClick={() => { setDeleteError(''); setDeletion(prompt); }}><Icon name="trash" />删除</button></div>
          </div>}
        </li>)}
      </ul>}
    {editor && <QuickEditor prompt={editor.prompt} library={library} category={selectedCategory} change={change} close={() => setEditor(null)} notify={notify} />}
    {deletion && <Modal title="删除提示词？" onClose={() => { if (!deleting) setDeletion(null); }}>
      <div className="pl-fields"><p>将删除「{deletion.title}」。此操作无法撤销。</p>
        {deleteError && <p className="pl-error" role="alert">{deleteError}</p>}
        <div className="pl-row"><button type="button" disabled={deleting} onClick={() => setDeletion(null)}>取消</button>
          <button type="button" className="pl-danger" disabled={deleting} onClick={() => void remove()}>确认删除</button></div></div>
    </Modal>}
  </section>;
}
