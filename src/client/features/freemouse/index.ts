/** Alt (⌥) frees the mouse and takes it back (see controller.ts). */
import type { Ctx } from '../../core/context';
import { isTyping } from '../../player';
import { FreeMouse } from './controller';

export function installFreeMouse(ctx: Ctx) {
  const free = new FreeMouse(ctx.player);
  const isAlt = (e: KeyboardEvent) => e.key === 'Alt';
  // Its own listeners: the office's key chain leaves anything with Alt down to the browser.
  window.addEventListener('keydown', (e) => {
    if (!isAlt(e)) return free.other();
    if (e.repeat || e.ctrlKey || e.metaKey || isTyping(e)) return;
    // Or Alt opens the browser's menu bar.
    e.preventDefault();
    free.down(performance.now());
  });
  window.addEventListener('keyup', (e) => {
    if (!isAlt(e)) return;
    e.preventDefault();
    free.up(performance.now());
  });
  window.addEventListener('pointerdown', () => free.click(), true);
  window.addEventListener('blur', () => free.reset());
}
