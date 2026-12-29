import './harness-settings.css';
import type { AgentProvider, HarnessInfo } from '../../shared/protocol';
import { PROVIDER_META } from '../../shared/providers';
import type { Net } from '../net';
import { store } from '../state';
import { h, timeAgo } from './dom';

function statusOf(item: HarnessInfo | undefined, ready: boolean): string {
  if (!ready) return 'Looking…';
  if (!item) return '';
  if (item.installed) return item.path ? `Ready · ${item.path}` : 'Ready';
  return 'Not found on this machine';
}

/** ⚙️ Settings → Workers: each harness's command and extra args, so they can run together. */
export function harnessSetting(net: Net) {
  const list = h('div.harness-list');
  const note = h('p.setting-note');
  const refresh = h('button.btn', { type: 'button' }, 'Check again');
  const section = h('div', {}, list, h('div.seg', { style: 'margin-top:8px' }, refresh), note);
  const drafts = new Map<AgentProvider, { command: HTMLInputElement; args: HTMLInputElement }>();

  const paint = () => {
    const admin = store.me.admin;
    const { items, ready } = store.harnesses;
    refresh.disabled = false;
    note.textContent =
      'Each harness keeps its own command and extra args, so Claude Code, Codex and the rest can run in the same office without restarting it. --agent and --agent-args still seed the harness the office was started with.' +
      (admin ? '' : ' Admins can change them.');
    const seen = new Set(items.map((i) => i.provider));
    for (const [provider, draft] of drafts) if (!seen.has(provider)) drafts.delete(provider);
    list.replaceChildren(
      ...items.map((item) => {
        const meta = PROVIDER_META[item.provider];
        let draft = drafts.get(item.provider);
        if (!draft) {
          draft = {
            command: h('input', { type: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': `${meta.label} command` }) as HTMLInputElement,
            args: h('input', { type: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': `${meta.label} extra args` }) as HTMLInputElement,
          };
          drafts.set(item.provider, draft);
        }
        if (document.activeElement !== draft.command) draft.command.value = item.command;
        if (document.activeElement !== draft.args) draft.args.value = item.args.join(' ');
        draft.command.disabled = !admin;
        draft.args.disabled = !admin;
        const save = h('button.btn.primary', { type: 'button' }, 'Save') as HTMLButtonElement;
        const reset = h('button.btn', { type: 'button' }, 'Reset') as HTMLButtonElement;
        save.hidden = !admin;
        reset.hidden = !admin || !item.by;
        save.addEventListener('click', () => {
          net.send({ t: 'harnesses.set', provider: item.provider, command: draft!.command.value, args: draft!.args.value });
        });
        reset.addEventListener('click', () => {
          net.send({ t: 'harnesses.set', provider: item.provider, command: null, args: null });
        });
        const who = item.by ? ` Set by ${item.by}${item.at ? ` ${timeAgo(item.at)}` : ''}.` : '';
        return h(
          'div.harness-row',
          {},
          h('div.harness-head', {}, h('strong', {}, meta.label), h('span', { class: item.installed === false ? 'bad' : 'ok' }, statusOf(item, ready) + who)),
          h('label', {}, 'Command', draft.command),
          h('label', {}, 'Extra args', draft.args),
          h('div.seg', {}, save, reset),
        );
      }),
    );
  };

  refresh.addEventListener('click', () => {
    refresh.disabled = true;
    net.send({ t: 'harnesses.refresh' });
  });
  paint();
  return { section, paint };
}
