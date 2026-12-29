import type { Net } from '../net';
import { store } from '../state';
import { h, timeAgo } from './dom';

/** ⚙️ Settings → Building: extras off or on, for everyone. */
export function extrasSetting(net: Net) {
  const row = h('div.seg', { role: 'radiogroup', 'aria-label': 'Extras' });
  const note = h('p.setting-note');
  const paint = () => {
    const { on, by, at } = store.extras;
    row.replaceChildren(
      ...(
        [
          [false, 'Off'],
          [true, 'On'],
        ] as const
      ).map(([value, label]) =>
        h(
          'button.btn',
          {
            type: 'button',
            role: 'radio',
            'aria-checked': String(on === value),
            class: on === value ? 'on' : '',
            onclick: () => {
              if (store.extras.on !== value) net.send({ t: 'extras.set', on: value });
            },
          },
          label,
        ),
      ),
    );
    const now = on
      ? 'Toys, holidays and lounge extras are in the office: the arcade, the jukebox, golf, the dog, coffee, smoking, the rooftop bar, the cars, and holiday decorations.'
      : 'The office is for the work: desks, boards, meetings, the whiteboard and the lounge seats. Toys, holidays and the other extras stay hidden until someone turns them on.';
    note.textContent = `${now} It’s the same for everyone in the building${by ? `, set by ${by}${at ? ` ${timeAgo(at)}` : ''}` : ''}.`;
  };
  paint();
  return { row, note, paint };
}
