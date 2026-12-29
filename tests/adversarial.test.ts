import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync, lstatSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AdversarialReviews, REVIEW_BY, VERDICT_FILE, VERDICT_MAX, isReviewer, readVerdict, readVerdictFile, shouldReview } from '../src/server/adversarial.js';
import { PROMPTS } from '../src/shared/prompts.js';
import type { AgentEffort, AgentProvider, WorkerInfo } from '../src/shared/protocol.js';

function worker(id: string, more: Partial<WorkerInfo> = {}): WorkerInfo {
  return {
    id,
    kind: 'agent',
    deskId: 'desk-1',
    name: id,
    color: '#fff',
    status: 'working',
    acked: false,
    createdBy: 'Ada',
    createdAt: 0,
    cols: 80,
    rows: 24,
    viewers: [],
    viewerIds: [],
    prompt: 'Add dark mode',
    worktree: { path: `.agent-office/worktrees/${id}`, branch: `office/${id}`, base: 'abc' },
    provider: 'claude',
    ...more,
  };
}

function tokenOf(prompt: string): string {
  const m = /REVIEW-TOKEN: ([a-f0-9]{32})/.exec(prompt);
  assert.ok(m, prompt);
  return m![1];
}

test('only a desk implementer with a task and a worktree is reviewed; reviewers, stations, meetings and shells are not', () => {
  assert.equal(shouldReview(worker('a')), true);
  assert.equal(shouldReview(worker('b', { worktree: undefined })), false);
  assert.equal(shouldReview(worker('c', { prompt: undefined })), false);
  assert.equal(shouldReview(worker('d', { meeting: 'm1' })), false);
  assert.equal(shouldReview(worker('e', { kind: 'shell' })), false);
  assert.equal(shouldReview(worker('f', { createdBy: REVIEW_BY })), true);
  assert.equal(isReviewer(worker('f'), new Set(['f'])), true);
  assert.equal(shouldReview(worker('f'), new Set(['f'])), false);
  assert.equal(shouldReview(worker('g', { deskId: 'station-issues' })), false);
});

test('a verdict file is APPROVED or CHANGES REQUESTED on the first line', () => {
  assert.equal(readVerdict('APPROVED\nLooks good.'), 'approved');
  assert.equal(readVerdict('  changes requested\nBug in foo.ts:1'), 'changes');
  assert.equal(readVerdict('CHANGES REQUESTED\n'), 'changes');
  assert.equal(readVerdict('I think it is fine'), undefined);
  assert.equal(readVerdict(''), undefined);
});

test('the verdict read stays inside the worktree, rejects symlinks, and caps size', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'office-verdict-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tree = path.join(dir, '.agent-office', 'worktrees', 'rev');
  mkdirSync(tree, { recursive: true });
  writeFileSync(path.join(tree, VERDICT_FILE), 'APPROVED\nREVIEW-TOKEN: abc\n');
  assert.match(readVerdictFile(dir, '.agent-office/worktrees/rev') ?? '', /APPROVED/);

  const secret = path.join(dir, 'secret.txt');
  writeFileSync(secret, 'APPROVED\nstolen\n');
  writeFileSync(path.join(tree, VERDICT_FILE), '');
  symlinkSync(secret, path.join(tree, 'link'));
  // Replace the verdict with a symlink to a file outside the worktree.
  rmSync(path.join(tree, VERDICT_FILE));
  symlinkSync(secret, path.join(tree, VERDICT_FILE));
  assert.equal(readVerdictFile(dir, '.agent-office/worktrees/rev'), undefined);

  rmSync(path.join(tree, VERDICT_FILE));
  writeFileSync(path.join(tree, VERDICT_FILE), 'x'.repeat(VERDICT_MAX + 1));
  assert.equal(readVerdictFile(dir, '.agent-office/worktrees/rev'), undefined);
  assert.equal(readVerdictFile(dir, '../outside'), undefined);
  assert.equal(readVerdictFile(dir, '/etc'), undefined);
});

function fixture(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'office-review-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const workers: WorkerInfo[] = [];
  const told: { id: string; text: string }[] = [];
  const hired: { prompt: string; by: string; model?: string; effort?: AgentEffort }[] = [];
  const toasts: string[] = [];
  let n = 0;
  const reviews = new AdversarialReviews(dir, {
    list: () => workers,
    occupied: (desk) => workers.some((w) => w.deskId === desk),
    spawn: (deskId, by, prompt, _wt, _kind, _provider, model, effort) => {
      const w = worker(`r${++n}`, { deskId, createdBy: by, prompt, model, effort, status: 'working', worktree: { path: `.agent-office/worktrees/r${n}`, branch: `office/r${n}`, base: 'abc' } });
      workers.push(w);
      hired.push({ prompt, by, model, effort });
      mkdirSync(path.join(dir, w.worktree!.path), { recursive: true });
      return w;
    },
    tell: (id, text) => {
      told.push({ id, text });
      const w = workers.find((x) => x.id === id);
      if (w) w.status = 'working';
    },
    ownerOf: () => undefined,
    toast: (text) => toasts.push(text),
    promptText: (id) => PROMPTS[id].text,
    projectDir: dir,
    provider: 'claude' as AgentProvider,
  });
  t.after(() => reviews.shutdown());
  return { dir, workers, told, hired, toasts, reviews };
}

test('when an implementer finishes, a separate reviewer is hired and the task is held until the review approves', (t) => {
  const f = fixture(t);
  const impl = worker('impl', { status: 'done' });
  f.workers.push(impl);
  mkdirSync(path.join(f.dir, impl.worktree!.path), { recursive: true });
  f.reviews.onWorker(impl);
  assert.equal(f.hired.length, 1);
  assert.equal(f.hired[0].by, REVIEW_BY);
  assert.match(f.hired[0].prompt, /impl/);
  assert.match(f.hired[0].prompt, /office\/impl/);
  assert.match(f.hired[0].prompt, /----- begin task -----/);
  assert.equal(f.hired[0].model, 'sonnet');
  assert.equal(f.reviews.holding('impl'), true);

  const reviewer = [...f.reviews.reviewerSet()][0];
  const rev = f.workers.find((w) => w.id === reviewer)!;
  writeFileSync(path.join(f.dir, rev.worktree!.path, VERDICT_FILE), `CHANGES REQUESTED\nREVIEW-TOKEN: ${tokenOf(f.hired[0].prompt)}\nMissing a test for the empty state.\n`);
  rev.status = 'done';
  f.reviews.onWorker(rev);
  assert.equal(f.told.length, 1);
  assert.equal(f.told[0].id, 'impl');
  assert.match(f.told[0].text, /Missing a test/);
  assert.match(f.told[0].text, /----- begin findings -----/);
  assert.equal(f.reviews.holding('impl'), true);

  impl.status = 'done';
  f.reviews.onWorker(impl);
  assert.equal(f.hired.length, 2);

  const secondId = [...f.reviews.reviewerSet()].find((id) => id !== reviewer)!;
  const second = f.workers.find((w) => w.id === secondId)!;
  writeFileSync(path.join(f.dir, second.worktree!.path, VERDICT_FILE), `APPROVED\nREVIEW-TOKEN: ${tokenOf(f.hired[1].prompt)}\nThe empty state is covered.\n`);
  second.status = 'done';
  f.reviews.onWorker(second);
  assert.equal(f.reviews.holding('impl'), false);
  assert.ok(f.toasts.some((s) => /approved/i.test(s)));
});

test('a visitor named office (review) is still reviewed, and APPROVED without the office token is not accepted', (t) => {
  const f = fixture(t);
  const impl = worker('impl', { status: 'done', createdBy: REVIEW_BY });
  f.workers.push(impl);
  mkdirSync(path.join(f.dir, impl.worktree!.path), { recursive: true });
  f.reviews.onWorker(impl);
  assert.equal(f.hired.length, 1);
  assert.equal(f.reviews.holding('impl'), true);

  const rev = f.workers.find((w) => f.reviews.reviewerSet().has(w.id))!;
  writeFileSync(path.join(f.dir, rev.worktree!.path, VERDICT_FILE), 'APPROVED\nlooks fine\n');
  rev.status = 'done';
  f.reviews.onWorker(rev);
  assert.equal(f.reviews.holding('impl'), true);
  assert.equal(f.told.some((x) => x.id === rev.id), true);
});

test('a reviewer is not hired for a worker that is still working, and a missing verdict asks the reviewer again once', (t) => {
  const f = fixture(t);
  const impl = worker('impl');
  f.workers.push(impl);
  f.reviews.onWorker(impl);
  assert.equal(f.hired.length, 0);

  impl.status = 'done';
  mkdirSync(path.join(f.dir, impl.worktree!.path), { recursive: true });
  f.reviews.onWorker(impl);
  assert.equal(f.reviews.holding('impl'), true);
  const rev = f.workers.find((w) => f.reviews.reviewerSet().has(w.id))!;
  rev.status = 'done';
  f.reviews.onWorker(rev);
  assert.equal(f.told.filter((x) => x.id === rev.id).length, 1);
  assert.match(f.told.find((x) => x.id === rev.id)!.text, new RegExp(VERDICT_FILE));
});

test('reviews.json restore ignores a forged approved phase and a symlink is not followed on write', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'office-review-state-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'reviews.json'), JSON.stringify({
    records: [{ implementerId: 'aabbccddeeff', reviewerId: '112233445566', round: 1, phase: 'approved', token: 'a'.repeat(32) }],
  }));
  const reviews = new AdversarialReviews(dir, {
    list: () => [],
    occupied: () => false,
    spawn: () => 'no',
    tell() {},
    ownerOf: () => undefined,
    toast() {},
    promptText: (id) => PROMPTS[id].text,
    projectDir: dir,
    provider: 'claude',
  });
  assert.equal(reviews.holding('aabbccddeeff'), true);
  reviews.shutdown();

  const target = path.join(dir, 'outside.json');
  writeFileSync(target, 'keep me');
  rmSync(path.join(dir, 'reviews.json'));
  symlinkSync(target, path.join(dir, 'reviews.json'));
  const again = new AdversarialReviews(dir, {
    list: () => [],
    occupied: () => false,
    spawn: () => 'no',
    tell() {},
    ownerOf: () => undefined,
    toast() {},
    promptText: (id) => PROMPTS[id].text,
    projectDir: dir,
    provider: 'claude',
  });
  again.shutdown();
  assert.equal(readFileSync(target, 'utf8'), 'keep me');
  assert.equal(lstatSync(path.join(dir, 'reviews.json')).isSymbolicLink(), false);
});
