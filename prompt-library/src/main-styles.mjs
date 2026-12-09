export const mainStyles = `
.pl-main-shell {
  display:grid;
  grid-template:"side results detail" minmax(0,1fr) / 208px 290px minmax(0,1fr);
  width:100%;height:100%;min-height:0;min-width:0;
}
.pl-main-shell :where(h1,h2,h3,p,ul,pre,dl,dd) { margin:0; }
.pl-main-shell :where(h1,h2,h3,p,strong,dd) { overflow-wrap:anywhere; }
.pl-main-shell :where(button,select,input):focus-visible { z-index:1; }
.pl-main-side,.pl-main-results,.pl-main-detail {
  display:flex;flex-direction:column;min-height:0;min-width:0;
}
.pl-main-side { grid-area:side;background:var(--pl-raised);border-inline-end:1px solid var(--pl-line); }
.pl-main-results { grid-area:results;border-inline-end:1px solid var(--pl-line); }
.pl-main-detail { grid-area:detail; }
.pl-main-side-header {
  display:flex;align-items:center;gap:8px;min-width:0;padding:16px 12px 12px;font-size:15px;
}
.pl-main-brand-icon {
  display:grid;place-items:center;flex:none;width:32px;height:32px;border:1px solid var(--pl-line);
  border-radius:8px;color:var(--pl-text);background:var(--pl-selected);
}
.pl-root .pl-main-side-close { display:none;margin-inline-start:auto; }
.pl-main-side-scroll,.pl-main-results-scroll,.pl-main-detail-scroll {
  flex:1;min-height:0;min-width:0;overflow:auto;overscroll-behavior:contain;
}
.pl-main-side-scroll { padding:0 8px 12px; }
.pl-main-nav-section { border-top:1px solid var(--pl-line);margin-top:12px;padding-top:8px; }
.pl-main-nav-heading {
  display:flex;align-items:center;justify-content:space-between;min-height:28px;padding:0 4px 0 8px;
}
.pl-main-nav-heading h2 { color:var(--pl-muted);font-size:12px;font-weight:600; }
.pl-root .pl-main-nav-heading .pl-icon-button,.pl-root .pl-main-category-action {
  width:28px;height:28px;min-height:28px;min-width:28px;color:var(--pl-muted);border-color:transparent;background:transparent;
}
.pl-main-nav-group { display:grid;gap:2px;min-width:0; }
.pl-root .pl-main-nav-choice {
  display:flex;justify-content:flex-start;gap:8px;width:100%;min-width:0;min-height:36px;
  text-align:start;background:transparent;border-color:transparent;padding:4px 7px;
}
.pl-root .pl-main-nav-choice[aria-pressed=true] {
  background:var(--pl-selected);border-color:color-mix(in srgb,var(--pl-accent) 40%,var(--pl-line));font-weight:600;
}
.pl-main-nav-label {
  flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.pl-main-count,.pl-main-use,.pl-main-result-count { color:var(--pl-muted);font-size:12px;font-variant-numeric:tabular-nums; }
.pl-main-count,.pl-main-use { flex:none;white-space:nowrap; }
.pl-main-category-row { display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:2px; }
.pl-main-side-footer {
  display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:12px 8px;border-top:1px solid var(--pl-line);
}
.pl-main-chip-row { display:flex;align-items:center;flex-wrap:wrap;gap:4px;min-width:0; }
.pl-main-tag-nav { padding-inline:8px; }
.pl-root .pl-main-tag-filter { display:inline-flex;min-height:24px;white-space:normal;text-align:start; }
.pl-root .pl-main-tag-filter[aria-pressed=true] {
  background:var(--pl-selected);border-color:var(--pl-accent);color:var(--pl-text);
}
.pl-main-results-header { display:grid;gap:8px;padding:16px 12px 12px;border-bottom:1px solid var(--pl-line); }
.pl-main-results-title { display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:8px;min-width:0; }
.pl-main-results-title > div:first-child { flex:1 1 108px;min-width:0; }
.pl-main-results-title h1 { font-size:17px;line-height:1.4;font-weight:650; }
.pl-main-results-title h1:focus,.pl-main-reader-header h2:focus { outline:none; }
.pl-main-results-buttons { display:flex;flex-wrap:wrap;gap:4px; }
.pl-root .pl-main-filter-toggle { display:none; }
.pl-main-search {
  display:flex;align-items:center;gap:8px;min-width:0;padding-inline:8px;
  color:var(--pl-muted);border:1px solid var(--pl-line);border-radius:8px;background:var(--pl-bg);
}
.pl-main-search svg { flex:none; }
.pl-root .pl-main-search input { flex:1;width:100%;padding-inline:0;border:0;background:transparent;color:var(--pl-text); }
.pl-root .pl-main-search:focus-within { outline:2px solid var(--pl-accent);outline-offset:2px; }
.pl-root .pl-main-search input:focus-visible { outline:none; }
.pl-main-results-tools { display:flex;justify-content:space-between;align-items:center;gap:4px;flex-wrap:wrap; }
.pl-main-sort { display:inline-flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0;color:var(--pl-muted);font-size:12px; }
.pl-root .pl-main-sort select,.pl-root .pl-main-clear { min-height:28px;padding:2px 6px;font-size:12px; }
.pl-root .pl-main-clear { color:var(--pl-muted);background:transparent;border-color:transparent; }
.pl-main-result-list { list-style:none;display:grid;align-content:start;gap:4px;padding:8px; }
.pl-main-result {
  display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:stretch;
  gap:0;min-width:0;border:1px solid var(--pl-line);border-radius:8px;background:var(--pl-bg);
}
.pl-main-result[data-active] {
  background:var(--pl-selected);border-color:color-mix(in srgb,var(--pl-accent) 42%,var(--pl-line));
  box-shadow:inset 2px 0 var(--pl-accent);
}
.pl-root .pl-main-result-open {
  display:grid;align-content:start;justify-content:stretch;gap:2px;min-width:0;
  border:0;background:transparent;border-radius:7px;padding:8px 4px 8px 8px;text-align:start;
}
.pl-root .pl-main-result-open:focus-visible { outline-offset:-2px; }
.pl-main-result-title,.pl-main-result-category,.pl-main-result-source { min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
.pl-main-result-title { font-size:14px;line-height:1.4; }
.pl-main-result-category,.pl-main-result-meta { color:var(--pl-muted);font-size:12px;line-height:1.5; }
.pl-root .pl-main-result-category { justify-self:start;padding:1px 6px;font-size:11px; }
.pl-main-result-meta { display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0 8px;min-width:0; }
.pl-main-result-source { flex:1 0 80px;max-width:100%; }
.pl-main-excerpt {
  display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;min-width:0;
  overflow:hidden;overflow-wrap:anywhere;white-space:normal;font-size:12px;line-height:1.5;margin-block:2px;
}
.pl-main-result-actions { display:grid;align-content:start;gap:2px;padding:4px; }
.pl-root .pl-main-result-actions .pl-icon-button {
  width:28px;height:28px;min-height:28px;min-width:28px;color:var(--pl-muted);border-color:transparent;background:transparent;
}
.pl-root .pl-main-pin[aria-pressed=true] { color:var(--pl-text);background:var(--pl-selected);border-color:var(--pl-accent); }
.pl-main-empty { display:grid;align-content:center;justify-items:center;gap:8px;text-align:center;padding:24px 12px;color:var(--pl-muted); }
.pl-main-empty strong { color:var(--pl-text);font-size:14px; }
.pl-main-empty span { font-size:12px; }
.pl-main-empty-reader { flex:1;min-height:0;overflow:auto; }
.pl-main-results-empty { min-height:min(100%,210px); }
.pl-main-detail-bar { display:none;padding:8px 12px;border-bottom:1px solid var(--pl-line); }
.pl-main-reader {
  display:grid;align-content:start;gap:20px;max-width:820px;margin-inline:auto;padding:20px 24px 24px;min-width:0;
}
.pl-main-reader-header { display:grid;gap:8px;min-width:0; }
.pl-main-reader-kicker,.pl-main-reader-kicker > span { display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0; }
.pl-main-reader-kicker { gap:12px;color:var(--pl-muted);font-size:12px;overflow-wrap:anywhere; }
.pl-main-reader-kicker .pl-main-pinned-label { color:var(--pl-text); }
.pl-main-reader-header h2 { font-size:24px;line-height:1.3;font-weight:650; }
.pl-main-reader-actions,.pl-main-form-actions { display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0; }
.pl-main-reader-meta {
  display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px;
  padding:12px 0;border-block:1px solid var(--pl-line);font-size:13px;
}
.pl-main-reader-meta > div { display:grid;align-content:start;gap:2px;min-width:0; }
.pl-main-reader-meta dt { color:var(--pl-muted);font-size:12px; }
.pl-main-reader-meta dd { font-variant-numeric:tabular-nums; }
.pl-main-meta-wide { grid-column:1 / -1; }
.pl-main-source-note { white-space:pre-wrap; }
.pl-main-reader-content { display:grid;gap:8px;min-width:0; }
.pl-main-content-heading { display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:4px 8px; }
.pl-main-content-heading h3 { font-size:14px;font-weight:650; }
.pl-main-reader-content pre {
  white-space:pre-wrap;overflow-wrap:anywhere;tab-size:4;min-width:0;padding:12px 16px;
  border-radius:8px;border:1px solid var(--pl-line);background:var(--pl-raised);
  font:inherit;font-size:14px;line-height:1.75;user-select:text;
}
.pl-main-reader-footer { border-top:1px solid var(--pl-line);padding-top:12px; }
.pl-main-edit-pane { display:flex;flex-direction:column;flex:1;min-width:0;min-height:0; }
.pl-main-edit-pane > h2 {
  font-size:17px;font-weight:650;padding:12px 24px;border-bottom:1px solid var(--pl-line);
}
.pl-main-editor,.pl-main-dialog { display:flex;flex-direction:column;gap:12px;min-width:0;min-height:0; }
.pl-main-edit-pane .pl-main-editor { flex:1;gap:0; }
.pl-main-edit-fields,.pl-main-import-choices { border:0;padding:0;margin:0;min-inline-size:0; }
.pl-main-edit-fields { display:grid;gap:12px;align-content:start; }
.pl-main-edit-pane .pl-main-edit-fields { flex:1;min-height:0;overflow:auto;padding:16px 24px; }
.pl-main-field { display:grid;gap:4px;min-width:0;overflow-wrap:anywhere; }
.pl-main-field > :where(input,select,textarea) { width:100%; }
.pl-main-field-row { display:flex;flex-wrap:wrap;align-items:end;gap:8px;min-width:0; }
.pl-main-field-row > .pl-main-field { flex:1 1 150px; }
.pl-main-field-row > button { flex:0 1 auto; }
.pl-main-hint,.pl-main-export-option small { color:var(--pl-muted);font-size:12px;overflow-wrap:anywhere; }
.pl-main-tag-editor { display:flex;align-items:center;flex-wrap:wrap;gap:4px;min-width:0; }
.pl-root .pl-main-tag-editor > input { flex:1 1 132px; }
.pl-root .pl-main-edit-tag { display:inline-flex;align-items:center;min-width:0;gap:4px;padding-inline-end:2px; }
.pl-root .pl-main-edit-tag > .pl-icon-button {
  flex:none;width:20px;height:20px;min-width:20px;min-height:20px;border-color:transparent;background:transparent;
}
.pl-main-editor-footer { display:grid;gap:8px;min-width:0; }
.pl-main-edit-pane .pl-main-editor-footer { padding:12px 24px;border-top:1px solid var(--pl-line); }
.pl-main-editor-footer > .pl-error { max-height:96px;overflow:auto; }
.pl-main-form-actions { justify-content:flex-end; }
.pl-main-leading-action { margin-inline-end:auto; }
.pl-main-dialog-copy { overflow-wrap:anywhere; }
.pl-main-file-pick {
  position:relative;display:inline-flex;align-items:center;gap:6px;min-height:32px;max-width:100%;
  padding:4px 10px;border:1px solid var(--pl-line);border-radius:7px;overflow:hidden;cursor:pointer;
}
.pl-main-file-pick:focus-within { outline:2px solid var(--pl-accent);outline-offset:2px; }
.pl-main-file-pick input { position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer; }
.pl-main-file-pick:has(input:disabled) { opacity:.58; }
.pl-main-import-choices { display:grid;gap:4px; }
.pl-main-import-choices legend { padding:0;margin-bottom:4px;font-weight:600; }
.pl-main-option-line,.pl-main-import-choices label { display:flex;gap:8px;align-items:baseline;overflow-wrap:anywhere; }
.pl-main-option-line > input,.pl-main-import-choices input { flex:none;align-self:center;margin:0; }
.pl-main-option-line > input { align-self:start;margin-top:4px; }
.pl-main-option-line small { display:block; }
.pl-root .pl-main-export-option { justify-content:flex-start;gap:8px;padding:8px 12px;text-align:start; }
.pl-main-export-option > span { display:grid;gap:2px;min-width:0; }
@media (hover:hover) {
  .pl-main-file-pick:hover { background:var(--pl-hover); }
}
@container (max-width:900px) {
  .pl-main-shell { grid-template:"results detail" minmax(0,1fr) / minmax(248px,38%) minmax(0,1fr); }
  .pl-main-shell[data-filters] { grid-template-areas:"side side" "results detail";grid-template-rows:minmax(0,44%) minmax(0,1fr); }
  .pl-main-side { display:none;border-inline-end:0;border-bottom:1px solid var(--pl-line); }
  .pl-main-shell[data-filters] .pl-main-side { display:flex; }
  .pl-main-side-header { padding:8px 12px; }
  .pl-main-side-scroll { display:grid;grid-template-columns:repeat(3,minmax(0,1fr));align-items:start;gap:12px; }
  .pl-main-nav-section { margin-top:0;padding-top:0;border-top:0; }
  .pl-main-side-footer { display:flex;padding:8px 12px; }
  .pl-root .pl-main-side-close,.pl-root .pl-main-filter-toggle { display:inline-flex; }
  .pl-main-reader { padding-inline:16px; }
  .pl-main-edit-pane > h2,.pl-main-edit-pane .pl-main-edit-fields,.pl-main-edit-pane .pl-main-editor-footer { padding-inline:16px; }
}
@container (max-width:660px) {
  .pl-main-shell { grid-template:"results" minmax(0,1fr) / minmax(0,1fr); }
  .pl-main-shell[data-filters] { grid-template-areas:"side" "results"; }
  .pl-main-shell[data-detail] { grid-template-areas:"detail";grid-template-rows:minmax(0,1fr); }
  .pl-main-shell[data-detail] :is(.pl-main-results,.pl-main-side) { display:none; }
  .pl-main-results { border-inline-end:0; }
  .pl-main-detail { display:none; }
  .pl-main-shell[data-detail] .pl-main-detail { display:flex; }
  .pl-main-detail-bar { display:block; }
  .pl-main-side-scroll { display:block; }
  .pl-main-nav-section { border-top:1px solid var(--pl-line);margin-top:8px;padding-top:4px; }
  .pl-main-results-title > div:first-child { flex-basis:104px; }
  .pl-main-reader { padding:16px; }
  .pl-main-reader-header h2 { font-size:21px; }
}
`;
