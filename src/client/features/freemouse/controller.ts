/**
 * Alt (⌥) frees the mouse for clicking what's on screen, without Esc: tap it to switch between looking
 * around and clicking, or hold it, click, and let go to be looking around again.
 */

/** Down for longer than this, in ms, Alt was held rather than tapped. */
export const TAP_MS = 250;

/** What it needs of the player. */
export interface Mouse {
  readonly enabled: boolean;
  readonly canLock: boolean;
  readonly locked: boolean;
  lock(): void;
  unlock(): void;
}

export class FreeMouse {
  /** Since Alt went down: when, whether the mouse was captured then, and whether anything was clicked. */
  private held: { at: number; wasLocked: boolean; clicked: boolean } | null = null;

  constructor(private readonly mouse: Mouse) {}

  /** Alt went down. */
  down(now: number) {
    const { enabled, canLock, locked } = this.mouse;
    if (this.held || !enabled || !canLock) return;
    this.held = { at: now, wasLocked: locked, clicked: false };
    if (locked) this.mouse.unlock();
  }

  /** Alt came up: a tap that freed the mouse leaves it free, anything else takes it. */
  up(now: number) {
    const h = this.held;
    this.held = null;
    if (h && this.mouse.enabled && (!h.wasLocked || h.clicked || now - h.at >= TAP_MS)) this.mouse.lock();
  }

  /** Something was clicked while Alt was down. */
  click() {
    if (this.held) this.held.clicked = true;
  }

  /** Another key with Alt down: it was a shortcut, so the mouse goes back to how it was. */
  other() {
    const h = this.held;
    this.held = null;
    if (h?.wasLocked && this.mouse.enabled) this.mouse.lock();
  }

  /** You switched away with Alt down: its keyup won't come. */
  reset() {
    this.held = null;
  }
}
