import './docker.css';
import type { DockerState } from '../../shared/protocol';
import type { Net } from '../net';
import { store } from '../state';
import { h, openModal } from './dom';
import { confirmDialog } from './prompt';
import { containerRow, imageRow, networkRow, stackRow, volumeRow } from './docker-rows';
import { runningCount } from './docker-status';

type Tab = 'containers' | 'images' | 'volumes' | 'networks' | 'stacks';

const TABS: { id: Tab; label: string }[] = [
  { id: 'containers', label: 'Containers' },
  { id: 'images', label: 'Images' },
  { id: 'volumes', label: 'Volumes' },
  { id: 'networks', label: 'Networks' },
  { id: 'stacks', label: 'Compose' },
];

/** The 🐳 Docker window: what's on the office's machine, and start, stop, pull and remove. */
export function openDocker(net: Net) {
  let tab: Tab = 'containers';
  const body = h('div.body.docker');
  const close = h('button.btn.close', { 'aria-label': 'Close' }, '✕');
  const tabs = h('div.docker-tabs');
  const footer = h('footer');
  const el = h(
    'div.modal.docker-window',
    { role: 'dialog', 'aria-label': 'Docker', style: 'width:min(860px,100%)' },
    h('header', {}, h('h2', {}, '🐳 Docker'), tabs, close),
    body,
    footer,
  );
  const modal = openModal(el, {
    doing: 'managing Docker',
    onClose: () => {
      off();
      net.send({ t: 'docker.unwatch' });
    },
  });
  close.addEventListener('click', () => modal.close());

  const render = () => draw(net, tab, (t) => ((tab = t), render()), tabs, body, footer);
  const off = store.on('docker', render);
  net.send({ t: 'docker.watch' });
  render();
}

function draw(net: Net, tab: Tab, setTab: (t: Tab) => void, tabs: HTMLElement, body: HTMLElement, footer: HTMLElement) {
  const s = store.docker;
  tabs.replaceChildren(
    ...TABS.filter((t) => t.id !== 'stacks' || s.compose).map((t) =>
      h('button.btn', { type: 'button', class: t.id === tab ? 'on' : '', onclick: () => setTab(t.id) }, `${t.label}${countOf(s, t.id)}`),
    ),
  );
  footer.replaceChildren(h('span.grow', {}, s.ok ? engineLine(s) : 'Docker on the office’s machine'));
  if (s.ok) footer.append(h('button.btn.danger', { type: 'button', onclick: () => confirmDialog('Prune unused Docker data?', 'Stopped containers, unused networks, dangling images and the build cache go. Named volumes stay.', 'Prune', () => net.send({ t: 'docker.act', op: 'system.prune' })) }, 'Prune'));
  if (!s.ok) {
    const looking = !s.at;
    body.replaceChildren(
      h('div.docker-empty', {}, h('p', {}, s.error ?? 'Docker isn’t available.'), looking ? null : h('p.note', {}, 'The office talks to the Docker daemon on its own machine. Install Docker there, start it, and make sure the user that runs the office can use it.')),
    );
    return;
  }
  if (tab === 'containers') body.replaceChildren(listOrEmpty(s.containers, 'No containers.', 'When something is started with docker or Compose on this machine, it shows up here.', (c) => containerRow(net, c)));
  else if (tab === 'images') body.replaceChildren(pullForm(net), listOrEmpty(s.images, 'No images.', 'Pull one above, or build one in a worker’s terminal.', (i) => imageRow(net, i)));
  else if (tab === 'volumes') body.replaceChildren(listOrEmpty(s.volumes, 'No volumes.', 'Named volumes show up here.', (v) => volumeRow(net, v)));
  else if (tab === 'networks') body.replaceChildren(listOrEmpty(s.networks, 'No networks.', '', (n) => networkRow(n)));
  else body.replaceChildren(listOrEmpty(s.stacks, 'No Compose projects.', 'A project started with docker compose shows up here.', (st) => stackRow(net, st)));
}

function countOf(s: DockerState, tab: Tab): string {
  const n = tab === 'containers' ? s.containers.length : tab === 'images' ? s.images.length : tab === 'volumes' ? s.volumes.length : tab === 'networks' ? s.networks.length : s.stacks.length;
  return n ? ` ${n}` : '';
}

function engineLine(s: DockerState): string {
  if (!s.ok) return s.error ?? '';
  const run = runningCount(s.containers);
  const disk = s.disk ? ` · images ${s.disk.images || '—'} · volumes ${s.disk.volumes || '—'}` : '';
  return `Engine ${s.version ?? ''} · ${run} running of ${s.containers.length}${disk}`;
}

function pullForm(net: Net): HTMLElement {
  const input = h('input', { type: 'text', placeholder: 'nginx:alpine', 'aria-label': 'Image to pull', maxlength: 256 }) as HTMLInputElement;
  const form = h(
    'form.docker-pull',
    {
      onsubmit: (e: Event) => {
        e.preventDefault();
        const ref = input.value.trim();
        if (!ref) return input.focus();
        net.send({ t: 'docker.act', op: 'image.pull', ref });
        input.value = '';
      },
    },
    input,
    h('button.btn.primary', { type: 'submit' }, 'Pull'),
  );
  return form;
}

function listOrEmpty<T>(items: T[], title: string, note: string, row: (item: T) => HTMLElement): HTMLElement {
  if (!items.length) return h('div.docker-empty', {}, h('p', {}, title), note ? h('p.note', {}, note) : null);
  return h('ul.docker-list', {}, ...items.map(row));
}
