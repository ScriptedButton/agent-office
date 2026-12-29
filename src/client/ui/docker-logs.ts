import './docker.css';
import type { Net } from '../net';
import { h, openModal } from './dom';

let waiting: { id: string; show: (text: string, error?: string) => void } | undefined;

/** The office sent a container's log: fill the window that's waiting for it. */
export function takeDockerLogs(id: string, text: string, error?: string) {
  if (!waiting || (waiting.id !== id && id)) return;
  waiting.show(text, error);
}

/** Opens a container's last lines. */
export function openDockerLogs(net: Net, id: string, name: string) {
  const body = h('pre.docker-logs');
  const note = h('p.note', {}, 'Loading…');
  const close = h('button.btn.close', { 'aria-label': 'Close' }, '✕');
  const again = h('button.btn', { type: 'button' }, 'Refresh');
  const el = h(
    'div.modal.docker-log-window',
    { role: 'dialog', 'aria-label': `Logs for ${name}`, style: 'width:min(820px,100%)' },
    h('header', {}, h('h2', {}, `📜 ${name}`), close),
    h('div.body', {}, note, body),
    h('footer', {}, h('span.grow', {}, 'The last 200 lines.'), again),
  );
  const modal = openModal(el, {
    doing: `reading logs of ${name}`,
    onClose: () => {
      if (waiting?.id === id) waiting = undefined;
    },
  });
  const show = (text: string, error?: string) => {
    note.textContent = error ?? '';
    note.classList.toggle('hidden', !error);
    body.textContent = error ? '' : text;
    if (!error) body.scrollTop = body.scrollHeight;
  };
  const load = () => {
    note.textContent = 'Loading…';
    note.classList.remove('hidden');
    waiting = { id, show };
    net.send({ t: 'docker.logs', id });
  };
  again.addEventListener('click', load);
  close.addEventListener('click', () => modal.close());
  load();
}
