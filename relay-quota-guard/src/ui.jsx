import { useId, useLayoutEffect, useRef } from 'react';

export function Switch({ children, checked, onChange, disabled }) {
  return <label className="switch"><input type="checkbox" role="switch" checked={checked} disabled={disabled}
    onChange={event => onChange(event.target.checked)} />{children}</label>;
}

export function Badge({ tone = '', children }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function Modal({ title, close, children }) {
  const id = useId();
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} aria-labelledby={id} onCancel={event => { event.preventDefault(); close(); }}>
    <div className="flow"><div className="row spread"><h2 id={id}>{title}</h2><button onClick={close}>关闭</button></div>{children}</div>
  </dialog>;
}

export const usd = value => `$${value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`;
export const cny = (value, rate) => `¥${(value * rate).toFixed(2)}`;

// 同时有金额、次数和 Token 限制时，显示最接近耗尽的一项。
export function QuotaBar({ title, usage, quotas, period }) {
  const dimensions = [
    [usage.costUsd, quotas[`${period}CostUsd`], usd],
    [usage.totalTokens, quotas[`${period}Tokens`], n => `${n.toLocaleString()} Token`],
    [usage.requests, quotas[`${period}Requests`], n => `${n} 次`],
  ];
  let ratio = -1;
  let detail = `${usd(usage.costUsd)} / 不限`;
  for (const [used, limit, format] of dimensions) {
    if (limit == null) continue;
    const fraction = limit === 0 ? 1 : used / limit;
    if (fraction > ratio) {
      ratio = fraction;
      detail = `${format(used)} / ${format(limit)}`;
    }
  }
  const percent = Math.min(100, Math.max(0, Math.floor(ratio * 100)));
  return <div><div className="row spread"><small>{title}{ratio >= 1 ? ' · 已耗尽' : ratio >= .8 ? ' · 预警' : ''}</small><span>{detail}</span></div>
    <div className={`track ${ratio >= 1 ? 'bad' : ratio >= .8 ? 'warn' : 'good'}`} role="progressbar" aria-label={title} aria-valuenow={percent} aria-valuetext={detail}>
      <div style={{ width: `${percent}%` }} />
    </div></div>;
}

export function downloadText(filename, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const link = document.createElement('a');
  link.download = filename;
  link.href = url;
  document.body.append(link);
  try { link.click(); } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return; } catch { /* 内嵌窗口可能拒绝剪贴板权限。 */ }
  }
  const active = document.activeElement;
  const field = document.createElement('textarea');
  field.value = text;
  field.style.cssText = 'position:fixed;left:-10000px';
  document.body.append(field);
  try {
    field.select();
    if (!document.execCommand('copy')) throw new Error('剪贴板不可用，请手动复制。');
  } finally { field.remove(); active?.focus(); }
}
