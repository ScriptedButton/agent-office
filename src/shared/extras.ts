// The building's extras (⚙️ Settings → Building): toys, holidays and lounge extras.
// Off until someone turns them on, so the office opens on the work: desks, boards, meetings.

import type { Theme } from './protocol/settings.js';

/** Kinds of thing you can use that are extras: hidden, and not usable, while extras are off. */
export const EXTRA_KINDS: ReadonlySet<string> = new Set(['cabinet', 'jukebox', 'golf', 'ball', 'car', 'dog', 'coffee', 'smoke', 'bar', 'dj', 'darts', 'axe']);

/** Messages that only do something while extras are on. */
export const EXTRA_MSGS: ReadonlySet<string> = new Set([
  'jukebox.play',
  'jukebox.skip',
  'jukebox.stop',
  'cabinet.play',
  'cabinet.leave',
  'cabinet.frame',
  'ball.take',
  'ball.throw',
  'car.enter',
  'car.leave',
  'car.drive',
  'car.honk',
  'dog.pet',
  'dog.name',
  'dog.breed',
  'dog.coat',
  'golf',
  'toss',
  'horn',
]);

/** Whether `kind` is something extras put in the office. */
export function isExtraKind(kind: string): boolean {
  return EXTRA_KINDS.has(kind);
}

/** Whether `t` is a message extras have to be on for. */
export function isExtraMsg(t: string): boolean {
  return EXTRA_MSGS.has(t);
}

/** The holiday the office is dressed for: none while extras are off, whatever the calendar says. */
export function shownTheme(extrasOn: boolean, active: Theme | null): Theme | null {
  return extrasOn ? active : null;
}
