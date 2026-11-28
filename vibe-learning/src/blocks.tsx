import { ParseError, renderToString } from "katex";
import MarkdownIt from "markdown-it";
import { Fragment, createElement, useEffect, useId, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import type { Block } from "./contracts.js";

type OpenSource = (url: string) => void;
type ReadAsset = (kind: "notes" | "image", name: string) => Promise<string>;
type Fields = Record<string, unknown>;

const markdown = new MarkdownIt({ html: false, breaks: true, linkify: true });
const markdownTags = new Set(["p", "strong", "em", "s", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "table", "thead", "tbody", "tr", "th", "td"]);
type MarkdownToken = ReturnType<MarkdownIt["parse"]>[number];

function sourceUrl(value: string | null): string | undefined {
  if (!value || value.length > 4096 || !/^https?:\/\//i.test(value)) return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password && url.href.length <= 4096) return url.href;
  } catch {
    // Invalid link syntax remains visible as text.
  }
}

function renderMarkdown(tokens: MarkdownToken[], onSource: OpenSource): ReactNode[] {
  let cursor = 0;
  const group = (): ReactNode[] => {
    const children: ReactNode[] = [];
    while (cursor < tokens.length) {
      const key = cursor;
      const token = tokens[cursor++];
      if (token.nesting < 0) break;
      if (token.nesting > 0) {
        const body = group();
        if (token.hidden) children.push(<Fragment key={key}>{body}</Fragment>);
        else if (token.tag === "a") {
          const href = sourceUrl(token.attrGet("href"));
          children.push(href ? <a key={key} href={href} title={token.attrGet("title") ?? undefined}
            onClick={event => { event.preventDefault(); onSource(href); }}
            onAuxClick={event => { event.preventDefault(); if (event.button === 1) onSource(href); }}>{body}</a>
            : <Fragment key={key}>{body}</Fragment>);
        } else if (markdownTags.has(token.tag)) {
          const start = token.tag === "ol" ? Number(token.attrGet("start") ?? 1) : undefined;
          const align = /^text-align:(left|center|right)$/.exec(token.attrGet("style") ?? "")?.[1] as CSSProperties["textAlign"];
          children.push(createElement(token.tag, { key, start, scope: token.tag === "th" ? "col" : undefined, style: align ? { textAlign: align } : undefined }, body));
        } else children.push(<Fragment key={key}>{body}</Fragment>);
        continue;
      }
      switch (token.type) {
        case "inline": children.push(<Fragment key={key}>{renderMarkdown(token.children ?? [], onSource)}</Fragment>); break;
        case "fence":
        case "code_block": children.push(<pre key={key}><code>{token.content}</code></pre>); break;
        case "code_inline": children.push(<code key={key}>{token.content}</code>); break;
        case "hardbreak":
        case "softbreak": children.push(<br key={key} />); break;
        case "hr": children.push(<hr key={key} />); break;
        // Markdown images are text; the only image bytes we load are scoped screenshot assets.
        default: children.push(token.content);
      }
    }
    return children;
  };
  return group();
}

function Markdown({ source, onSource }: { source: string; onSource: OpenSource }) {
  const tokens = useMemo(() => markdown.parse(source, {}), [source]);
  return <div className="vl-block-md">{renderMarkdown(tokens, onSource)}</div>;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";
const svgTags = new Set(("svg g defs title desc symbol use path rect circle ellipse line polyline polygon text tspan textPath " +
  "marker linearGradient radialGradient stop clipPath mask pattern filter feBlend feColorMatrix feComponentTransfer " +
  "feFuncA feFuncB feFuncG feFuncR feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight " +
  "feDropShadow feFlood feGaussianBlur feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting " +
  "feSpotLight feTile feTurbulence").split(" "));
const svgStyles = new Set(("alignment-baseline baseline-shift clip-path clip-rule color color-interpolation-filters " +
  "display dominant-baseline fill fill-opacity fill-rule filter flood-color flood-opacity font-family font-size font-style " +
  "font-weight letter-spacing lighting-color marker-end marker-mid marker-start mask opacity paint-order shape-rendering " +
  "stop-color stop-opacity stroke stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit " +
  "stroke-opacity stroke-width text-anchor text-decoration transform transform-box transform-origin vector-effect " +
  "visibility white-space word-spacing").split(" "));
const svgAttributes = new Set(("amplitude azimuth baseFrequency bias clipPathUnits cx cy d diffuseConstant divisor dx dy elevation " +
  "exponent edgeMode fr fx fy gradientTransform gradientUnits height in in2 intercept k1 k2 k3 k4 kernelMatrix kernelUnitLength " +
  "lengthAdjust limitingConeAngle markerHeight markerUnits markerWidth maskContentUnits maskUnits mode numOctaves " +
  "offset operator order orient pathLength patternContentUnits patternTransform patternUnits points pointsAtX pointsAtY pointsAtZ " +
  "preserveAlpha preserveAspectRatio primitiveUnits r radius refX refY result rotate rx ry scale seed slope spacing specularConstant " +
  "specularExponent spreadMethod startOffset stdDeviation stitchTiles surfaceScale tableValues targetX targetY textLength type values " +
  "viewBox width x x1 x2 xChannelSelector y y1 y2 yChannelSelector z filterUnits").split(" "));
const svgId = /^[-\w.:]+$/;
const svgClass = /^[a-zA-Z_-][\w-]*$/;
const localPaint = /^url\(\s*(?:"#([-\w.:]+)"|'#([-\w.:]+)'|#([-\w.:]+))\s*\)$/i;
const themeVar = /^var\(\s*--(accent(?:-soft|-ink)?|ink(?:-[23])?|rule|sheet|paper|code-bg|marker(?:-ink)?|ok(?:-soft)?|r-(?:contains|isa|needs|causes|contrast|extends|example))\s*\)$/;
const svgValue = /^[\p{L}\p{N}\s.,%+#'"\-*/()]+$/u;
const svgFunction = /^(?:rgb|rgba|hsl|hsla|matrix|translate(?:x|y)?|rotate|scale(?:x|y)?|skew(?:x|y)?|calc)$/i;
const camelCase = (name: string) => name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());

function safeSvgValue(name: string, value: string, prefix: string): string | undefined {
  const local = localPaint.exec(value);
  if (local && /^(?:clip-path|fill|filter|marker-(?:start|mid|end)|mask|stroke)$/.test(name)) {
    return `url(#${prefix}${local[1] ?? local[2] ?? local[3]})`;
  }
  if (themeVar.test(value)) return value;
  // Exclude all other URL/CSS functions, escaped spellings and CSS comments.
  if (!svgValue.test(value) || value.includes("/*")) return;
  if ([...value.matchAll(/([-\w]+)\s*\(/g)].some((match) => !svgFunction.test(match[1]))) return;
  return value;
}

function scopedSvgStyles(root: Element, prefix: string): string {
  const sources = root.querySelectorAll("style");
  if (!sources.length) return "";
  // Parse in an unattached sheet. Only copy simple SVG tag/class selectors
  // and the same validated declarations accepted by presentation attributes.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(Array.from(sources, source => source.textContent).join("\n"));
  const scope = `:where([data-vl-drawing="${prefix}"])`;
  const css: string[] = [];
  for (const rule of Array.from(sheet.cssRules)) {
    if (rule.type !== CSSRule.STYLE_RULE) continue;
    const { selectorText, style } = rule as CSSStyleRule;
    const selectors = selectorText.split(",").flatMap(selector => {
      const match = /^([a-zA-Z][\w-]*)?(?:\.([a-zA-Z_-][\w-]*))?$/.exec(selector.trim());
      if (!match) return [];
      const [, tag, className] = match;
      if (tag ? !svgTags.has(tag) : !className) return [];
      return `${scope} ${tag ?? ""}${className ? `.${prefix}${className}` : ""}`;
    });
    if (!selectors.length) continue;
    const declarations: string[] = [];
    for (const name of Array.from(style)) {
      if (!svgStyles.has(name) || style.getPropertyPriority(name)) continue;
      const value = safeSvgValue(name, style.getPropertyValue(name).trim(), prefix);
      if (value !== undefined) declarations.push(`${name}:${value}`);
    }
    if (declarations.length) css.push(`${selectors.join(",")}{${declarations.join(";")}}`);
  }
  return css.join("\n");
}

function renderSvg(node: Node, prefix: string, page: number | undefined, depth = 0, key = 0): ReactNode {
  if (node.nodeType === 3 || node.nodeType === 4) return node.nodeValue;
  if (node.nodeType !== 1 || depth > 40) return null;
  const el = node as Element;
  if ((el.namespaceURI !== null && el.namespaceURI !== SVG_NS) || !svgTags.has(el.localName)) return null;
  const root = depth === 0;
  const props: Record<string, unknown> = { key };
  const style: Record<string, string | number> = {};
  for (const attr of Array.from(el.attributes)) {
    const name = attr.localName;
    const value = attr.value.trim();
    if (name === "href" && (attr.namespaceURI === null || attr.namespaceURI === XLINK_NS)) {
      if (value.startsWith("#") && svgId.test(value.slice(1))) props.href = `#${prefix}${value.slice(1)}`;
    } else if (attr.namespaceURI === null) {
      if (name === "id" && svgId.test(value)) props.id = prefix + value;
      else if (name === "class") props.className = value.split(/\s+/).filter(token => svgClass.test(token)).map(token => prefix + token).join(" ");
      else if (name === "style") {
        for (const rule of value.split(";")) {
          const split = rule.indexOf(":");
          if (split < 0) continue;
          const property = rule.slice(0, split).trim();
          if (!svgStyles.has(property)) continue;
          const safe = safeSvgValue(property, rule.slice(split + 1).trim(), prefix);
          if (safe !== undefined) style[camelCase(property)] = safe;
        }
      } else if ((svgStyles.has(name) || svgAttributes.has(name)) && !(root && (name === "width" || name === "height"))) {
        const safe = safeSvgValue(name, value, prefix);
        if (safe !== undefined) props[camelCase(name)] = safe;
      }
    }
  }
  if (root) {
    props.fill ??= "var(--ink)";
    const viewBox = typeof props.viewBox === "string" ? props.viewBox.split(/[\s,]+/).map(Number) : [];
    if (viewBox.length === 4 && viewBox.every(Number.isFinite) && viewBox[2] > 0 && viewBox[3] > 0) style.maxWidth = viewBox[2];
    else {
      const width = /^\d+(?:\.\d+)?(?:px)?$/.test(el.getAttribute("width") ?? "") ? Number.parseFloat(el.getAttribute("width")!) : 0;
      const height = /^\d+(?:\.\d+)?(?:px)?$/.test(el.getAttribute("height") ?? "") ? Number.parseFloat(el.getAttribute("height")!) : 0;
      if (width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height)) {
        props.viewBox = `0 0 ${width} ${height}`;
        style.maxWidth = width;
      }
    }
    props["aria-hidden"] = true; // The figure and steps provide the text alternative.
  }
  if (page !== undefined) {
    const range = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(el.getAttribute("data-step") ?? "");
    const say = Number(el.getAttribute("data-say"));
    const outsideStepRange = range && (page < +range[1] || (range[2] !== undefined && page > +range[2]));
    // Narration replaces the previous step's text; drawing layers can accumulate.
    if (outsideStepRange || (say > 0 && page !== say)) style.display = "none";
  }
  if (Object.keys(style).length) props.style = style;
  return createElement(el.localName, props, Array.from(el.childNodes, (child, index) => renderSvg(child, prefix, page, depth + 1, index)));
}

function parseSvg(source: string): Element | undefined {
  // Parse detached XML, never HTML. DTDs are unnecessary and may define entities.
  if (!source || source.length > 128_000 || /<!DOCTYPE|<!ENTITY/i.test(source)) return;
  const root = new DOMParser().parseFromString(source, "image/svg+xml").documentElement;
  if (root.localName === "svg" && (root.namespaceURI === SVG_NS || root.namespaceURI === null)) return root;
}

function Drawing({ source, page, narration }: { source: string; page?: number; narration?: string }) {
  const prefix = `vl-svg-${useId().replace(/[^-\w]/g, "-")}-`;
  const root = useMemo(() => parseSvg(source), [source]);
  const css = useMemo(() => root ? scopedSvgStyles(root, prefix) : "", [root, prefix]);
  const hasDrawnNarration = page !== undefined && !!root?.querySelector(`[data-say="${page}"]`);
  return <div className="vl-block-drawing" data-vl-drawing={prefix}>
    {css && <style>{css}</style>}
    {root ? renderSvg(root, prefix, page) : <p className="vl-block-muted">图暂时无法显示。</p>}
    {narration && !hasDrawnNarration && <p className="vl-block-drawing-caption">{narration}</p>}
  </div>;
}

const mathNamespace = "http://www.w3.org/1998/Math/MathML";
const mathTags = new Set("math semantics annotation mi mn mo mtext mspace ms mrow mfrac msqrt mroot mstyle merror mpadded mphantom mfenced menclose msub msup msubsup munder mover munderover mmultiscripts mprescripts none mtable mtr mlabeledtr mtd".split(" "));
const mathAttrs = new Set(("accent accentunder bevelled close columnalign columnlines columnspacing columnspan depth display displaystyle encoding fence form frame " +
  "framespacing height largeop linethickness lspace mathbackground mathcolor mathsize mathvariant maxsize minsize movablelimits notation open rowalign rowlines " +
  "rowspacing rowspan rspace scriptlevel separator separators stretchy symmetric voffset width").split(" "));

function renderMath(node: Node, key = 0): ReactNode {
  if (node.nodeType === 3) return node.nodeValue;
  if (node.nodeType !== 1) return null;
  const el = node as Element;
  if (el.namespaceURI !== mathNamespace || !mathTags.has(el.localName)) return null;
  const props: Record<string, unknown> = { key };
  for (const attr of Array.from(el.attributes)) {
    if (attr.namespaceURI === null && mathAttrs.has(attr.localName)) props[attr.localName] = attr.value;
  }
  return createElement(el.localName, props, Array.from(el.childNodes, renderMath));
}

function Formula({ tex }: { tex: string }) {
  const math = useMemo(() => {
    try {
      const xml = renderToString(tex, { displayMode: true, output: "mathml", trust: false, maxSize: 20 });
      const tree = new DOMParser().parseFromString(xml, "application/xml").getElementsByTagNameNS(mathNamespace, "math")[0];
      return tree ? renderMath(tree) : null;
    } catch (error) {
      if (!(error instanceof ParseError)) throw error;
      return null;
    }
  }, [tex]);
  return <div className="vl-block-formula">{math ?? <code>{tex}</code>}</div>;
}

const text = (value: unknown): string => typeof value === "string" || typeof value === "number" ? String(value) : "";
const record = (value: unknown): Fields => value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
const items = (value: unknown, max: number): Fields[] => Array.isArray(value) ? value.slice(0, max).map(record) : [];
const note = (value: unknown) => text(value) ? <small>{text(value)}</small> : null;
const kinds = new Map(Object.entries({ draw: "图", steps: "一步步的图", tree: "组成", web: "关系", flow: "流程", compare: "对比", cause: "因果", analogy: "类比", layers: "分层", instance: "实物", timeline: "历史", scale: "尺度", formula: "公式" }));
const relations = new Map(Object.entries({ contains: "包含", partOf: "属于", isa: "是一种", kind: "它的一种", needs: "依赖", usedBy: "被依赖", causes: "导致", because: "起因", contrast: "对比", extends: "延伸", example: "例子" }));

function Steps({ block, onSource }: { block: Block; onSource: OpenSource }) {
  const [active, setActive] = useState(0);
  const candidates = items(block.steps, 16);
  const layered = !!block.svg || !candidates.some(step => text(step.svg));
  const steps = candidates.filter(step => layered ? text(step.md) || text(step.say) || text(step.svg) : text(step.svg));
  if (!steps.length) return <Drawing source={block.svg ?? ""} />;
  const index = Math.min(active, steps.length - 1);
  const step = steps[index];
  const svg = layered ? block.svg : text(step.svg);
  const narration = text(step.say);
  const caption = text(step.md) || (!svg ? narration : "");
  return <div className="vl-block-steps">
    {caption && <Markdown source={caption} onSource={onSource} />}
    <span className="vl-block-sr" role="status">第 {index + 1} 步，共 {steps.length} 步{narration && svg ? `：${narration}` : text(step.alt) ? `：${text(step.alt)}` : ""}</span>
    {svg && <Drawing source={svg} page={layered ? index + 1 : undefined} narration={caption ? undefined : narration} />}
    {steps.length > 1 && <div className="vl-block-step-bar" role="group" aria-label="图解步骤">
      <button className="vl-block-button" type="button" disabled={index === 0} onClick={() => setActive(index - 1)}>上一步</button>
      <div className="vl-block-step-pages">{steps.map((_, i) => <button className="vl-block-dot" type="button" key={i}
        aria-label={`第 ${i + 1} 步`} aria-current={index === i ? "step" : undefined} onClick={() => setActive(i)} />)}</div>
      <button className="vl-block-button" type="button" disabled={index === steps.length - 1} onClick={() => setActive(index + 1)}>下一步</button>
    </div>}
  </div>;
}

function TreeNode({ data, highlight, depth = 0 }: { data: Fields; highlight: string; depth?: number }) {
  const children = depth < 4 ? items(data.children, 10) : [];
  const name = text(data.name);
  return <li><span className="vl-block-node" data-marked={data.mark === true || (!!highlight && text(data.id) === highlight)}><b>{name}</b>{note(data.note)}</span>
    {children.length > 0 && <ul>{children.map((child, index) => <TreeNode key={index} data={child} highlight={highlight} depth={depth + 1} />)}</ul>}
  </li>;
}

function Web({ block }: { block: Block }) {
  const center = record(block.center);
  const links = items(block.links, 10).map((link, index, all) => {
    const angle = -Math.PI / 2 + 2 * Math.PI * index / all.length;
    const relation = text(link.rel);
    return { link, rel: relations.get(relation) ?? (relation || "相关"), x: 50 + 38 * Math.cos(angle), y: 50 + 38 * Math.sin(angle) };
  });
  return <>
    <div className="vl-block-web" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">{links.map(({ x, y }, index) => <line key={index} x1="50" y1="50" x2={x} y2={y} />)}</svg>
      <span className="vl-block-node" data-marked="true" style={{ left: "50%", top: "50%" }}><b>{text(center.name)}</b>{note(center.note)}</span>
      {links.map(({ link, rel, x, y }, index) => <span key={index} className="vl-block-node" style={{ left: `${x}%`, top: `${y}%` }}><b>{text(link.name)}</b><small>{rel}{text(link.note) ? ` · ${text(link.note)}` : ""}</small></span>)}
    </div>
    <div className="vl-block-web-list"><b>{text(center.name)}</b>{note(center.note)}<ul>{links.map(({ link, rel }, index) => <li key={index}>{rel}：<b>{text(link.name)}</b>{text(link.note) ? `（${text(link.note)}）` : ""}</li>)}</ul></div>
  </>;
}

function Flow({ block, onSource }: { block: Block; onSource: OpenSource }) {
  const actors = items(block.actors, 5).filter(actor => text(actor.id));
  const steps = items(block.steps, 10);
  const mid = (index: number) => `${100 * (index + 0.5) / actors.length}%`;
  const column = (id: unknown) => actors.findIndex(actor => text(actor.id) === text(id));
  const name = (index: number) => text(actors[index].name) || text(actors[index].id);
  return <div className={actors.length ? "vl-block-sequence" : undefined}>
    {actors.length > 0 && <div className="vl-block-lanes" aria-hidden="true">{actors.map((_, index) => <b key={index}>{name(index)}</b>)}</div>}
    <ol className="vl-block-flow">{steps.map((step, index) => {
      const from = column(step.from), to = column(step.to);
      const at = column(step.at ?? (from >= 0 && to < 0 ? step.from : step.to));
      const moving = from >= 0 && to >= 0 && from !== to;
      const point = at >= 0 ? at : from;
      return <li key={index}>
        {actors.length > 0 && <div className="vl-block-lane-row" aria-hidden="true">
          {actors.map((_, j) => <span className="vl-block-lifeline" style={{ left: mid(j) }} key={j} />)}
          {moving ? <span className="vl-block-flow-arrow" data-reversed={from > to} style={{ left: mid(Math.min(from, to)), width: `${100 * Math.abs(from - to) / actors.length}%` }} />
            : point >= 0 ? <span className="vl-block-flow-point" style={{ left: mid(point) }} /> : null}
        </div>}
        <div className="vl-block-flow-step"><span className="vl-block-flow-number" aria-hidden="true">{index + 1}</span><div><b>{text(step.title)}</b>
          {moving ? <small>{name(from)} → {name(to)}</small> : point >= 0 ? <small>{name(point)}</small> : null}
          {text(step.body) && <Markdown source={text(step.body)} onSource={onSource} />}
        </div></div>
      </li>;
    })}</ol>
  </div>;
}

function Compare({ block }: { block: Block }) {
  const columns = items(block.items, 4);
  const rows = items(block.rows, 8);
  return <>
    <div className="vl-block-table"><table><thead><tr><th scope="col">对比项</th>{columns.map((column, index) => <th scope="col" key={index}>{text(column.name)}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}><th scope="row">{text(row.aspect)}</th>{columns.map((_, j) => <td key={j}>{Array.isArray(row.values) ? text(row.values[j]) : ""}</td>)}</tr>)}</tbody>
    </table></div>
    {text(block.bottom) && <p className="vl-block-bottom">{text(block.bottom)}</p>}
  </>;
}

function Instance({ block }: { block: Block }) {
  const code = text(block.code);
  if (!code) return <dl className="vl-block-definitions">{items(block.rows, 12).map((row, index) => <div key={index}><dt>{text(row.label)}</dt><dd><code>{text(row.value)}</code></dd></div>)}</dl>;
  const marks = items(block.marks, 40).filter(mark => Number.isInteger(mark.line));
  const marked = new Set(marks.map(mark => mark.line));
  return <>
    <pre className="vl-block-instance"><code>{code.replace(/\n$/, "").split("\n").slice(0, 40).map((line, index) => <span data-marked={marked.has(index + 1)} key={index}><i aria-hidden="true">{index + 1}</i>{line}{"\n"}</span>)}</code></pre>
    {marks.length > 0 && <ul className="vl-block-instance-notes">{marks.map((mark, index) => <li key={index}>第 {text(mark.line)} 行：{text(mark.note)}</li>)}</ul>}
  </>;
}

function Scale({ block }: { block: Block }) {
  const bars = items(block.items, 10).map(item => {
    const value = Number(text(item.value));
    return { item, value: Number.isFinite(value) ? value : 0 };
  });
  const logarithmic = block.log === true;
  const transform = (value: number) => logarithmic ? Math.log10(Math.max(value, 1e-12)) : value;
  const max = Math.max(0, ...bars.map(bar => transform(bar.value)));
  const min = Math.min(0, ...bars.map(bar => transform(bar.value)));
  return <>
    <ul className="vl-block-scale">{bars.map(({ item, value }, index) => {
      const width = max === min ? 100 : 6 + 94 * ((transform(value) - min) / (max - min));
      const label = Math.abs(value) >= 1e5 || (value !== 0 && Math.abs(value) < 1e-3) ? value.toExponential(1) : String(Math.round(value * 1000) / 1000);
      return <li key={index}><span>{text(item.name)}</span><span className="vl-block-scale-bar" aria-hidden="true"><i style={{ width: `${width}%` }} /></span><span>{text(item.label) || `${label} ${text(block.unit)}`.trim()}</span></li>;
    })}</ul>
    {logarithmic && <p className="vl-block-muted">对数刻度：等长的一段表示相同的倍数变化。</p>}
  </>;
}

function Diagram({ block, onSource }: { block: Block; onSource: OpenSource }): ReactNode {
  switch (block.kind) {
    case "draw": return <Drawing source={block.svg ?? ""} />;
    case "steps": return <Steps block={block} onSource={onSource} />;
    case "tree": return <div className="vl-block-tree"><ul><TreeNode data={record(block.root)} highlight={text(block.mark)} /></ul></div>;
    case "web": return <Web block={block} />;
    case "flow": return <Flow block={block} onSource={onSource} />;
    case "compare": return <Compare block={block} />;
    case "cause": return <>
      <ol className="vl-block-cause">{items(block.chain, 8).map((cause, index) => <li key={index}>{index > 0 && <span>↓ 所以</span>}<div className="vl-block-node">{text(cause.text)}</div></li>)}</ol>
      {text(block.flip) && <p className="vl-block-bottom"><b>反过来想：</b>{text(block.flip).replace(/^反过来想[：:，,]?\s*/, "")}</p>}
    </>;
    case "analogy": return <>
      <div className="vl-block-table"><table><thead><tr><th scope="col">这里</th><th scope="col">{text(block.source) ? `像${text(block.source)}里的` : "像"}</th></tr></thead>
        <tbody>{items(block.pairs, 8).map((pair, index) => <tr key={index}><td>{text(pair.real)}</td><td>{text(pair.like)}</td></tr>)}</tbody>
      </table></div>
      {text(block.breaks) && <p className="vl-block-bottom"><b>哪里不像：</b>{text(block.breaks)}</p>}
    </>;
    case "layers": return <>
      {text(block.label) && <p className="vl-block-muted">{text(block.label)}</p>}
      {items(block.layers, 6).reduceRight<ReactNode>((inside, layer, index) => <div className="vl-block-layer" key={index}><b>{text(layer.name)}</b>{note(layer.note)}{inside}</div>, null)}
    </>;
    case "instance": return <Instance block={block} />;
    case "timeline": return <ol className="vl-block-timeline">{items(block.events, 12).map((event, index) => <li key={index}><span>{text(event.when)}</span><div><b>{text(event.what)}</b>{note(event.note)}</div></li>)}</ol>;
    case "scale": return <Scale block={block} />;
    case "formula": return <>
      <Formula tex={text(block.tex)} />
      <dl className="vl-block-definitions">{items(block.parts, 24).map((part, index) => <div key={index}><dt><code>{text(part.sym)}</code></dt><dd>{text(part.means)}</dd></div>)}</dl>
      {text(block.read) && <p className="vl-block-bottom">{text(block.read)}</p>}
    </>;
    default: return <p className="vl-block-muted">无法显示这类图解。</p>;
  }
}

function AssetDialog({ title, children, dialogRef }: { title: string; children: ReactNode; dialogRef: React.RefObject<HTMLDialogElement | null> }) {
  const heading = useId();
  return <dialog className="vl-block-dialog" ref={dialogRef} aria-labelledby={heading}>
    <header><h3 id={heading}>{title}</h3><form method="dialog"><button className="vl-block-button" type="submit">关闭</button></form></header>
    <div className="vl-block-dialog-body">{children}</div>
  </dialog>;
}

type Asset = { status: "loading" } | { status: "error" } | { status: "ready"; value: string };
const rasterDataUrl = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const mediaName = /^(?!\.)[^/\\\u0000-\u001f]+\.(?:png|jpe?g|gif|webp)$/i;
const assetName = (name: string) => name.length <= 1024 && !/[\\\u0000-\u001f]/.test(name) && name.split("/").every(part => part && part !== "." && part !== "..");

function Screenshot({ name, caption, alt, onAsset }: { name: string; caption: string; alt: string; onAsset: ReadAsset }) {
  const [asset, setAsset] = useState<Asset>({ status: "loading" });
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let current = true;
    setAsset({ status: "loading" });
    onAsset("image", name).then(value => {
      if (current) setAsset(rasterDataUrl.test(value) ? { status: "ready", value } : { status: "error" });
    }, () => { if (current) setAsset({ status: "error" }); });
    return () => { current = false; };
  }, [name, onAsset]);
  const description = alt || caption || "截图";
  return <figure className="vl-block-shot">
    {asset.status === "ready" ? <>
      <button className="vl-block-zoom" type="button" aria-label={`放大${description}`} onClick={() => dialogRef.current?.showModal()}>
        <img src={asset.value} alt={description} loading="lazy" decoding="async" onError={() => setAsset({ status: "error" })} />
      </button>
      <AssetDialog title={description} dialogRef={dialogRef}><img src={asset.value} alt={description} /></AssetDialog>
    </> : <p className={asset.status === "error" ? "vl-block-error" : "vl-block-muted"} role={asset.status === "error" ? "alert" : "status"}>
      {asset.status === "error" ? "打不开这张截图。" : "正在加载截图…"}
    </p>}
    {caption && <figcaption>{caption}</figcaption>}
  </figure>;
}

function Screenshots({ block, onAsset }: { block: Block; onAsset: ReadAsset }) {
  const candidates = Array.isArray(block.items) ? items(block.items, 32) : [block];
  const shots = candidates.map(entry => ({
    name: text(entry.src ?? entry.path ?? entry.name).replace(/^\.?\/?media\//, ""), caption: text(entry.caption ?? entry.title), alt: text(entry.alt),
  })).filter(shot => mediaName.test(shot.name) && shot.name.length <= 1024);
  return shots.length ? <div className="vl-block-shots">{shots.map((shot, index) => <Screenshot key={`${shot.name}:${index}`} {...shot} onAsset={onAsset} />)}</div>
    : <p className="vl-block-muted">没有可显示的本地截图。</p>;
}

function FileBlock({ block, onAsset, onSource }: { block: Block; onAsset: ReadAsset; onSource: OpenSource }) {
  const name = (block.path ?? block.name ?? "").replace(/^\.?\/?files\//, "");
  const [asset, setAsset] = useState<Asset>();
  const dialogRef = useRef<HTMLDialogElement>(null);
  if (!assetName(name)) return <p className="vl-block-error">资料路径无效。</p>;
  const open = () => {
    dialogRef.current?.showModal();
    if (block.md !== undefined || asset?.status === "ready" || asset?.status === "loading") return;
    setAsset({ status: "loading" });
    onAsset("notes", name).then(value => setAsset({ status: "ready", value }), () => setAsset({ status: "error" }));
  };
  const content = block.md ?? (asset?.status === "ready" ? asset.value : undefined);
  return <>
    <button className="vl-block-button vl-block-file" type="button" onClick={open}>已存到资料：{name}{note(block.note)}</button>
    <AssetDialog title={block.title || name} dialogRef={dialogRef}>
      {content !== undefined ? /\.(?:md|markdown)$/i.test(name) || block.md !== undefined ? <Markdown source={content} onSource={onSource} /> : <pre>{content}</pre>
        : asset?.status === "error" ? <p className="vl-block-error" role="alert">打不开这份资料。</p>
        : <p className="vl-block-muted" role="status">正在打开资料…</p>}
    </AssetDialog>
  </>;
}

export function LearningBlocks({ blocks, onAsset, onSource, onKeep }: { blocks: Block[]; onAsset: ReadAsset; onSource: OpenSource; onKeep?: (index: number) => void }) {
  return <div className="vl-blocks">{blocks.map((block, index) => {
    switch (block.t) {
      case "text": return <Markdown source={block.md ?? ""} onSource={onSource} key={index} />;
      case "fold": return <details className="vl-block-fold" key={index}><summary>{block.title || (block.kind === "quiz" ? "自测题" : "展开笔记")}</summary><Markdown source={block.md ?? ""} onSource={onSource} /></details>;
      case "img": return <Screenshots block={block} onAsset={onAsset} key={index} />;
      case "saved":
      case "file": return <FileBlock block={block} onAsset={onAsset} onSource={onSource} key={`${index}:${block.path ?? block.name}`} />;
      case "view": {
        const label = kinds.get(block.kind ?? "") ?? "图";
        return <figure className="vl-block-figure" aria-label={block.alt || block.title || label} key={index}>
          <figcaption className="vl-block-figure-head"><span>{block.title || label}</span>
            {onKeep && <button type="button" className="vl-block-button vl-block-keep" aria-pressed={!!block.kept} onClick={() => onKeep(index)}>收进思维模型</button>}
          </figcaption>
          <Diagram block={block} onSource={onSource} />
        </figure>;
      }
    }
  })}</div>;
}

export const learningBlockStyles = `
.vl-blocks { display: grid; gap: 12px; min-width: 0; overflow-wrap: anywhere; container-type: inline-size; }
.vl-blocks :is(button, summary, a):focus-visible { outline: 2px solid var(--vl-accent); outline-offset: 3px; }
.vl-blocks small { display: block; color: var(--vl-muted); line-height: 1.4; }
.vl-block-md { min-width: 0; line-height: 1.65; }
.vl-block-md > :first-child { margin-top: 0; }
.vl-block-md > :last-child { margin-bottom: 0; }
.vl-block-md p, .vl-block-md :is(ul, ol) { margin: 0 0 .7em; }
.vl-block-md :is(ul, ol) { padding-inline-start: 1.35em; }
.vl-block-md li > :is(ul, ol) { margin-bottom: 0; }
.vl-block-md :is(h1,h2,h3,h4,h5,h6) { line-height: 1.35; margin: .9em 0 .35em; }
.vl-block-md h1 { font-size: 1.25em; }
.vl-block-md h2 { font-size: 1.15em; }
.vl-block-md :is(h3,h4,h5,h6) { font-size: 1.05em; }
.vl-block-md a { color: var(--vl-accent); text-underline-offset: .18em; }
.vl-block-md blockquote { margin: .65em 0; border-inline-start: 3px solid var(--vl-rule); padding-inline-start: 12px; color: var(--vl-muted); }
.vl-block-md blockquote > :last-child { margin-bottom: 0; }
.vl-block-md hr { border: 0; border-top: 1px solid var(--vl-rule); }
.vl-blocks code, .vl-blocks pre { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.vl-blocks :not(pre) > code { padding: .1em .3em; border-radius: 4px; background: var(--vl-bg); }
.vl-blocks pre { overflow: auto; background: var(--vl-bg); border: 1px solid var(--vl-rule); border-radius: 8px; padding: 10px 12px; tab-size: 4; }
.vl-block-md table { display: block; overflow: auto; }
.vl-blocks table { border-collapse: collapse; width: 100%; text-align: start; }
.vl-blocks th, .vl-blocks td { border: 1px solid var(--vl-rule); padding: 7px 9px; text-align: start; vertical-align: top; }
.vl-blocks th { background: var(--vl-bg); font-weight: 650; }
.vl-block-muted, .vl-block-error { font-size: .88em; margin: 0; color: var(--vl-muted); }
.vl-block-error { color: var(--vl-danger); }
.vl-block-button { border: 1px solid var(--vl-rule); border-radius: 7px; background: var(--vl-panel); color: var(--vl-text); padding: 5px 9px; cursor: pointer; font: inherit; line-height: 1.35; }
.vl-block-button:hover:not(:disabled) { border-color: var(--vl-accent); }
.vl-block-button:disabled { opacity: .45; cursor: default; }
.vl-block-figure { min-width: 0; margin: 0; padding: 12px; border: 1px solid var(--vl-rule); border-radius: 10px; background: var(--vl-panel); }
.vl-block-figure-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 6px 10px; margin-bottom: 10px; font-weight: 650; }
.vl-block-keep { font-size: .8em; font-weight: 500; }
.vl-block-keep[aria-pressed="true"] { background: var(--vl-accent); color: var(--vl-accent-text); border-color: var(--vl-accent); }
.vl-block-drawing {
  --ink: var(--vl-text); --ink-2: var(--vl-muted); --ink-3: var(--vl-muted); --rule: var(--vl-rule);
  --sheet: var(--vl-panel); --paper: var(--vl-bg); --code-bg: color-mix(in srgb, var(--vl-text) 7%, var(--vl-bg));
  --accent: var(--vl-accent); --accent-ink: var(--vl-accent-text); --accent-soft: color-mix(in srgb, var(--vl-accent) 16%, var(--vl-panel));
  --marker: #e2bc5e; --marker-ink: #261b00; --ok: color-mix(in srgb, #36a16e 72%, var(--vl-text));
  --ok-soft: color-mix(in srgb, var(--ok) 13%, var(--vl-panel)); --r-contains: var(--vl-accent);
  --r-isa: color-mix(in srgb, #9274d6 68%, var(--vl-text)); --r-needs: color-mix(in srgb, #2d9caf 68%, var(--vl-text));
  --r-causes: color-mix(in srgb, #d6863f 68%, var(--vl-text)); --r-contrast: var(--vl-danger); --r-extends: var(--ok); --r-example: var(--vl-muted);
}
.vl-block-drawing > svg { display: block; width: 100%; height: auto; margin: auto; font: 14px system-ui, sans-serif; }
.vl-blocks .vl-block-drawing-caption { margin: 8px 0 0; color: var(--vl-muted); }
.vl-block-steps { display: grid; gap: 9px; }
.vl-block-step-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 6px 10px; font-size: .88em; }
.vl-block-step-pages { display: flex; justify-content: center; flex-wrap: wrap; }
.vl-block-dot { width: 24px; height: 27px; display: grid; place-items: center; border: 0; padding: 0; background: none; cursor: pointer; }
.vl-block-dot::before { content: ""; width: 7px; height: 7px; border: 1px solid var(--vl-muted); border-radius: 50%; }
.vl-block-dot[aria-current="step"]::before { width: 9px; height: 9px; border-color: var(--vl-accent); background: var(--vl-accent); }
.vl-block-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.vl-block-node { display: inline-block; padding: 6px 8px; border: 1px solid var(--vl-rule); border-radius: 7px; background: var(--vl-bg); }
.vl-block-node[data-marked="true"] { border-color: var(--vl-accent); background: color-mix(in srgb, var(--vl-accent) 13%, var(--vl-panel)); }
.vl-block-tree ul { list-style: none; margin: 0; padding: 0; }
.vl-block-tree ul ul { margin-inline-start: 12px; border-inline-start: 1px solid var(--vl-rule); padding-inline-start: 12px; }
.vl-block-tree ul ul li { position: relative; padding-top: 7px; }
.vl-block-tree ul ul li::before { content: ""; position: absolute; top: 22px; left: -12px; width: 11px; border-top: 1px solid var(--vl-rule); }
.vl-block-web { display: none; position: relative; min-height: 380px; }
.vl-block-web > svg { position: absolute; inset: 0; width: 100%; height: 100%; stroke: var(--vl-muted); stroke-width: .3; }
.vl-block-web > .vl-block-node { position: absolute; transform: translate(-50%, -50%); max-width: 125px; text-align: center; }
.vl-block-web-list ul { margin-block: 6px 0; padding-inline-start: 22px; }
@container (min-width: 650px) {
  .vl-block-web { display: block; }
  .vl-block-web-list { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
}
.vl-block-flow, .vl-block-timeline, .vl-block-scale, .vl-block-cause { list-style: none; padding: 0; margin: 0; }
.vl-block-flow > li { display: grid; margin: 0; }
.vl-block-flow-step { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: start; gap: 8px; padding: 8px 0; }
.vl-block-flow-number { display: grid; place-items: center; min-width: 22px; height: 22px; border: 1px solid var(--vl-rule); border-radius: 50%; background: var(--vl-bg); color: var(--vl-muted); font-size: 11px; }
.vl-block-flow-step .vl-block-md { margin-top: 3px; }
.vl-block-lanes { display: flex; gap: 0; }
.vl-block-lanes b { flex: 1 1 0; min-width: 0; text-align: center; padding: 4px; border-bottom: 1px solid var(--vl-rule); color: var(--vl-muted); }
.vl-block-lane-row { position: relative; min-height: 24px; }
.vl-block-lifeline { position: absolute; top: 0; bottom: 0; border-inline-start: 1px dashed var(--vl-rule); }
.vl-block-flow-arrow, .vl-block-flow-point { position: absolute; z-index: 1; top: 50%; border-top: 2px solid var(--vl-accent); }
.vl-block-flow-arrow::after { position: absolute; content: ""; right: 0; top: -4px; width: 6px; height: 6px; border-top: 2px solid var(--vl-accent); border-right: 2px solid var(--vl-accent); transform: rotate(45deg); }
.vl-block-flow-arrow[data-reversed="true"]::after { right: auto; left: 0; transform: rotate(-135deg); }
.vl-block-flow-point { width: 8px; height: 8px; border: 0; border-radius: 50%; transform: translate(-50%, -50%); background: var(--vl-accent); }
@container (min-width: 460px) {
  .vl-block-sequence .vl-block-lanes { width: 46%; }
  .vl-block-sequence .vl-block-flow > li { grid-template-columns: 46% minmax(0, 1fr); }
  .vl-block-sequence .vl-block-flow-step { padding-inline-start: 12px; }
}
.vl-block-table { overflow: auto; }
.vl-block-table table { min-width: 235px; }
.vl-block-bottom { margin: 9px 0 0; padding: 7px 9px; border-inline-start: 2px solid var(--vl-accent); background: var(--vl-bg); }
.vl-block-cause > li { display: grid; gap: 2px; }
.vl-block-cause > li > span { display: block; padding: 3px; text-align: center; color: var(--vl-muted); font-size: .85em; }
.vl-block-layer { margin-top: 6px; padding: 6px 8px; border: 1px solid var(--vl-rule); border-radius: 7px; }
.vl-block-layer:nth-child(odd) { background: color-mix(in srgb, var(--vl-bg) 55%, transparent); }
.vl-block-instance { margin: 0; }
.vl-block-instance span { display: block; }
.vl-block-instance i { display: inline-block; min-width: 3ch; color: var(--vl-muted); font-style: normal; user-select: none; }
.vl-block-instance [data-marked="true"] { background: color-mix(in srgb, var(--vl-accent) 16%, var(--vl-bg)); }
.vl-block-instance-notes { padding-inline-start: 22px; color: var(--vl-muted); margin-bottom: 0; }
.vl-block-definitions { margin: 6px 0 0; }
.vl-block-definitions:empty { display: none; }
.vl-block-definitions > div { display: grid; grid-template-columns: minmax(55px, 28%) minmax(0, 1fr); gap: 8px; border-top: 1px solid var(--vl-rule); padding: 5px 0; }
.vl-block-definitions dt { color: var(--vl-muted); }
.vl-block-definitions dd { margin: 0; }
.vl-block-timeline > li { display: grid; grid-template-columns: minmax(65px, 24%) minmax(0, 1fr); gap: 10px; padding: 6px 0; border-top: 1px solid var(--vl-rule); }
.vl-block-timeline > li > span { color: var(--vl-muted); }
.vl-block-scale > li { display: grid; grid-template-columns: minmax(44px, 25%) minmax(0, 1fr) minmax(42px, auto); align-items: center; gap: 7px; margin: 5px 0; }
.vl-block-scale-bar { height: 9px; border-radius: 9px; background: var(--vl-bg); }
.vl-block-scale-bar > i { display: block; height: 100%; border-radius: inherit; background: var(--vl-accent); }
.vl-block-formula { overflow: auto; text-align: center; padding: 4px 0; font-size: 1.15em; }
.vl-block-fold { border: 1px solid var(--vl-rule); border-radius: 8px; background: var(--vl-panel); padding: 7px 10px; }
.vl-block-fold > summary { cursor: pointer; font-weight: 600; }
.vl-block-fold[open] > .vl-block-md { margin-top: 7px; }
.vl-block-file { justify-self: start; max-width: 100%; text-align: start; }
.vl-block-shots { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr)); gap: 8px; }
.vl-block-shot { margin: 0; min-width: 0; }
.vl-block-shot figcaption { margin-top: 4px; color: var(--vl-muted); font-size: .85em; }
.vl-block-zoom { display: block; width: 100%; border: 1px solid var(--vl-rule); border-radius: 8px; overflow: hidden; padding: 0; background: var(--vl-bg); cursor: zoom-in; }
.vl-block-zoom img { display: block; width: 100%; height: auto; }
.vl-block-dialog { width: min(720px, calc(100% - 32px)); max-height: 85vh; color: var(--vl-text); background: var(--vl-panel); border: 1px solid var(--vl-rule); border-radius: 10px; padding: 0; }
.vl-block-dialog::backdrop { background: rgb(0 0 0 / .48); }
.vl-block-dialog > header { position: sticky; top: 0; display: flex; align-items: center; justify-content: space-between; gap: 10px; background: var(--vl-panel); border-bottom: 1px solid var(--vl-rule); padding: 10px 14px; }
.vl-block-dialog h3 { font-size: 1em; margin: 0; }
.vl-block-dialog-body { padding: 14px; }
.vl-block-dialog-body img { display: block; max-width: 100%; height: auto; margin: auto; }
`;
