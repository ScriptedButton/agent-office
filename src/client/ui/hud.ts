import './hud.css';
import { h, openModal } from './dom';
import { store } from '../state';
import { helpRows } from './help';

export function openHelp() {
  const close = h('button.btn.close', { 'aria-label': 'Close' }, '✕');
  const rows = helpRows(store.extras.on);
  const el = h(
    'div.modal',
    { role: 'dialog', 'aria-label': 'Controls' },
    h('header', {}, h('h2', {}, '🎮 Controls'), close),
    h('div.body', {}, h('div.help-grid', {}, ...rows.flatMap(([k, v]) => [h('span.key', {}, k), h('span', {}, v)]))),
  );
  const modal = openModal(el);
  close.addEventListener('click', () => modal.close());
}
