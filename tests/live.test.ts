// Live reload: a development office on its usual port picks up merged pull requests on main
// without a rebuild, stop, start or port switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { clientStamp } from '../src/server/live/stamp.js';
import { reloadKind } from '../src/server/live/kind.js';
import { applyMain, inspectCheckout } from '../src/server/live/git.js';

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function repo(t: { after(fn: () => void): void }) {
  const root = mkdtempSync(path.join(tmpdir(), 'agent-office-live-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const origin = path.join(root, 'origin.git');
  const checkout = path.join(root, 'checkout');
  mkdirSync(origin);
  git(origin, 'init', '--bare', '-b', 'main');
  git(root, 'clone', origin, checkout);
  git(checkout, 'config', 'user.email', 'live@example.test');
  git(checkout, 'config', 'user.name', 'Live');
  writeFileSync(path.join(checkout, 'README.md'), 'one\n');
  git(checkout, 'add', 'README.md');
  git(checkout, 'commit', '-m', 'first');
  git(checkout, 'push', '-u', 'origin', 'main');
  return { root, origin, checkout };
}

function land(origin: string, root: string, file: string, body: string, message: string) {
  const other = path.join(root, `land-${Date.now()}`);
  git(root, 'clone', origin, other);
  git(other, 'config', 'user.email', 'live@example.test');
  git(other, 'config', 'user.name', 'Live');
  mkdirSync(path.dirname(path.join(other, file)), { recursive: true });
  writeFileSync(path.join(other, file), body);
  git(other, 'add', file);
  git(other, 'commit', '-m', message);
  git(other, 'push', 'origin', 'main');
}

test('client files reload the page; server files restart the process; docs do neither', () => {
  assert.deepEqual(reloadKind(['src/client/main.ts']), { client: true, server: false, install: false });
  assert.deepEqual(reloadKind(['vite.config.ts', 'src/client/style.css']), { client: true, server: false, install: false });
  assert.deepEqual(reloadKind(['src/server/cli.ts', 'bin/agent-office.js']), { client: false, server: true, install: false });
  assert.deepEqual(reloadKind(['src/shared/protocol.ts']), { client: true, server: true, install: false });
  assert.deepEqual(reloadKind(['package.json', 'package-lock.json']), { client: true, server: true, install: true });
  assert.deepEqual(reloadKind(['README.md', 'docs/configuration.md', 'tests/live.test.ts']), { client: false, server: false, install: false });
});

test('the client stamp changes when the built page changes', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'agent-office-stamp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'index.html'), '<script src="/assets/main-aaa.js"></script>');
  const first = clientStamp(dir);
  assert.ok(first);
  assert.equal(clientStamp(dir), first);
  writeFileSync(path.join(dir, 'index.html'), '<script src="/assets/main-bbb.js"></script>');
  assert.notEqual(clientStamp(dir), first);
});

test('a clean checkout on main fast-forwards to a merge on origin/main', async (t) => {
  const { root, origin, checkout } = repo(t);
  land(origin, root, 'src/client/app.ts', 'export const n = 1;\n', 'client change');
  const before = await inspectCheckout(checkout);
  assert.equal(before.branch, 'main');
  assert.equal(before.clean, true);
  assert.equal(before.behind, false);
  const applied = await applyMain(checkout);
  assert.equal(applied.updated, true);
  assert.deepEqual(applied.files.sort(), ['src/client/app.ts']);
  const after = await inspectCheckout(checkout);
  assert.equal(after.head, after.upstream);
  assert.equal(after.behind, false);
});

test('a dirty checkout, a feature branch, or local commits are left alone', async (t) => {
  const dirty = repo(t);
  land(dirty.origin, dirty.root, 'note.txt', 'merged\n', 'merged');
  writeFileSync(path.join(dirty.checkout, 'README.md'), 'local edit\n');
  const skippedDirty = await applyMain(dirty.checkout);
  assert.equal(skippedDirty.updated, false);
  assert.match(skippedDirty.reason ?? '', /uncommitted/i);
  assert.equal(git(dirty.checkout, 'log', '-1', '--format=%s'), 'first');

  const branch = repo(t);
  git(branch.checkout, 'checkout', '-b', 'feature');
  land(branch.origin, branch.root, 'note.txt', 'merged\n', 'merged');
  const skippedBranch = await applyMain(branch.checkout);
  assert.equal(skippedBranch.updated, false);
  assert.match(skippedBranch.reason ?? '', /main/i);

  const ahead = repo(t);
  writeFileSync(path.join(ahead.checkout, 'local.txt'), 'mine\n');
  git(ahead.checkout, 'add', 'local.txt');
  git(ahead.checkout, 'commit', '-m', 'local');
  land(ahead.origin, ahead.root, 'note.txt', 'merged\n', 'merged');
  const skippedAhead = await applyMain(ahead.checkout);
  assert.equal(skippedAhead.updated, false);
  assert.match(skippedAhead.reason ?? '', /local commit/i);
});

test('already up to date is not treated as a reload', async (t) => {
  const { checkout } = repo(t);
  const applied = await applyMain(checkout);
  assert.equal(applied.updated, false);
  assert.equal(applied.reason, undefined);
});
