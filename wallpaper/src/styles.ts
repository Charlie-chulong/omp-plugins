import { CANDIDATE_STYLES } from "./candidate-styles.js";

export const WALLPAPER_STYLES = `
.wp-root {
  --wp-border: color-mix(in srgb, var(--wp-fg) 18%, var(--wp-surface));
  --wp-soft: color-mix(in srgb, var(--wp-fg) 5%, var(--wp-surface));
  --wp-tint: color-mix(in srgb, var(--wp-accent) 12%, var(--wp-surface));
  --wp-secondary: color-mix(in srgb, var(--wp-muted) 70%, var(--wp-fg));
  display: grid;
  gap: 14px;
  max-width: 860px;
  color: var(--wp-fg);
  font: inherit;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.wp-root *, .wp-root *::after { box-sizing: border-box; min-width: 0; }
.wp-root :is(h3,p) { margin: 0; }
.wp-root :is(h3,strong) { font-size: 1.05em; font-weight: 650; }
.wp-root small, .wp-root .wp-empty { color: var(--wp-secondary); font-size: .92em; }
.wp-root .wp-card, .wp-root .wp-stack { display: grid; gap: 9px; }
.wp-root .wp-card {
  gap: 16px;
  padding: clamp(14px, 2.2vw, 22px);
  background: var(--wp-surface);
  border: 1px solid var(--wp-border);
  border-radius: 16px;
}
.wp-root .wp-summary { background: linear-gradient(115deg, var(--wp-tint), var(--wp-surface) 75%); }
.wp-root .wp-row, .wp-root .wp-actions, .wp-root .wp-notice {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
}
.wp-root .wp-row, .wp-root .wp-notice { justify-content: space-between; }
.wp-root .wp-notice p, .wp-root .wp-value { flex: 1 1 180px; }
.wp-root .wp-badge {
  display: inline-flex; align-items: center; padding: 3px 9px; border-radius: 99px;
  background: var(--wp-soft); border: 1px solid var(--wp-border); font-size: .87em; font-weight: 600;
}
.wp-root .wp-notice, .wp-root .wp-confirm, .wp-root .wp-empty {
  padding: 14px; border-radius: 12px; background: var(--wp-soft); border: 1px solid var(--wp-border);
}
.wp-root .wp-empty { display: grid; justify-items: center; gap: 10px; padding: 26px; }
.wp-root .wp-confirm { border-color: var(--wp-danger); }
.wp-root .wp-rejections { max-height: 160px; overflow: auto; }
.wp-root :is(button:not(.wp-candidate), input:not([type=range])) {
  font: inherit; color: var(--wp-fg); background: var(--wp-surface); border: 1px solid var(--wp-border);
  border-radius: 9px; padding: 7px 12px; min-height: 34px;
}
.wp-root input:not([type=range]) { flex: 1 1 170px; background: var(--wp-soft); }
.wp-root input::placeholder { color: var(--wp-secondary); }
.wp-root input[aria-invalid=true]:not([type=range]) { border-color: var(--wp-danger); }
.wp-root button:not(.wp-candidate) { cursor: pointer; font-weight: 550; }
.wp-root :is(button,input):disabled { opacity: .55; cursor: not-allowed; }
.wp-root :focus-visible { outline: 2px solid var(--wp-accent); outline-offset: 2px; }
.wp-root .wp-segments { display: flex; gap: 3px; padding: 4px; background: var(--wp-soft); border-radius: 12px; }
.wp-root .wp-segments button { background: transparent; border-color: transparent; min-width: 4.2em; flex: 1; }
.wp-root .wp-chips { gap: 5px; }
.wp-root .wp-chips button { font-size: .9em; min-height: 29px; padding: 4px 10px; border-radius: 99px; }
.wp-root .wp-chips button[aria-pressed=true] { background: var(--wp-tint); border-color: var(--wp-accent); }
.wp-root .wp-segments button[aria-checked=true], .wp-root :is(button,span).wp-primary {
  background: var(--wp-accent); color: var(--wp-accent-fg); border-color: var(--wp-accent);
}
.wp-root .wp-danger, .wp-root button.wp-danger, .wp-root [role=alert] {
  color: color-mix(in srgb, var(--wp-danger) 74%, var(--wp-fg));
}
.wp-root .wp-opacity { border-top: 1px solid var(--wp-border); padding-top: 14px; }
.wp-root output { font: 600 1em ui-monospace, monospace; font-variant-numeric: tabular-nums; }
.wp-root input[type=range] {
  appearance: none; width: 100%; height: 24px; margin: 0; cursor: pointer;
  background: linear-gradient(to right, var(--wp-accent) var(--wp-fill), var(--wp-border) var(--wp-fill)) center / 100% 6px no-repeat;
}
.wp-root input[type=range]::-webkit-slider-thumb {
  appearance: none; width: 18px; height: 18px; border-radius: 50%; background: var(--wp-accent);
  border: 3px solid var(--wp-surface); box-shadow: 0 0 0 1px var(--wp-accent);
}
@media (hover: hover) and (pointer: fine) {
  .wp-root button:not(.wp-candidate):enabled:hover { box-shadow: 0 0 0 1px var(--wp-accent); }
}
@media (prefers-reduced-motion: no-preference) {
  .wp-root button:not(.wp-candidate) { transition: transform 120ms ease-out; }
  .wp-root button:not(.wp-candidate):enabled:active { transform: scale(.97); }
}
${CANDIDATE_STYLES}
`;
