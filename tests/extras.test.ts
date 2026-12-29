import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Extras } from '../src/server/extras.js';
import { isExtraKind, isExtraMsg, shownTheme } from '../src/shared/extras.js';
import { helpRows } from '../src/client/ui/help.js';

test('extras start off, and a pick is kept for the next start', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'extras-'));
  try {
    const seen: boolean[] = [];
    const extras = new Extras(dir, (s) => seen.push(s.on));
    assert.equal(extras.on, false);
    assert.deepEqual(extras.state(), { on: false });
    extras.set(true, 'Ada');
    assert.equal(extras.on, true);
    assert.equal(extras.state().by, 'Ada');
    assert.deepEqual(seen, [true]);
    const again = new Extras(dir, () => {});
    assert.equal(again.on, true);
    assert.equal(JSON.parse(readFileSync(path.join(dir, 'extras.json'), 'utf8')).on, true);
    again.set(false, 'Ada');
    assert.equal(new Extras(dir, () => {}).on, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('holiday decorations and toy messages stay off until extras are on', () => {
  assert.equal(shownTheme(false, 'christmas'), null);
  assert.equal(shownTheme(true, 'christmas'), 'christmas');
  assert.equal(isExtraKind('cabinet'), true);
  assert.equal(isExtraKind('desk'), false);
  assert.equal(isExtraMsg('jukebox.play'), true);
  assert.equal(isExtraMsg('gong'), false);
  assert.equal(isExtraMsg('wb.open'), false);
});

test('controls help lists extras only while they are on', () => {
  const quiet = helpRows(false).map(([k]) => k);
  const full = helpRows(true).map(([k]) => k);
  for (const key of ['☕', '🕹️', '🏀', '🏎️', '🍸', '🎯', '🐶']) {
    assert.equal(quiet.includes(key), false, key);
    assert.equal(full.includes(key), true, key);
  }
  assert.equal(quiet.includes('🛗'), true);
  assert.match(helpRows(false).find(([k]) => k === '🎉')![1], /gong/);
  assert.doesNotMatch(helpRows(false).find(([k]) => k === '🎉')![1], /confetti|dance/);
});
