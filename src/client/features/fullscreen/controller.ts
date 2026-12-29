/** Going fullscreen and back, keeping Esc for the office's windows where the browser lets a page. */

export interface Screen {
  readonly fullscreenElement: unknown;
  readonly documentElement: { requestFullscreen(): Promise<void> };
  exitFullscreen(): Promise<void>;
}

/** The Keyboard Lock API (Chrome and Edge). */
export interface KeyboardLock {
  lock(keys: string[]): Promise<void>;
  unlock(): void;
}

export async function toggleFullscreen(doc: Screen, keyboard: KeyboardLock | undefined) {
  if (doc.fullscreenElement) {
    keyboard?.unlock();
    return doc.exitFullscreen();
  }
  await doc.documentElement.requestFullscreen();
  // Or Esc, closing a window, would drop you out of fullscreen too. Holding Esc still leaves it.
  await keyboard?.lock(['Escape']).catch(() => {});
}
