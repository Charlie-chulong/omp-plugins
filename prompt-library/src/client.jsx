import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { attachmentSource } from './rpc.mjs';
import { createClientStore, errorMessage } from './client-store.mjs';
import { extractVariables, fillVariables } from './domain.mjs';
import { MainLibrary } from './main-library.jsx';
import { mainStyles } from './main-styles.mjs';
import { QuickPanel } from './quick-panel.jsx';
import { sharedStyles, themeStyle } from './styles.mjs';
import { copyText, downloadText, Icon, Modal } from './ui.jsx';

const ID = 'prompt-library';
const PANEL = 'prompt-library.quick';
const TITLE = '提示词库';
const QUICK = '提示词速查';
const ICON = 'BookOpen';

function Settings({ theme, installation, mode }) {
  return <section aria-label="提示词库配置" style={themeStyle(theme)} className="pl-root">
    <style>{sharedStyles}</style>
    <div className="pl-settings">
      <strong>整理提示词，随用随取</strong>
      <p>{mode === 'manage' ? '启用后，' : ''}从左侧栏打开「提示词库」。聊天输入框的「+」也能搜索并挂载一条完整提示词。</p>
      <p className="pl-muted">数据只写入本机 Desktop 配置目录下的 <code>desktop-plugins/data/{installation.id}/files/prompts.json</code>。切换主机、停用或用相同安装 ID 重装不会另建一份库。</p>
      <p className="pl-muted">建议定期在主页面导出 JSON；「清除此插件数据」会删除本机库。</p>
    </div>
  </section>;
}

function FillTemplate({ template, onCopy, close }) {
  const id = useId();
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const preview = fillVariables(template.prompt.content, values);
  return <Modal title="填空并复制" onClose={() => { if (!busy) close(); }}>
    <form className="pl-fields" onSubmit={async (event) => {
      event.preventDefault();
      setError('');
      setBusy(true);
      try {
        await onCopy(template.prompt, preview);
        close();
      } catch (failure) {
        setError(errorMessage(failure));
        setBusy(false);
      }
    }}>
      <p className="pl-muted">{template.prompt.title} · 留空会保留原来的变量标记。</p>
      {template.variables.map((variable, index) => <label key={variable}>{variable}
        <textarea name={variable} rows={2} autoFocus={index === 0} value={Object.hasOwn(values, variable) ? values[variable] : ''}
          onChange={(event) => {
            const value = event.target.value;
            setValues((current) => {
              const next = { ...current, [variable]: value };
              if (!value) delete next[variable];
              return next;
            });
          }} />
      </label>)}
      <strong id={id}>复制内容预览</strong>
      <pre className="pl-body pl-preview" aria-labelledby={id} tabIndex={0}>{preview}</pre>
      {error && <p className="pl-error" role="alert">{error}</p>}
      <div className="pl-row"><button type="submit" className="pl-primary" disabled={busy}><Icon name="copy" />确认并复制</button>
        <button type="button" disabled={busy} onClick={close}>取消</button></div>
    </form>
  </Modal>;
}

function LibraryView({ theme, store, View }) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [toast, setToast] = useState(null);
  const [template, setTemplate] = useState(null);
  const [recovering, setRecovering] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  function notify(text, error = false) {
    clearTimeout(timer.current);
    setToast({ text, error });
    if (!error) timer.current = setTimeout(() => setToast(null), 2800);
  }

  async function copy(prompt, text) {
    await copyText(text);
    notify('已复制到剪贴板');
    void store.change({ type: 'use', id: prompt.id }).catch((failure) => {
      notify(`正文已复制，使用次数未更新：${errorMessage(failure)}`, true);
    });
  }

  function onCopy(prompt, { raw = false } = {}) {
    const variables = raw ? [] : extractVariables(prompt.content);
    if (variables.length) setTemplate({ prompt, variables });
    else void copy(prompt, prompt.content).catch((failure) => notify(errorMessage(failure), true));
  }

  async function recover() {
    setRecovering(true);
    try {
      downloadText('prompts-original.json', await store.original(), 'application/json;charset=utf-8');
      notify('已导出原始文件');
    } catch (failure) {
      notify(`无法导出原始文件：${errorMessage(failure)}`, true);
    } finally {
      setRecovering(false);
    }
  }

  return <div className="pl-root" style={themeStyle(theme)}>
    <style>{sharedStyles + mainStyles}</style>
    <div className="pl-view-flow">
      {snapshot.error && <div className="pl-load pl-recovery">
        <h2>暂时读不到提示词库</h2>
        <p className="pl-error" role="alert">{snapshot.error}</p>
        <p className="pl-muted">若本地文件损坏，请先导出原始文件留底，然后修复 <code>prompts.json</code> 或用完整 JSON 备份替换它。修复后重新读取；不要点「清除此插件数据」。</p>
        <div className="pl-row"><button type="button" onClick={() => void store.refresh().catch((failure) => notify(errorMessage(failure), true))}>重新读取</button>
          <button type="button" disabled={recovering} onClick={() => void recover()}><Icon name="download" />导出原始文件</button></div>
      </div>}
      {snapshot.library ? <div className="pl-view-content"><View library={snapshot.library} change={store.change} onCopy={onCopy} notify={notify} /></div> :
        !snapshot.error && <p className="pl-load pl-muted" role="status">正在读取本机提示词库…</p>}
    </div>
    {template && <FillTemplate template={template} onCopy={copy} close={() => setTemplate(null)} />}
    {toast && <div className="pl-toast" role={toast.error ? 'alert' : 'status'}>
      {!toast.error && <Icon name="check" />}{toast.text}
      <button type="button" className="pl-icon-button" aria-label="关闭提示" onClick={() => setToast(null)}><Icon name="close" /></button>
    </div>}
  </div>;
}

export default function setup(ctx) {
  ctx.addSettingsPage({ id: `${ID}.settings`, title: TITLE, icon: ICON, Component: Settings });
  if (ctx.mode !== 'active') return;
  const store = createClientStore(ctx);
  ctx.addSurface(ID, (props) => <LibraryView {...props} store={store} View={MainLibrary} />);
  ctx.addSidebarItem({ id: ID, title: TITLE, icon: ICON, surface: ID });
  ctx.addWorkspacePanel({ id: PANEL, title: QUICK, icon: ICON, context: 'workspace',
    Component: (props) => <LibraryView {...props} store={store} View={QuickPanel} /> });
  ctx.addCommandCenterItem({ id: `${ID}.open`, title: `打开${TITLE}`, icon: ICON, context: 'global',
    keywords: ['提示词', 'prompt'], onSelect: ({ openSurface }) => openSurface(ID) });
  const openQuick = ({ openPanel }) => openPanel(PANEL);
  ctx.addCommandCenterItem({ id: `${ID}.quick-open`, title: `打开${QUICK}面板`, icon: ICON, context: 'workspace',
    keywords: ['提示词', '速查', 'prompt'], onSelect: openQuick });
  for (const position of ['workspace', 'tab']) {
    ctx.addMenuItem({ id: `${ID}.menu-${position}`, title: `打开${QUICK}面板`, position, icon: ICON, onSelect: openQuick });
  }
  ctx.addAttachmentSource(attachmentSource);
}
