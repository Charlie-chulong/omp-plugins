export const CANDIDATE_STYLES = `
.wp-candidate {
  display: block;
  width: 100%;
  border: 0;
  border-radius: var(--wp-cover-radius);
  padding: 0;
  background: transparent;
  color: var(--wp-fg);
  font: inherit;
  text-align: start;
  cursor: pointer;
}
.wp-candidate:disabled { cursor: default; opacity: .6; }
.wp-candidate:focus-visible {
  outline: 2px solid var(--wp-accent);
  outline-offset: -2px;
}
.wp-candidate-cover {
  position: relative;
  display: grid;
  place-items: center;
  height: var(--wp-cover-height);
  border-radius: var(--wp-cover-radius);
  overflow: hidden;
  background: color-mix(in srgb, var(--wp-muted) 9%, var(--wp-surface));
}
.wp-candidate-cover::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  border: 1px solid var(--wp-border);
}
@media (hover: hover) and (pointer: fine) {
  .wp-candidate:enabled:hover .wp-candidate-cover::after { border-color: var(--wp-accent); }
}
.wp-candidate:enabled:active .wp-candidate-cover { opacity: .82; }
.wp-candidate[data-configured=true] .wp-candidate-cover::after {
  border: 2px solid color-mix(in srgb, var(--wp-muted) 65%, var(--wp-surface));
}
.wp-candidate[data-applied=true] .wp-candidate-cover::after,
.wp-candidate[data-managing=true][aria-pressed=true] .wp-candidate-cover::after {
  border: 2px solid var(--wp-accent);
  box-shadow: inset 0 0 0 1px var(--wp-surface);
}
.wp-candidate-cover img { position: absolute; width: 100%; height: 100%; object-fit: cover; }
.wp-candidate-placeholder {
  color: var(--wp-muted);
  font-size: .86em;
  line-height: 1.25;
  text-align: center;
  overflow-wrap: anywhere;
  padding-inline: 6px;
}
.wp-candidate-kind, .wp-candidate-check, .wp-candidate-status {
  position: absolute;
  box-sizing: border-box;
  border-radius: var(--wp-badge-radius);
  color: var(--wp-fg);
  background: var(--wp-surface);
  box-shadow: 0 1px 3px color-mix(in srgb, var(--wp-fg) 15%, transparent);
}
.wp-candidate-kind, .wp-candidate-check {
  display: grid;
  place-items: center;
  top: 6px;
  width: 20px;
  height: 20px;
}
.wp-candidate-kind {
  inset-inline-end: 6px;
  background: color-mix(in srgb, var(--wp-surface) 86%, transparent);
  backdrop-filter: blur(8px);
}
.wp-candidate-check { inset-inline-start: 6px; border: 1px solid var(--wp-border); }
.wp-candidate-status {
  bottom: 6px;
  inset-inline-start: 6px;
  max-width: calc(100% - 12px);
  padding: 3px 7px;
  font-size: .82em;
  line-height: 1.2;
  font-weight: 600;
}
.wp-candidate[data-applied=true] .wp-candidate-status,
.wp-candidate[aria-pressed=true] .wp-candidate-check {
  background: var(--wp-accent);
  color: var(--wp-accent-fg);
  border-color: var(--wp-accent);
}
.wp-candidate-name, .wp-candidate-status {
  display: block;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.wp-candidate-name {
  box-sizing: border-box;
  margin-top: var(--wp-name-gap);
  padding-inline: 5px;
  height: var(--wp-name-height);
  line-height: 1.25;
}
.wp-candidate[data-configured=true] .wp-candidate-name { font-weight: 600; }
`;
