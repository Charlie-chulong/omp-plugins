export const panelStyles = `
.vl-panel {
  --vl-panel: color-mix(in srgb, var(--vl-bg) 96%, var(--vl-text));
  --vl-rule: color-mix(in srgb, var(--vl-bg) 86%, var(--vl-text));
  display:flex; flex:1; flex-direction:column; min-height:0; min-width:0; height:100%;
  color:var(--vl-text); background:var(--vl-bg); font:14px/1.55 system-ui,sans-serif;
}
.vl-panel *, .vl-panel *::before, .vl-panel *::after { box-sizing:border-box; }
.vl-panel h1 { margin:0 0 12px; font-size:22px; font-weight:650; line-height:1.25; }
.vl-panel h2 { margin:0; font-size:15px; font-weight:600; }
.vl-panel p { margin:8px 0; }
.vl-panel :is(button, textarea, input) { font:inherit; color:inherit; }
.vl-panel button:not(:disabled), .vl-course summary { cursor:pointer; }
.vl-panel button:disabled { opacity:.5; }
.vl-panel :is(button,textarea,input,summary,a):focus-visible { outline:2px solid var(--vl-accent); outline-offset:2px; }
.vl-scroll { flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; }
.vl-content { width:min(100%, 780px); margin:auto; padding:24px clamp(14px, 4vw, 32px) 28px; }
.vl-picker { width:min(100%, 660px); padding-top:36px; }
.vl-muted { color:var(--vl-muted); }
.vl-button { border:1px solid var(--vl-rule); background:var(--vl-panel); padding:4px 9px; border-radius:6px; min-height:30px; }
.vl-button:hover:not(:disabled), .vl-project-row:hover:not(:disabled) { background:color-mix(in srgb,var(--vl-panel) 93%,var(--vl-text)); }
.vl-button[aria-pressed='true'] { border-color:var(--vl-accent); color:var(--vl-accent); }
.vl-project-list { list-style:none; padding:0; margin:0; }
.vl-project-list:empty { display:none; }
.vl-project-row { display:flex; width:100%; align-items:center; justify-content:space-between; gap:14px; background:transparent; padding:10px 12px; border:1px solid transparent; border-radius:7px; text-align:left; }
.vl-project-row > span:first-child { display:grid; min-width:0; }
.vl-project-row > span:last-child { color:var(--vl-muted); }
.vl-project-row strong { font-weight:600; overflow-wrap:anywhere; }
.vl-project-row small, .vl-course small { color:var(--vl-muted); font-size:12px; overflow-wrap:anywhere; }
.vl-project-list li + li { border-top:1px solid var(--vl-rule); }
.vl-saved-projects { margin-top:24px; }
.vl-saved-projects h2 { color:var(--vl-muted); margin:0 0 5px; }
.vl-course summary { padding:8px 12px; font-weight:600; }
.vl-course ul { margin-left:14px; }
.vl-toolbar { display:flex; gap:10px; align-items:center; padding:8px 14px; border-bottom:1px solid var(--vl-rule); }
.vl-toolbar-title { flex:1; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.vl-toolbar button { flex:none; }
.vl-alert { margin-bottom:12px; border:1px solid color-mix(in srgb,var(--vl-danger) 45%,var(--vl-rule)); color:var(--vl-danger); border-radius:7px; padding:8px 12px; overflow-wrap:anywhere; }
.vl-alert .vl-button { margin:6px 0 0; }
.vl-intro, .vl-thread { margin:0 0 16px; }
.vl-thread h1 { margin-top:12px; }
.vl-answer { margin:0 0 12px; padding:12px 14px; border:1px solid var(--vl-rule); border-radius:9px; background:var(--vl-panel); overflow-wrap:anywhere; }
.vl-answer h2 { margin:0 0 6px; white-space:pre-wrap; }
.vl-actions, .vl-archive { display:flex; flex-wrap:wrap; gap:6px; }
.vl-answer .vl-actions { margin-top:10px; }
.vl-quote { max-width:100%; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.vl-archive { justify-content:flex-end; margin-top:20px; }
.vl-archive button:last-child { color:var(--vl-danger); }
.vl-composer-dock { flex:none; width:min(100%, 780px); padding:8px clamp(14px, 4vw, 32px) 14px; margin-inline:auto; }
.vl-composer { display:grid; gap:8px; padding:12px; border:1px solid var(--vl-rule); border-radius:13px; background:var(--vl-panel); box-shadow:0 2px 5px #0001; }
.vl-composer:focus-within { border-color:color-mix(in srgb,var(--vl-muted) 45%,var(--vl-rule)); }
.vl-composer textarea { display:block; width:100%; min-width:0; min-height:44px; max-height:min(28vh, 200px); field-sizing:content; resize:none; border:0; padding:0 3px; border-radius:0; background:transparent; }
.vl-composer textarea:focus-visible { outline:none; }
.vl-composer textarea::placeholder { color:var(--vl-muted); }
.vl-composer-bar { display:flex; align-items:center; justify-content:space-between; gap:8px; min-width:0; }
.vl-panel .vl-send { flex:none; display:grid; place-items:center; width:29px; height:29px; padding:0; border:0; border-radius:50%; background:color-mix(in srgb,var(--vl-text) 29%,var(--vl-panel)); color:var(--vl-text); }
.vl-panel .vl-send:hover:not(:disabled) { background:color-mix(in srgb,var(--vl-text) 42%,var(--vl-panel)); }
.vl-panel .vl-send:disabled { opacity:.45; }
.vl-model { min-width:0; }
.vl-panel .vl-model-trigger { display:flex; align-items:center; gap:5px; max-width:min(100%, 250px); min-height:29px; padding:3px 5px; border:0; border-radius:6px; background:transparent; color:var(--vl-muted); text-align:left; white-space:nowrap; }
.vl-model-trigger span { overflow:hidden; text-overflow:ellipsis; }
.vl-model-trigger svg { flex:none; }
.vl-panel .vl-model-trigger:hover:not(:disabled) { background:color-mix(in srgb,var(--vl-panel) 92%,var(--vl-text)); color:var(--vl-text); }
.vl-model-popover { position:fixed; inset:auto; margin:0; padding:5px; border:1px solid var(--vl-rule); border-radius:10px; overflow:auto; overscroll-behavior:contain; color:var(--vl-text); background:var(--vl-panel); box-shadow:0 10px 32px #0004; }
.vl-model-search { position:sticky; top:-5px; z-index:1; background:var(--vl-panel); padding:3px 3px 6px; }
.vl-model-search input { width:100%; padding:5px 8px; border:1px solid var(--vl-rule); border-radius:6px; background:var(--vl-bg); }
.vl-model-search input:focus-visible { outline:1px solid var(--vl-accent); outline-offset:0; }
.vl-panel .vl-model-option { display:flex; align-items:center; justify-content:space-between; gap:8px; width:100%; border:0; border-radius:6px; padding:5px 8px; text-align:left; background:transparent; }
.vl-model-option span { min-width:0; }
.vl-model-option :is(strong,small) { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.vl-model-option strong { font-size:13px; font-weight:500; }
.vl-model-option small, .vl-model-message { font-size:12px; color:var(--vl-muted); }
.vl-model-option[aria-pressed='true'] > span:last-child { color:var(--vl-accent); }
.vl-model-option:hover, .vl-model-option:focus-visible { background:color-mix(in srgb,var(--vl-panel) 91%,var(--vl-text)); }
.vl-model-message { padding:6px 8px; }
.vl-model-message button { padding:0; border:0; color:var(--vl-accent); background:none; }
.vl-visually-hidden { position:absolute; width:1px; height:1px; clip-path:inset(50%); overflow:hidden; white-space:nowrap; }
`;
