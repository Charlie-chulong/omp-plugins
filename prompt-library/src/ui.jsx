import { useId, useLayoutEffect, useRef, useState } from 'react';

const paths = {
  book: 'M4 19V5a2 2 0 0 1 2-2h14v18H6a2 2 0 1 1 0-4h14M8 7h8m-8 4h6',
  search: 'M21 21l-4.3-4.3M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  copy: 'M9 9h12v12H9zM16 9V3H3v13h6',
  star: 'm12 3 2.8 5.68 6.27.91-4.54 4.42 1.07 6.24L12 17.3l-5.6 2.95 1.07-6.24L2.93 9.6l6.27-.91L12 3Z',
  plus: 'M12 5v14M5 12h14',
  chevron: 'm9 18 6-6-6-6',
  back: 'M19 12H5m7-7-7 7 7 7',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  upload: 'M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5',
  edit: 'm4 20 4.5-1 11-11a2.1 2.1 0 0 0-3-3l-11 11L4 20Zm10-12 3 3',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6m4-6v6',
  tag: 'M3 4h8l10 10-7 7L3 10V4Zm4 3h.01',
  folder: 'M3 6h7l2 2h9v12H3V6Z',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  close: 'm6 6 12 12M6 18 18 6',
  check: 'm5 12 4 4L19 6',
};

export function Icon({ name, size = 16 }) {
  const filled = name === 'star-filled';
  return <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24"
    fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[filled ? 'star' : name]} />
  </svg>;
}

export function ChoiceButtons({ label, value, options, onChange }) {
  return <div className="pl-choices" role="group" aria-label={label}>
    {options.map(([key, text]) => <button key={key} type="button" aria-pressed={value === key}
      onClick={() => onChange(key)}>{text}</button>)}
  </div>;
}

export function CategoryPicker({ categories, value, onChange, includeAll = false }) {
  const id = useId();
  const trigger = useRef(null);
  const panel = useRef(null);
  const search = useRef(null);
  const [query, setQuery] = useState('');
  const label = includeAll ? '速查分类' : '分类';
  const options = [
    ...(includeAll ? [[undefined, '全部分类']] : []),
    ['', '未分类'],
    ...categories.map(name => [name, name]),
  ];
  const current = options.find(([key]) => key === value)?.[1] ?? `${value}（已移除）`;
  const term = query.trim().toLowerCase();
  const visible = options.filter(([, text]) => text.toLowerCase().includes(term));
  function choose(key) {
    panel.current.hidePopover();
    trigger.current.focus();
    onChange(key);
  }
  return <>
    <button ref={trigger} type="button" className="pl-category-trigger" popoverTarget={id}
      aria-haspopup="dialog" aria-label={`${label}：${current}`} title={current}>
      <span>{current}</span><Icon name="chevron" size={14} />
    </button>
    <div ref={panel} id={id} className="pl-category-panel" popover="auto" role="dialog" aria-label={`选择${label}`}
      onToggle={event => {
        if (event.newState === 'open') search.current.focus();
        else setQuery('');
      }}>
      <div className="pl-row">
        <input ref={search} type="text" role="searchbox" placeholder="搜索分类" aria-label="搜索分类" value={query}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (visible.length === 1) choose(visible[0][0]);
          }} />
        <button type="button" className="pl-icon-button" popoverTarget={id} popoverTargetAction="hide" aria-label="关闭分类">
          <Icon name="close" />
        </button>
      </div>
      <div className="pl-category-list">
        {visible.map(([key, text]) => <button type="button" key={key === undefined ? 'all' : `category:${key}`}
          aria-pressed={key === value} onClick={() => choose(key)}>
          {key === value && <Icon name="check" />}{text}
        </button>)}
        {!visible.length && <small role="status">没有匹配的分类</small>}
      </div>
    </div>
  </>;
}

export function Modal({ title, onClose, children }) {
  const id = useId();
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="pl-modal" aria-labelledby={id} onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="pl-modal-head"><h2 id={id}>{title}</h2><button type="button" className="pl-icon-button" aria-label="关闭" onClick={onClose}><Icon name="close" /></button></header>
    <div className="pl-modal-content">{children}</div>
  </dialog>;
}

export function downloadText(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  // The browser consumes the object URL as part of handling the download.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Embedded or unfocused renderers may deny the asynchronous clipboard API.
    }
  }
  const focused = document.activeElement;
  const selection = document.getSelection();
  const ranges = Array.from({ length: selection?.rangeCount ?? 0 }, (_, index) => selection.getRangeAt(index));
  const useDialog = focused?.closest('dialog[open]');
  const area = document.createElement('textarea');
  area.value = text;
  area.readOnly = true;
  area.tabIndex = -1;
  area.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;';
  (useDialog || document.body).append(area);
  try {
    area.select();
    if (!document.execCommand('copy')) throw new Error('无法写入剪贴板。请选中正文并手动复制。');
  } finally {
    area.remove();
    focused?.focus({ preventScroll: true });
    if (ranges.length) {
      selection.removeAllRanges();
      for (const range of ranges) selection.addRange(range);
    }
  }
}
