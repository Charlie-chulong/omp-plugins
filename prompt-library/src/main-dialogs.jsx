import React, { useRef, useState } from 'react';
import { exportJson, exportMarkdown, importJson, importMarkdown } from './backup.mjs';
import { errorMessage } from './client-store.mjs';
import { downloadText, Icon, Modal } from './ui.jsx';

function useSubmission() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  async function submit(action) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { busy, error, setError, submit };
}

function DialogError({ error }) {
  return error && <p className="pl-error" role="alert">{error}</p>;
}

export function ConfirmDialog({ title, confirmText, children, onClose, onConfirm }) {
  const { busy, error, submit } = useSubmission();
  return (
    <Modal title={title} onClose={() => { if (!busy) onClose(); }}>
      <div className="pl-main-dialog" aria-busy={busy}>
        <div className="pl-main-dialog-copy">{children}</div>
        <DialogError error={error} />
        <div className="pl-main-form-actions">
          <button autoFocus type="button" disabled={busy} onClick={onClose}>取消</button>
          <button type="button" className="pl-danger" disabled={busy} onClick={() => submit(onConfirm)}>{busy ? '正在处理…' : confirmText}</button>
        </div>
      </div>
    </Modal>
  );
}

export function CategoryDialog({ category, count, onClose, onApply }) {
  const [name, setName] = useState(category ?? '');
  const [deleting, setDeleting] = useState(false);
  const { busy, error, setError, submit } = useSubmission();
  const isNew = category === undefined;

  function saveName(event) {
    event.preventDefault();
    const to = name.trim();
    if (!to) {
      setError('请输入分类名称。');
      return;
    }
    if (!isNew && to === category) {
      onClose();
      return;
    }
    submit(() => onApply(isNew ? { type: 'category.add', name: to } : { type: 'category.rename', name: category, to }));
  }

  return (
    <Modal title={deleting ? '删除分类' : isNew ? '新建分类' : '编辑分类'} onClose={() => { if (!busy) onClose(); }}>
      {deleting ? (
        <div className="pl-main-dialog" aria-busy={busy}>
          <p className="pl-main-dialog-copy">删除「{category}」？{count > 0 ? `其中的 ${count} 条提示词将移至「未分类」，提示词不会被删除。` : '此分类目前没有提示词。'}</p>
          <DialogError error={error} />
          <div className="pl-main-form-actions">
            <button autoFocus type="button" disabled={busy} onClick={() => { setDeleting(false); setError(''); }}>返回编辑</button>
            <button type="button" className="pl-danger" disabled={busy} onClick={() => submit(() => onApply({ type: 'category.delete', name: category }))}>
              {busy ? '正在删除…' : '删除分类'}
            </button>
          </div>
        </div>
      ) : (
        <form className="pl-main-dialog" onSubmit={saveName} aria-busy={busy}>
          <label className="pl-main-field">
            <span>分类名称</span>
            <input autoFocus required disabled={busy} value={name} onChange={event => { setName(event.currentTarget.value); setError(''); }} />
          </label>
          <DialogError error={error} />
          <div className="pl-main-form-actions">
            {!isNew && <button type="button" className="pl-danger pl-main-leading-action" disabled={busy} onClick={() => { setDeleting(true); setError(''); }}>删除分类…</button>}
            <button type="button" onClick={onClose} disabled={busy}>取消</button>
            <button type="submit" className="pl-primary" disabled={busy}>{busy ? '正在保存…' : isNew ? '创建分类' : '保存名称'}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function ImportDialog({ onClose, onImport }) {
  const [format, setFormat] = useState('markdown');
  const [single, setSingle] = useState(false);
  const [text, setText] = useState('');
  const [filename, setFilename] = useState('');
  const [duplicates, setDuplicates] = useState('skip');
  const [reading, setReading] = useState(false);
  const { busy: importing, error, setError, submit } = useSubmission();
  const busy = importing || reading;

  async function readFile(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const nextFormat = /\.json$/i.test(file.name) ? 'json' : /\.(md|markdown)$/i.test(file.name) ? 'markdown' : null;
    if (!nextFormat) {
      setError('请选择 .json 或 .md 文件。');
      return;
    }
    setReading(true);
    setError('');
    try {
      const next = await file.text();
      setText(next);
      setFormat(nextFormat);
      setFilename(file.name);
    } catch (failure) {
      setError(`无法读取文件：${failure instanceof Error ? failure.message : file.name}`);
    } finally {
      setReading(false);
    }
  }

  function importText(event) {
    event.preventDefault();
    if (busy) return;
    if (!text.trim()) {
      setError('请选择文件，或粘贴要导入的内容。');
      return;
    }
    submit(() => {
      const library = format === 'json' ? importJson(text) : importMarkdown(text, { single });
      return onImport({ type: 'import', library, duplicates });
    });
  }

  return (
    <Modal title="导入提示词" onClose={() => { if (!busy) onClose(); }}>
      <form className="pl-main-dialog" onSubmit={importText} aria-busy={busy}>
        <fieldset className="pl-main-edit-fields" disabled={busy}>
          <div className="pl-main-field-row">
            <label className="pl-main-field">
              <span>内容格式</span>
              <select value={format} onChange={event => { setFormat(event.currentTarget.value); setError(''); }}>
                <option value="markdown">Markdown（.md）</option>
                <option value="json">JSON（.json）</option>
              </select>
            </label>
            <label className="pl-main-file-pick">
              <input type="file" accept=".json,.md,.markdown" onChange={readFile} />
              <Icon name="upload" /> {reading ? '正在读取…' : '选择文件…'}
            </label>
          </div>
          {filename && <p className="pl-main-hint" role="status">已读取：{filename}</p>}
          <label className="pl-main-field">
            <span>导入内容</span>
            <textarea rows={7} placeholder="直接粘贴内容，或从文件读取。" value={text} onChange={event => { setText(event.currentTarget.value); setFilename(''); setError(''); }} />
          </label>
          {format === 'markdown' && <label className="pl-main-option-line">
            <input type="checkbox" checked={single} onChange={event => setSingle(event.currentTarget.checked)} />
            <span>整段作为一条提示词<small className="pl-main-hint">适用于长文粘贴；带元数据的备份仍按原记录导入。</small></span>
          </label>}
          <fieldset className="pl-main-import-choices">
            <legend>遇到重复提示词时</legend>
            <label><input type="radio" name="duplicates" value="skip" checked={duplicates === 'skip'} onChange={() => setDuplicates('skip')} /> 跳过重复项</label>
            <label><input type="radio" name="duplicates" value="append" checked={duplicates === 'append'} onChange={() => setDuplicates('append')} /> 保留重复项，追加为新提示词</label>
          </fieldset>
        </fieldset>
        <DialogError error={error} />
        <div className="pl-main-form-actions">
          <button type="button" onClick={onClose} disabled={busy}>取消</button>
          <button type="submit" className="pl-primary" disabled={busy}>{importing ? '正在导入…' : '导入提示词'}</button>
        </div>
      </form>
    </Modal>
  );
}

export function downloadPrompt(library, prompt) {
  const safeTitle = [...prompt.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').trim()].slice(0, 72).join('').trimEnd();
  downloadText(`提示词-${safeTitle || '未命名'}.md`, exportMarkdown(library, prompt.id), 'text/markdown;charset=utf-8');
}

export function ExportDialog({ library, onClose }) {
  const [error, setError] = useState('');

  function download(format) {
    try {
      if (format === 'json') {
        downloadText('提示词库.json', exportJson(library), 'application/json;charset=utf-8');
      } else {
        downloadText('提示词库.md', exportMarkdown(library), 'text/markdown;charset=utf-8');
      }
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '无法导出提示词库。');
    }
  }

  return (
    <Modal title="导出提示词库" onClose={onClose}>
      <div className="pl-main-dialog">
        <p className="pl-main-dialog-copy">导出整个提示词库（{library.prompts.length} 条），不受当前筛选影响。</p>
        <button type="button" className="pl-main-export-option" onClick={() => download('json')}>
          <Icon name="download" /> <span><strong>导出 JSON</strong><small>保存结构化备份，便于完整恢复。</small></span>
        </button>
        <button type="button" className="pl-main-export-option" onClick={() => download('markdown')}>
          <Icon name="download" /> <span><strong>导出 Markdown</strong><small>保留正文与元数据，可阅读，也可重新导入。</small></span>
        </button>
        <DialogError error={error} />
      </div>
    </Modal>
  );
}
