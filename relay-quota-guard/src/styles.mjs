export function themeStyle({ colors }) {
  return {
    '--bg': colors.surface0, '--fg': colors.foreground, '--dim': colors.foregroundMuted,
    '--accent': colors.accent, '--on-accent': colors.accentForeground, '--bad': colors.statusDanger,
  };
}

export const styles = `
.rqg{--line:color-mix(in srgb,var(--fg) 16%,var(--bg));--card:color-mix(in srgb,var(--fg) 3%,var(--bg));--tint:color-mix(in srgb,var(--accent) 10%,var(--bg));--ok:color-mix(in srgb,#18ae85 76%,var(--fg));--warn:color-mix(in srgb,#e9a021 75%,var(--fg));container:quota / inline-size;background:var(--bg);color:var(--fg);width:100%;height:100%;min-height:0;overflow:auto;scrollbar-color:var(--line) transparent;overflow-wrap:anywhere;font:14px/1.55 'Segoe UI','Microsoft YaHei UI',sans-serif;font-variant-numeric:tabular-nums}
.rqg,.rqg *{box-sizing:border-box;min-width:0}
.rqg :where(h1,h2,h3,p){margin:0}
.rqg h1{font-size:20px}.rqg h2{font-size:16px}.rqg h3{font-size:14px}
.rqg :where(small,.dim){color:var(--dim);font-size:12px}
.rqg .flow{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;align-content:start}
.rqg .wrap{padding:18px;max-width:1440px;margin:auto}
.rqg .row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.rqg .spread{justify-content:space-between}.rqg .grow{flex:1 1 130px}
.rqg .card,.rqg dialog{padding:15px;border:1px solid var(--line);border-radius:12px;background:var(--card);color:var(--fg)}
.rqg .selected{border-color:var(--accent);background:var(--tint)}
.rqg .layout{display:grid;grid-template-columns:minmax(240px,26%) minmax(0,1fr);gap:16px;align-items:start}
.rqg .fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,165px),1fr));gap:10px}
.rqg :where(input,button,textarea,select){font:inherit;color:inherit;accent-color:var(--accent);max-width:100%}
.rqg :where(button,input:not([type=checkbox]),select,textarea){border:1px solid var(--line);border-radius:7px;min-height:32px;padding:5px 10px;background:var(--bg)}
.rqg :where(input:not([type=checkbox]),select,textarea){display:block;width:100%;margin-top:4px}
.rqg textarea{resize:vertical}.rqg :where(input,textarea)::placeholder{color:var(--dim)}
.rqg button,.rqg select,.rqg input[type=checkbox],.rqg summary{cursor:pointer}
.rqg button{overflow-wrap:anywhere}.rqg button.link{padding:0;background:none;border:none;text-align:left;font-weight:650}
.rqg :disabled{cursor:not-allowed;opacity:.52}
.rqg :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.rqg .primary{background:var(--accent);border-color:var(--accent);color:var(--on-accent);font-weight:600}
.rqg .switch{display:inline-flex;gap:7px;align-items:center;cursor:pointer}
.rqg .switch input{appearance:none;display:flex;align-items:center;flex:none;margin:0;padding:2px;background:var(--dim);border:0;border-radius:30px;width:31px;height:18px}
.rqg .switch input:before{content:'';height:14px;width:14px;border-radius:50%;background:var(--bg)}
.rqg .switch input:checked{background:var(--accent)}.rqg .switch input:checked:before{background:var(--on-accent);transform:translateX(13px)}
.rqg .good{--tone:var(--ok)}.rqg .warn{--tone:var(--warn)}.rqg .bad{--tone:var(--bad)}
.rqg .badge,.rqg .notice{background:color-mix(in srgb,var(--tone,var(--dim)) 12%,var(--bg));border-radius:7px;padding:9px 12px;border-left:3px solid var(--tone,var(--dim))}
.rqg .badge{font-size:12px;padding:2px 9px;border:0;border-radius:30px}.rqg .badge:before{content:'';display:inline-block;width:7px;height:7px;margin-right:6px;border-radius:50%;background:var(--tone,var(--dim))}
.rqg .track{border-radius:6px;background:var(--line);height:6px;overflow:hidden;margin-top:6px}.rqg .track>div{height:100%;background:var(--tone)}
.rqg .scroll{overflow:auto;max-height:300px;overscroll-behavior:contain}
.rqg .models{display:grid;gap:6px;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));padding:6px 0}
.rqg table{border-collapse:collapse;width:100%;text-align:left;font-size:13px}.rqg :where(td,th){border-bottom:1px solid var(--line);padding:7px;white-space:nowrap}.rqg td:first-child,.rqg td:last-child{white-space:normal;min-width:108px}.rqg th{position:sticky;top:0;background:var(--card);color:var(--dim)}
.rqg dialog{width:min(480px,94vw);max-height:90vh;overflow:auto;margin:auto;font:inherit;box-shadow:0 15px 60px #0003}.rqg dialog::backdrop{background:#10162377}
.rqg .feedback{position:sticky;top:6px;z-index:2;box-shadow:0 4px 15px #0001}
@media(hover:hover) and (pointer:fine){.rqg button:not(:disabled):hover{border-color:var(--accent);text-decoration:underline}}
@media(prefers-reduced-motion:no-preference){.rqg button:active:not(:disabled,:focus-visible){transform:scale(.98)}}
@container quota (max-width:760px){.rqg .layout{grid-template-columns:minmax(0,1fr)}.rqg .wrap,.rqg .card{padding:11px}.rqg .layout>aside{max-height:350px;overflow:auto}}
`;
