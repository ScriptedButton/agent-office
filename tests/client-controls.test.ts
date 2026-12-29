import test from 'node:test';
import assert from 'node:assert/strict';
import { FreeMouse, TAP_MS } from '../src/client/features/freemouse/controller.js';
import { toggleFullscreen } from '../src/client/features/fullscreen/controller.js';

function mouse(locked = true) {
  const player = {
    enabled: true,
    canLock: true,
    locked,
    lock() {
      this.locked = true;
    },
    unlock() {
      this.locked = false;
    },
  };
  return { player, free: new FreeMouse(player) };
}

test('a tap of Alt frees the mouse, and the next tap takes it back', () => {
  const { player, free } = mouse();
  free.down(0);
  assert.equal(player.locked, false);
  free.up(TAP_MS - 1);
  assert.equal(player.locked, false, 'stays free after a tap');
  free.down(1000);
  free.up(1001);
  assert.equal(player.locked, true);
});

test('holding Alt, or clicking while it is down, frees the mouse only until it comes up', () => {
  const held = mouse();
  held.free.down(0);
  held.free.up(TAP_MS + 1);
  assert.equal(held.player.locked, true);
  const clicked = mouse();
  clicked.free.down(0);
  clicked.free.click();
  clicked.free.up(10);
  assert.equal(clicked.player.locked, true);
});

test('Alt as part of a shortcut leaves the mouse as it was, and a lost keyup is forgotten', () => {
  const { player, free } = mouse();
  free.down(0);
  free.other();
  assert.equal(player.locked, true);
  free.up(10);
  assert.equal(player.locked, true);
  free.down(100);
  free.reset();
  free.up(1000);
  assert.equal(player.locked, false, 'switched away: stays free');
});

test('under a window, or where the mouse never locks, Alt does nothing', () => {
  const windowed = mouse(false);
  windowed.player.enabled = false;
  windowed.free.down(0);
  windowed.free.up(10);
  assert.equal(windowed.player.locked, false);
  const thirdPerson = mouse(false);
  thirdPerson.player.canLock = false;
  thirdPerson.free.down(0);
  thirdPerson.free.up(10);
  assert.equal(thirdPerson.player.locked, false);
});

test('fullscreen goes in with Esc kept for the office, and comes out again', async () => {
  const calls: string[] = [];
  const doc = {
    fullscreenElement: null as object | null,
    documentElement: {
      requestFullscreen: async () => {
        calls.push('enter');
        doc.fullscreenElement = doc.documentElement;
      },
    },
    exitFullscreen: async () => {
      calls.push('exit');
      doc.fullscreenElement = null;
    },
  };
  const keyboard = { lock: async (keys: string[]) => void calls.push(`lock ${keys}`), unlock: () => void calls.push('unlock') };
  await toggleFullscreen(doc, keyboard);
  await toggleFullscreen(doc, keyboard);
  assert.deepEqual(calls, ['enter', 'lock Escape', 'unlock', 'exit']);
});

test('fullscreen works in a browser with no keyboard lock', async () => {
  let entered = false;
  await toggleFullscreen({ fullscreenElement: null, documentElement: { requestFullscreen: async () => void (entered = true) }, exitFullscreen: async () => {} }, undefined);
  assert.ok(entered);
});
