import './build-tasks.css';
import { taskOnRepo, type BuildTask, type BuildTaskList } from '../../shared/build-tasks';
import { store } from '../state';
import { h, openModal, timeAgo, type Modal } from './dom';
import { openBuildTask } from './build-task-detail';

const POLL_MS = 8_000;

type Scope = 'floor' | 'all';

function floorRepo(): string | undefined {
  return store.floors.find((f) => f.id === store.floor)?.repo;
}

function tone(status: string): string {
  if (status === 'ACTIVE') return 'warn';
  if (status === 'IDLE') return 'good';
  return '';
}

function repoLabel(task: BuildTask): string {
  return task.repos[0]?.url.replace(/^https?:\/\//, '') ?? '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isTask(value: unknown): value is BuildTask {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' && typeof value.name === 'string' && typeof value.status === 'string' && Array.isArray(value.repos);
}

function isList(value: unknown): value is BuildTaskList {
  if (!isRecord(value)) return false;
  return typeof value.ok === 'boolean' && typeof value.keyed === 'boolean' && Array.isArray(value.tasks) && typeof value.at === 'number';
}

function errorOf(value: unknown): string | undefined {
  return isRecord(value) && typeof value.error === 'string' && value.error ? value.error : undefined;
}

function failList(error: string, keyed = false): BuildTaskList {
  return { ok: false, keyed, error, tasks: [], at: Date.now() };
}

async function readList(res: Response): Promise<BuildTaskList> {
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) return failList(errorOf(body) ?? `Could not list Grok Build tasks (HTTP ${res.status}).`);
  if (!isList(body)) return failList('The office sent a task list it could not read.');
  return { ...body, tasks: body.tasks.filter(isTask) };
}

function empty(title: string, note?: string): HTMLElement {
  return h('div.build-empty', {}, h('p', {}, title), note ? h('p.note', {}, note) : null);
}

function taskRow(task: BuildTask): HTMLElement {
  const meta = [task.status, repoLabel(task), task.updatedAt ? timeAgo(task.updatedAt) : ''].filter(Boolean).join(' · ');
  return h(
    'li.build-row',
    {},
    h('span.build-dot', { class: tone(task.status), title: task.status }),
    h('div.build-main', {}, h('div.build-title', {}, task.name), h('div.build-meta', {}, meta)),
    h('div.build-actions', {}, h('button.btn', { type: 'button', onclick: () => openBuildTask(task.id, task.name) }, 'Connect')),
  );
}

function tabBtn(label: string, on: boolean, pick: () => void): HTMLElement {
  return h('button.btn', { type: 'button', class: on ? 'on' : '', onclick: pick }, label);
}

function footerLine(latest: BuildTaskList): string {
  if (!latest.at) return 'Grok Build';
  if (latest.ok) return `${latest.tasks.length} task${latest.tasks.length === 1 ? '' : 's'}`;
  return latest.keyed ? 'Grok Build' : 'Needs CURSOR_API_KEY on the office machine';
}

function shownTasks(latest: BuildTaskList, scope: Scope, repo: string | undefined): BuildTask[] {
  return scope === 'floor' ? latest.tasks.filter((t) => taskOnRepo(t, repo)) : latest.tasks;
}

function emptyFloor(scope: Scope): HTMLElement {
  return empty(
    scope === 'floor' ? 'No Grok Build tasks for this floor.' : 'No Grok Build tasks.',
    'Tasks launched in Grok Build, Cursor, or this kind of session show up here. Desk workers the office hired stay at their desks.',
  );
}

function drawBody(body: HTMLElement, latest: BuildTaskList, scope: Scope, repo: string | undefined) {
  if (!latest.at) {
    body.replaceChildren(empty('Looking for Grok Build tasks…'));
    return;
  }
  if (!latest.ok) {
    body.replaceChildren(empty(latest.error ?? 'Could not list Grok Build tasks.', latest.keyed ? undefined : 'The office reads tasks with CURSOR_API_KEY. The key stays on the office machine.'));
    return;
  }
  const tasks = shownTasks(latest, scope, repo);
  if (!tasks.length) {
    body.replaceChildren(emptyFloor(scope));
    return;
  }
  body.replaceChildren(h('ul.build-list', {}, ...tasks.map(taskRow)));
}

function drawWindow(opts: { tabs: HTMLElement; body: HTMLElement; footer: HTMLElement; latest: BuildTaskList; scope: Scope; setScope: (s: Scope) => void }) {
  const repo = floorRepo();
  opts.tabs.replaceChildren(
    tabBtn('This floor', opts.scope === 'floor', () => opts.setScope('floor')),
    tabBtn('All tasks', opts.scope === 'all', () => opts.setScope('all')),
  );
  opts.footer.replaceChildren(h('span.grow', {}, footerLine(opts.latest)));
  drawBody(opts.body, opts.latest, opts.scope, repo);
}

function windowEl(tabs: HTMLElement, close: HTMLElement, body: HTMLElement, footer: HTMLElement): HTMLElement {
  return h(
    'div.modal.build-window',
    { role: 'dialog', 'aria-label': 'Grok Build tasks', style: 'width:min(860px,100%)' },
    h('header', {}, h('h2', {}, '☁️ Grok Build tasks'), tabs, close),
    body,
    footer,
  );
}

/** Grok Build tasks launched outside the office, including ones started from Grok Build itself. */
export function openBuildTasks() {
  let scope: Scope = floorRepo() ? 'floor' : 'all';
  let latest: BuildTaskList = { ok: false, keyed: false, tasks: [], at: 0 };
  let live = true;
  let seq = 0;
  const body = h('div.body.build');
  const close = h('button.btn.close', { type: 'button', 'aria-label': 'Close' }, '✕');
  const tabs = h('div.build-tabs');
  const footer = h('footer');
  const el = windowEl(tabs, close, body, footer);
  let timer: ReturnType<typeof setInterval> | undefined;
  const modal: Modal = openModal(el, {
    doing: 'watching Grok Build tasks',
    onClose: () => {
      live = false;
      if (timer) clearInterval(timer);
    },
  });
  close.addEventListener('click', () => modal.close());

  const render = () => {
    if (!live) return;
    drawWindow({ tabs, body, footer, latest, scope, setScope: (s) => ((scope = s), render()) });
  };

  const load = async () => {
    const n = ++seq;
    try {
      const res = await fetch('/api/build-tasks', { credentials: 'same-origin', cache: 'no-store' });
      const next = await readList(res);
      if (!live || n !== seq) return;
      latest = next;
    } catch {
      if (!live || n !== seq) return;
      latest = failList('Could not reach the office.');
    }
    render();
  };

  render();
  void load();
  timer = setInterval(() => void load(), POLL_MS);
}
