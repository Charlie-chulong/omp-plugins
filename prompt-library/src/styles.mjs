export function themeStyle({ colors }) {
  return {
    '--pl-bg': colors.surface0,
    '--pl-text': colors.foreground,
    '--pl-muted': colors.foregroundMuted,
    '--pl-accent': colors.accent,
    '--pl-accent-text': colors.accentForeground,
    '--pl-danger': colors.statusDanger,
    '--pl-line': 'color-mix(in srgb, var(--pl-text) 17%, var(--pl-bg))',
    '--pl-raised': 'color-mix(in srgb, var(--pl-text) 4%, var(--pl-bg))',
    '--pl-hover': 'color-mix(in srgb, var(--pl-text) 9%, var(--pl-bg))',
    '--pl-selected': 'color-mix(in srgb, var(--pl-accent) 14%, var(--pl-bg))',
  };
}

export const sharedStyles = `
.pl-root{position:relative;container-type:inline-size;width:100%;height:100%;min-height:0;min-width:0;overflow:hidden;background:var(--pl-bg);color:var(--pl-text);font:14px/1.55 'Segoe UI','Microsoft YaHei UI','Microsoft YaHei',sans-serif;scrollbar-color:var(--pl-line) transparent}
.pl-root,.pl-root *{box-sizing:border-box}
.pl-view-flow{height:100%;display:flex;min-height:0;flex-direction:column}
.pl-view-content{flex:1;min-height:0;min-width:0}
.pl-root .pl-recovery{flex-shrink:0;max-height:55%;border-bottom:1px solid var(--pl-line)}
.pl-root :where(h1,h2,h3,p,pre,ul){margin:0}
.pl-root :where(button,input,textarea){font:inherit;color:inherit}
.pl-root button{cursor:pointer}
.pl-root :where(button,input:not([type=file]):not([type=radio]):not([type=checkbox]),textarea){border:1px solid var(--pl-line);border-radius:7px;min-height:32px;padding:5px 10px;background:var(--pl-bg)}
.pl-root :where(input,textarea){accent-color:var(--pl-accent);min-width:0;max-width:100%}
.pl-choices{display:flex;flex-wrap:wrap;gap:4px}
.pl-root .pl-category-trigger{justify-content:space-between;min-width:0}
.pl-category-trigger span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.pl-category-trigger svg{transform:rotate(90deg)}
.pl-root .pl-category-panel{position:fixed;inset:0;margin:auto;width:min(360px,calc(100vw - 32px));max-height:80dvh;padding:12px;background:var(--pl-bg);color:var(--pl-text);border:1px solid var(--pl-line);border-radius:12px;box-shadow:0 8px 32px #0003}
.pl-category-panel input{flex:1}
.pl-category-list{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;margin-top:8px;max-height:55dvh;overflow:auto;overscroll-behavior:contain;padding:4px}
.pl-root .pl-category-list button{justify-content:flex-start;text-align:left}
.pl-root textarea{resize:vertical}
.pl-root :where(input,textarea)::placeholder{color:var(--pl-muted);opacity:1}
.pl-root :where(button){display:inline-flex;gap:6px;align-items:center;justify-content:center;text-align:center;max-width:100%;overflow-wrap:anywhere}
.pl-root button:disabled{opacity:.58;cursor:not-allowed}
.pl-root :where(button,textarea,input,summary):focus-visible{outline:2px solid var(--pl-accent);outline-offset:2px}
.pl-root button:not(:disabled):active{filter:brightness(.93)}
@media (hover:hover){.pl-root button:where(:not(.pl-primary)):where(:not(:disabled)):hover{background:var(--pl-hover)}}
.pl-root :where(button,span)>svg{flex-shrink:0}
.pl-root .pl-primary{background:var(--pl-accent);border-color:var(--pl-accent);color:var(--pl-accent-text);font-weight:600}
.pl-root .pl-danger{color:var(--pl-danger);border-color:color-mix(in srgb,var(--pl-danger) 60%,var(--pl-line))}
.pl-root .pl-muted{color:var(--pl-muted)}
.pl-root .pl-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
.pl-root .pl-chip{display:inline-block;min-width:0;max-width:100%;border-radius:12px;border:1px solid var(--pl-line);background:var(--pl-raised);padding:1px 8px;font-size:12px;overflow-wrap:anywhere}
.pl-root .pl-body{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;line-height:1.75;user-select:text}
.pl-root .pl-error{padding:8px 12px;border-radius:7px;border:1px solid var(--pl-line);border-inline-start:3px solid var(--pl-danger);overflow-wrap:anywhere}
.pl-root .pl-icon-button{width:32px;min-width:32px;height:32px;padding:0}
.pl-root .pl-modal{box-sizing:border-box;width:min(560px,calc(100vw - 32px));max-width:100%;max-height:calc(100dvh - 32px);padding:0;border:1px solid var(--pl-line);border-radius:12px;background:var(--pl-bg);color:var(--pl-text);font:inherit;box-shadow:0 16px 48px color-mix(in srgb,var(--pl-text) 18%,transparent);overflow:auto;overscroll-behavior:contain}
.pl-root .pl-modal::backdrop{background:color-mix(in srgb,var(--pl-text) 18%,transparent);backdrop-filter:brightness(.72)}
.pl-root .pl-modal-head{position:sticky;top:0;z-index:1;background:var(--pl-bg);display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid var(--pl-line);padding:12px 16px}
.pl-root .pl-modal-head h2{font-size:17px;overflow-wrap:anywhere}
.pl-root .pl-modal-content{padding:16px;min-width:0}
.pl-root .pl-fields{display:grid;gap:12px}
.pl-root .pl-fields label{display:grid;gap:4px;min-width:0;overflow-wrap:anywhere}
.pl-root .pl-preview{padding:12px;border:1px solid var(--pl-line);background:var(--pl-raised);border-radius:8px;max-height:210px;overflow:auto}
.pl-root .pl-toast{position:absolute;z-index:2;inset:auto 12px 12px auto;display:flex;align-items:center;gap:8px;border:1px solid var(--pl-line);border-radius:9px;padding:8px 12px;background:var(--pl-bg);color:var(--pl-text);box-shadow:0 4px 16px color-mix(in srgb,var(--pl-text) 16%,transparent);max-width:calc(100% - 24px);overflow-wrap:anywhere}
.pl-root .pl-toast button{min-height:26px;width:26px;min-width:26px;height:26px}
.pl-root .pl-load{padding:20px;display:grid;gap:12px;max-width:640px;max-height:100%;overflow:auto}
.pl-root .pl-settings{padding:16px;display:grid;gap:8px;overflow-wrap:anywhere}
.pl-quick{display:flex;flex-direction:column;height:100%;min-height:0}
.pl-quick-head{border-bottom:1px solid var(--pl-line);padding:12px;display:grid;gap:10px}
.pl-quick-title{display:flex;align-items:center;gap:8px;justify-content:space-between;flex-wrap:wrap}
.pl-quick-title h1{display:flex;align-items:center;gap:6px;font-size:16px}
.pl-quick-search{display:flex;align-items:center;gap:8px;border:1px solid var(--pl-line);border-radius:8px;padding-inline:8px;color:var(--pl-muted)}
.pl-root .pl-quick-search input{border:0;flex:1;color:var(--pl-text)}
.pl-quick-filters .pl-category-trigger{flex:1}
.pl-root :is(.pl-quick-filters,.pl-choices,.pl-category-list) button[aria-pressed=true]{background:var(--pl-selected);border-color:var(--pl-accent);color:var(--pl-text);font-weight:600}
.pl-quick-results{overflow:auto;min-height:0;padding:12px;display:grid;align-content:start;gap:8px;list-style:none}
.pl-quick-card{background:var(--pl-raised);border:1px solid var(--pl-line);border-radius:9px;padding:9px;min-width:0;overflow-wrap:anywhere}
.pl-quick-card .pl-quick-name{flex:1;justify-content:flex-start;text-align:start;min-width:0;padding:4px;border-color:transparent;background:transparent}
.pl-quick-name span{min-width:0;font-weight:600}
.pl-quick-name[aria-expanded=true] svg{transform:rotate(90deg)}
.pl-quick-preview{margin-top:8px}
.pl-quick-meta{margin:4px 0 0 4px;font-size:12px}
`;
