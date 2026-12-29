/** Fullscreen: Shift+F, or its button on the top bar (see the 'fullscreen' action in features/hud). */
import type { Ctx } from '../../core/context';
import { toast } from '../../ui/dom';
import { toggleFullscreen, type KeyboardLock } from './controller';

export function installFullscreen(ctx: Ctx) {
  const keyboard = (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;
  const toggle = () => void toggleFullscreen(document, keyboard).catch(() => toast('This browser would not go fullscreen', 'warn'));
  // Ahead of the office's own keys, where F alone hangs a picture.
  ctx.keys.add('emote', (e) => {
    if (e.code !== 'KeyF' || !e.shiftKey) return false;
    e.preventDefault();
    if (!e.repeat) toggle();
    return true;
  });
  // Left some other way (holding Esc, the browser's own button): give the keyboard back.
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) keyboard?.unlock();
  });

  return {
    toggle,
    active: () => !!document.fullscreenElement,
    available: () => !!document.fullscreenEnabled,
  };
}
