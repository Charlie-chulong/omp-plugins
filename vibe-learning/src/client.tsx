import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { PluginClientContext, PluginSurfaceProps } from "@omp-desktop/plugin";
import { buildPrompt, listProjects, parseBlocks, runLearningTurn, type Project } from "./agent.js";
import { LearningBlocks, learningBlockStyles } from "./blocks.js";
import { archiveTopic, listHistory, openSource, openTopic, readAsset, saveAnswer, showVideo, type Answer, type Topic, type TopicSummary } from "./contracts.js";
import { ModelPicker, type ModelChoice } from "./model-picker.js";
import { panelStyles } from "./styles.js";

type LearningTopic = { topic: Topic; answers: Answer[]; directory: string; projectDirectory: string | null };
type Thread = { id: string; mode: "note" | "retell"; answer: Answer; quote?: string };
const errorText = (reason: unknown) => reason instanceof Error ? reason.message : String(reason);
const abortError = (reason: unknown) => reason instanceof Error && reason.name === "AbortError";
const stopReason = () => new DOMException("已停止回答", "AbortError");
const surface = "vibe-learning";
const title = "Vibe Learning";
const icon = "book-open";

export default function setup(ctx: PluginClientContext) {
  if (ctx.mode !== "active") return;
  ctx.addSurface(surface, (props) => <LearningPanel ctx={ctx} {...props} />);
  ctx.addSidebarItem({ id: surface, title, icon, surface });
  ctx.addCommandCenterItem({ id: `${surface}.open`, title: `打开 ${title}`, icon, context: "global", keywords: ["学习", "复述"], onSelect: ({ openSurface }) => openSurface(surface) });
}

function LearningPanel({ ctx, theme }: PluginSurfaceProps & { ctx: PluginClientContext }) {
  const [opened, setOpened] = useState<LearningTopic | null>(null);
  const [models, setModels] = useState<Record<string, ModelChoice | null>>({});
  const { surface0, foreground, foregroundMuted, accent, accentForeground, statusDanger } = theme.colors;
  const colors = { "--vl-bg": surface0, "--vl-text": foreground, "--vl-muted": foregroundMuted, "--vl-accent": accent, "--vl-accent-text": accentForeground, "--vl-danger": statusDanger } as CSSProperties;
  return <section className="vl-panel" aria-label="Vibe Learning" style={colors}>
    <style>{panelStyles + learningBlockStyles}</style>
    {opened
      ? <LearningProject key={opened.topic.slug} ctx={ctx} initial={opened} onHome={() => setOpened(null)}
          model={models[opened.topic.slug] ?? null} onModelChange={(model) => setModels((values) => ({ ...values, [opened.topic.slug]: model }))} />
      : <ProjectPicker ctx={ctx} onOpen={setOpened} />}
  </section>;
}

function ProjectPicker({ ctx, onOpen }: { ctx: PluginClientContext; onOpen: (project: LearningTopic) => void }) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [history, setHistory] = useState<TopicSummary[] | null>(null);
  const [projectError, setProjectError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [actionError, setActionError] = useState("");
  const [reload, setReload] = useState(0);
  const [opening, setOpening] = useState<string | null>(null);
  const operation = useRef<AbortController | null>(null);
  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, ctx.signal]);
    setProjectError("");
    setHistoryError("");
    void ctx.rpc(listHistory, {}).then((result) => { if (!signal.aborted) setHistory(result); }, (reason) => {
      if (!signal.aborted) setHistoryError(`读不到学习项目：${errorText(reason)}`);
    });
    void Promise.resolve().then(() => listProjects(ctx.omp, signal)).then((result) => {
      if (!signal.aborted) setProjects(result);
    }, (reason) => {
      if (!signal.aborted) setProjectError(`读不到本机 Desktop 项目。确认本机连接在线后重试。${errorText(reason) ? `（${errorText(reason)}）` : ""}`);
    });
    return () => controller.abort();
  }, [ctx, reload]);

  async function choose(key: string, input: { slug: string } | { projectId: string; title: string }, selected?: Project) {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setOpening(key);
    setActionError("");
    try {
      const project = await ctx.rpc(openTopic, input);
      if (!controller.signal.aborted) onOpen({ ...project, projectDirectory: selected?.directory ?? (project.topic.projectId ? null : project.directory) });
    } catch (reason) {
      if (!controller.signal.aborted) setActionError(`无法打开项目：${errorText(reason)}`);
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setOpening(null);
    }
  }

  const storageDirectories = new Set(history?.map(({ directory }) => directory));
  const localProjects = projects?.filter(({ directory }) => !storageDirectories.has(directory));
  const currentIds = new Set(localProjects?.map((project) => project.id));
  const knownHistory = new Map(history?.filter((topic) => topic.projectId).map((topic) => [topic.projectId, topic]));
  const legacy = history?.filter((topic) => !topic.projectId || !currentIds.has(topic.projectId)) ?? [];
  const courses = new Map<string, TopicSummary[]>();
  for (const topic of legacy) {
    if (!topic.course) continue;
    const key = topic.course.id || topic.course.name;
    const episodes = courses.get(key);
    if (episodes) episodes.push(topic); else courses.set(key, [topic]);
  }
  const row = (key: string, label: string, detail: string, input: { slug: string } | { projectId: string; title: string }, selected?: Project) =>
    <li key={key}><button type="button" className="vl-project-row" onClick={() => void choose(key, input, selected)} disabled={opening !== null}>
      <span><strong>{label}</strong>{detail && <small>{detail}</small>}</span><span aria-hidden="true">{opening === key ? "…" : "›"}</span>
    </button></li>;
  const legacyRow = (topic: TopicSummary) => row(topic.slug, topic.title, topic.count ? `${topic.count} 条问答` : topic.scope || "", { slug: topic.slug });

  return <div className="vl-scroll"><div className="vl-content vl-picker">
    <h1>选择项目</h1>
    {(projectError || historyError || actionError) && <div className="vl-alert" role="alert">
      {projectError && <div>{projectError}</div>}{historyError && <div>{historyError}</div>}{actionError && <div>{actionError}</div>}
      {(projectError || historyError) && <button type="button" className="vl-button" onClick={() => setReload((n) => n + 1)}>重新加载</button>}
    </div>}
    {((projects === null && !projectError) || (history === null && !historyError)) && <p className="vl-muted" role="status">正在加载项目…</p>}
    {localProjects && localProjects.length > 0 && <ul className="vl-project-list" aria-label="本机 Desktop 项目">
      {localProjects.map((project) => {
        const count = knownHistory.get(project.id)?.count;
        return row(project.id, project.title, [project.directory, count ? `${count} 条问答` : ""].filter(Boolean).join(" · "), { projectId: project.id, title: project.title }, project);
      })}
    </ul>}
    {legacy.length > 0 && <section className="vl-saved-projects" aria-label="已有学习项目">
      <h2>已有学习项目</h2>
      <ul className="vl-project-list">{legacy.filter((topic) => !topic.course).map(legacyRow)}</ul>
      {[...courses].map(([key, group]) => <details className="vl-course" key={key}>
        <summary>{group[0]?.course?.name} <small>· {group.length} 集</small></summary>
        <ul className="vl-project-list">{group.sort((a, b) => (a.course?.no ?? 0) - (b.course?.no ?? 0)).map(legacyRow)}</ul>
      </details>)}
    </section>}
    {projects?.length === 0 && history?.length === 0 && <p className="vl-muted">还没有可选项目。先在 Desktop 侧栏打开一个本机项目，再回到这里。 <button type="button" className="vl-button" onClick={() => setReload((n) => n + 1)}>刷新项目</button></p>}
  </div></div>;
}

function LearningProject({ ctx, initial, onHome, model, onModelChange }: {
  ctx: PluginClientContext;
  initial: LearningTopic;
  onHome: () => void;
  model: ModelChoice | null;
  onModelChange: (model: ModelChoice | null) => void;
}) {
  const { topic } = initial;
  const [answers, setAnswers] = useState(initial.answers);
  const [thread, setThread] = useState<Thread | null>(null);
  const [draft, setDraft] = useState("");
  const [preview, setPreview] = useState<{ question: string; text: string; saving?: boolean } | null>(null);
  const [error, setError] = useState("");
  const [collection, setCollection] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archiveArmed, setArchiveArmed] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const currentRun = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => () => currentRun.current?.abort(stopReason()), []);
  const onAsset = useCallback((kind: "notes" | "image", name: string) => ctx.rpc(readAsset, { slug: topic.slug, kind, name }), [ctx, topic.slug]);
  const onSource = useCallback((url: string) => { void ctx.rpc(openSource, url).catch((reason) => setError(errorText(reason))); }, [ctx]);

  function chooseThread(answer: Answer, mode: Thread["mode"], node?: HTMLElement) {
    const selection = node?.ownerDocument.getSelection();
    const article = node?.closest("article");
    const quote = mode === "note" && article && selection?.anchorNode && article.contains(selection.anchorNode) && selection.focusNode && article.contains(selection.focusNode)
      ? selection.toString().trim().slice(0, 2000) : "";
    const prior = answers.find((item) => item.thread && (mode === "retell" ? item.retell?.qa === answer.id : item.anchor?.qa === answer.id && item.anchor?.text === (quote || answer.q)));
    setThread({ id: prior?.thread || crypto.randomUUID(), mode, answer, quote: mode === "note" ? quote || answer.q : undefined });
    setCollection(false);
    setError("");
    composer.current?.focus();
  }

  async function ask(text: string) {
    const question = text.trim();
    if (!question || currentRun.current || archiving || ctx.signal.aborted) return;
    const controller = new AbortController();
    currentRun.current = controller;
    setDraft("");
    setError("");
    setPreview({ question, text: "" });
    requestAnimationFrame(() => end.current?.scrollIntoView({ block: "nearest" }));
    const signal = AbortSignal.any([controller.signal, ctx.signal]);
    try {
      const omp = ctx.omp;
      const project = topic.projectId ? (await listProjects(omp, signal)).find((item) => item.id === topic.projectId) : undefined;
      if (topic.projectId && !project) throw new Error("这个项目已不在本机 Desktop 列表中。学习记录仍可查看；重新添加项目后再提问。");
      const text = await runLearningTurn(omp, {
        directory: project?.directory ?? initial.directory, title: topic.title, modelId: model?.id ?? null,
        prompt: buildPrompt(topic, answers, question, thread?.id ?? "", thread ? { mode: thread.mode, answer: thread.answer, quote: thread.quote } : undefined),
        signal, onPreview: (reply) => setPreview({ question, text: reply }),
      });
      signal.throwIfAborted();
      const answer: Answer = {
        id: crypto.randomUUID(), q: question, at: new Date().toISOString(), blocks: parseBlocks(text),
        ...(thread ? { thread: thread.id, ...(thread.mode === "retell" ? { retell: { qa: thread.answer.id } } : { anchor: { qa: thread.answer.id, text: thread.quote || thread.answer.q } }) } : {}),
      };
      setPreview({ question, text, saving: true });
      await ctx.rpc(saveAnswer, { slug: topic.slug, answer });
      if (!ctx.signal.aborted) setAnswers((previous) => [...previous, answer]);
    } catch (reason) {
      if (!ctx.signal.aborted) {
        setDraft((previous) => previous || question);
        if (!abortError(reason)) setError(/no connected local daemon/i.test(errorText(reason)) ? "本机 Desktop 连接尚未就绪。连接后重试。" : errorText(reason));
      }
    } finally {
      currentRun.current = null;
      if (!ctx.signal.aborted) setPreview(null);
    }
  }

  async function toggleKeep(answer: Answer, index: number) {
    const updated = { ...answer, blocks: answer.blocks.map((block, at) => {
      if (at !== index) return block;
      const next = { ...block };
      if (next.kept) delete next.kept;
      else next.kept = new Date().toISOString();
      return next;
    }) };
    try {
      await ctx.rpc(saveAnswer, { slug: topic.slug, answer: updated });
      setAnswers((previous) => previous.map((saved) => saved.id === updated.id ? updated : saved));
    } catch (reason) { setError(errorText(reason)); }
  }

  async function archive() {
    setArchiving(true);
    try { await ctx.rpc(archiveTopic, { slug: topic.slug }); onHome(); }
    catch (reason) { setError(errorText(reason)); setArchiving(false); setArchiveArmed(false); }
  }

  const visible = answers.filter((answer) => (answer.thread || "") === (thread?.id || ""));
  const kept = answers.flatMap((answer) => answer.blocks.flatMap((block, index) => block.kept ? [{ answer, block, index }] : [])).sort((a, b) => String(b.block.kept).localeCompare(String(a.block.kept)));
  const pendingBlocks = preview ? parseBlocks(preview.text, true) : [];
  const submit = (event: FormEvent) => { event.preventDefault(); void ask(draft); };
  return <>
    <header className="vl-toolbar">
      <button type="button" className="vl-button" onClick={onHome} disabled={archiving}>← 项目</button>
      <strong className="vl-toolbar-title">{topic.title}</strong>
      <button type="button" className="vl-button" onClick={() => setCollection((previous) => !previous)} aria-pressed={collection} disabled={!!preview}>思维模型{kept.length ? ` · ${kept.length}` : ""}</button>
    </header>
    <div className="vl-scroll"><div className="vl-content">
      {error && <div role="alert" className="vl-alert">{error}</div>}
      {collection ? <section aria-label="思维模型"><h1>思维模型</h1>{kept.length === 0 && <p className="vl-muted">在复述的图上点收藏，就能在这里回看。</p>}
        {kept.map(({ answer, block, index }) => <article className="vl-answer" key={`${answer.id}:${index}`}>
          <h2>{answer.q}</h2><LearningBlocks blocks={[block]} onAsset={onAsset} onSource={onSource} onKeep={() => void toggleKeep(answer, index)} />
        </article>)}
      </section> : <>
        {thread ? <div className="vl-thread">
          <button type="button" className="vl-button" disabled={!!preview} onClick={() => setThread(null)}>← 项目问答</button>
          <h1>{thread.mode === "retell" ? "复述" : "追问"}</h1>
          <p className="vl-muted">{thread.quote || thread.answer.q}</p>
        </div> : <div className="vl-intro">
          <h1>{topic.title}</h1>
          {topic.scope && <p className="vl-muted">{topic.scope}</p>}
          {topic.course?.video && <button type="button" className="vl-button" onClick={() => { void ctx.rpc(showVideo, { slug: topic.slug }).catch((reason) => setError(errorText(reason))); }}>播放课程视频</button>}
          {!visible.length && <><p className="vl-muted">问一个具体问题。回答里的文字可以选中追问，也可以用自己的话复述。</p>
            {topic.starters?.length ? <div className="vl-actions">{topic.starters.map((q) => <button type="button" className="vl-button" key={q} disabled={!!preview} onClick={() => void ask(q)}>{q}</button>)}</div> : null}</>}
        </div>}
        {visible.map((answer) => {
          const threads = [...new Map(answers.filter((item) => item.thread && (item.anchor?.qa === answer.id || item.retell?.qa === answer.id)).map((item) => [item.thread!, item])).values()];
          return <article className="vl-answer" key={answer.id}>
            <h2>{answer.q}</h2>
            <LearningBlocks blocks={answer.blocks} onAsset={onAsset} onSource={onSource} onKeep={thread?.mode === "retell" ? (index) => void toggleKeep(answer, index) : undefined} />
            {answer.extra?.map((extra, index) => <LearningBlocks key={index} blocks={extra.blocks || []} onAsset={onAsset} onSource={onSource} />)}
            {answer.interrupted && <p className="vl-muted">只保留了中断前收到的回答。</p>}
            <div className="vl-actions">
              <button type="button" className="vl-button" disabled={!!preview} onPointerDown={(event) => event.preventDefault()} onClick={(event) => chooseThread(answer, "note", event.currentTarget)}>追问</button>
              {thread?.mode !== "retell" && <button type="button" className="vl-button" disabled={!!preview} onClick={() => chooseThread(answer, "retell")}>复述</button>}
              {threads.filter((item) => item.anchor).map((item) => <button type="button" key={item.thread} className="vl-button vl-quote" disabled={!!preview} title={item.anchor?.text} onClick={() => setThread({ id: item.thread!, mode: "note", answer, quote: item.anchor?.text })}>{item.anchor?.text}</button>)}
            </div>
          </article>;
        })}
        {preview && <article className="vl-answer">
          <h2>{preview.question}</h2>
          {pendingBlocks.length > 0 && <LearningBlocks blocks={pendingBlocks.filter((block) => block.t !== "file")} onAsset={onAsset} onSource={onSource} />}
          <p role="status" className="vl-muted">{preview.saving ? "正在保存回答…" : preview.text ? "正在回答…" : "正在等待 OMP 智能体…"}</p>
        </article>}
        <div ref={end} />
        {!topic.projectId && !topic.course && !thread && !preview && <div className="vl-archive">
          {archiveArmed && <button className="vl-button" type="button" onClick={() => setArchiveArmed(false)} disabled={archiving}>取消</button>}
          <button className="vl-button" type="button" onClick={() => archiveArmed ? void archive() : setArchiveArmed(true)} disabled={archiving}>{archiving ? "正在移除…" : archiveArmed ? "确认移除学习项目" : "移除学习项目"}</button>
        </div>}
      </>}
    </div></div>
    {!collection && <div className="vl-composer-dock"><form className="vl-composer" onSubmit={submit}>
      <label className="vl-visually-hidden" htmlFor="vl-question">{thread?.mode === "retell" ? "你的复述" : "你的问题"}</label>
      <textarea id="vl-question" ref={composer} value={draft} rows={2} placeholder={thread?.mode === "retell" ? "用自己的话讲一遍" : "想弄懂什么？"}
        onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
            event.preventDefault();
            void ask(draft);
          }
        }} />
      <div className="vl-composer-bar">
        <ModelPicker ctx={ctx} directory={initial.projectDirectory} value={model} disabled={!!preview || archiving} onChange={onModelChange} />
        {preview ? <button className="vl-send" type="button" disabled={preview.saving} title="停止回答" aria-label="停止回答" onClick={() => currentRun.current?.abort(stopReason())}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1.5"/></svg>
        </button> : <button className="vl-send" type="submit" disabled={!draft.trim() || archiving} title="发送（Enter）" aria-label="发送">
          <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 15V5m-4 4 4-4 4 4"/></svg>
        </button>}
      </div>
    </form></div>}
  </>;
}
