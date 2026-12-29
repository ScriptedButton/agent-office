import './build-tasks.css';
import type { BuildTask, BuildTaskDetail, BuildTaskLine, BuildTaskRun } from '../../shared/build-tasks';
import { h, openModal, timeAgo, type Modal } from './dom';

const POLL_MS = 4_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isLine(value: unknown): value is BuildTaskLine {
  if (!isRecord(value)) return false;
  return (value.kind === 'assistant' || value.kind === 'tool' || value.kind === 'status') && typeof value.text === 'string';
}

function isTask(value: unknown): value is BuildTask {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' && typeof value.name === 'string' && typeof value.status === 'string' && typeof value.url === 'string' && Array.isArray(value.repos);
}

function isRun(value: unknown): value is BuildTaskRun {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' && typeof value.status === 'string';
}

function isDetail(value: unknown): value is BuildTaskDetail {
  if (!isRecord(value)) return false;
  if (typeof value.ok !== 'boolean' || !Array.isArray(value.lines) || typeof value.at !== 'number') return false;
  if (!value.lines.every(isLine)) return false;
  if (value.task !== undefined && !isTask(value.task)) return false;
  if (value.run !== undefined && !isRun(value.run)) return false;
  return true;
}

function errorOf(value: unknown): string | undefined {
  return isRecord(value) && typeof value.error === 'string' && value.error ? value.error : undefined;
}

function failDetail(error: string): BuildTaskDetail {
  return { ok: false, error, lines: [], at: Date.now() };
}

async function readDetail(res: Response): Promise<BuildTaskDetail> {
  const body: unknown = await res.json().catch(() => null);
  if (isDetail(body)) {
    if (!res.ok && body.ok) return failDetail(`Could not open this task (HTTP ${res.status}).`);
    return body;
  }
  if (!res.ok) return failDetail(errorOf(body) ?? `Could not open this task (HTTP ${res.status}).`);
  return failDetail('The office sent a task the office could not read.');
}

function safeHref(url: string | undefined): string | undefined {
  if (!url) return;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
  } catch {
    // Not a URL the browser should follow.
  }
}

function lineEl(line: BuildTaskLine): HTMLElement {
  return h(`div.build-line.${line.kind}`, {}, line.kind === 'tool' ? `▸ ${line.text}` : line.text);
}

function empty(title: string): HTMLElement {
  return h('div.build-empty', {}, h('p', {}, title));
}

function metaLine(task: BuildTask, run: BuildTaskRun | undefined): string {
  const repo = task.repos.map((r) => r.url.replace(/^https?:\/\//, '')).join(', ');
  return [task.status, run?.status, run?.branch, repo, task.updatedAt ? timeAgo(task.updatedAt) : ''].filter(Boolean).join(' · ');
}

function actionLink(href: string, label: string): HTMLElement {
  return h('a.btn', { href, target: '_blank', rel: 'noopener noreferrer' }, label);
}

function actions(task: BuildTask, run: BuildTaskRun | undefined): HTMLElement {
  const open = safeHref(task.url);
  const pr = safeHref(run?.prUrl);
  return h('div.build-actions', {}, open ? actionLink(open, 'Open in Grok Build') : null, pr ? actionLink(pr, 'Pull request') : null);
}

function drawOk(body: HTMLElement, d: BuildTaskDetail) {
  const t = d.task!;
  const lines = d.lines.length ? d.lines.map(lineEl) : [h('p.note', {}, 'Nothing to show from this run yet.')];
  body.replaceChildren(h('p.build-meta', {}, metaLine(t, d.run)), h('div.build-lines', {}, ...lines), actions(t, d.run));
}

function drawDetail(body: HTMLElement, d: BuildTaskDetail) {
  if (!d.ok || !d.task) {
    body.replaceChildren(empty(d.error ?? 'Could not open this task.'));
    return;
  }
  drawOk(body, d);
}

function detailEl(name: string, close: HTMLElement, body: HTMLElement, footer: HTMLElement): HTMLElement {
  return h(
    'div.modal.build-window',
    { role: 'dialog', 'aria-label': name, style: 'width:min(720px,100%)' },
    h('header', {}, h('h2', {}, name), close),
    body,
    footer,
  );
}

/** Watch one existing Grok Build task. Read-only: no prompt box, no stop. */
export function openBuildTask(id: string, name: string) {
  const body = h('div.body.build-detail');
  const close = h('button.btn.close', { type: 'button', 'aria-label': 'Close' }, '✕');
  const footer = h('footer', {}, h('span.grow', {}, 'Watching only. The office does not stop or rewrite this task.'));
  const el = detailEl(name, close, body, footer);
  let live = true;
  let seq = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const modal: Modal = openModal(el, {
    doing: `watching ${name}`,
    onClose: () => {
      live = false;
      if (timer) clearInterval(timer);
    },
  });
  close.addEventListener('click', () => modal.close());

  const load = async () => {
    const n = ++seq;
    try {
      const res = await fetch(`/api/build-tasks/${encodeURIComponent(id)}`, { credentials: 'same-origin', cache: 'no-store' });
      const next = await readDetail(res);
      if (!live || n !== seq) return;
      drawDetail(body, next);
    } catch {
      if (!live || n !== seq) return;
      drawDetail(body, failDetail('Could not reach the office.'));
    }
  };

  body.replaceChildren(empty('Connecting…'));
  void load();
  timer = setInterval(() => void load(), POLL_MS);
}
