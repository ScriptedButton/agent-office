import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AdversarialReviews, REVIEW_BY, VERDICT_FILE, isReviewer, readVerdict, shouldReview } from '../src/server/adversarial.js';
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

test('only a desk implementer with a task and a worktree is reviewed; reviewers, stations, meetings and shells are not', () => {
  assert.equal(shouldReview(worker('a')), true);
  assert.equal(shouldReview(worker('b', { worktree: undefined })), false);
  assert.equal(shouldReview(worker('c', { prompt: undefined })), false);
  assert.equal(shouldReview(worker('d', { meeting: 'm1' })), false);
  assert.equal(shouldReview(worker('e', { kind: 'shell' })), false);
  assert.equal(shouldReview(worker('f', { createdBy: REVIEW_BY })), false);
  assert.equal(isReviewer(worker('f', { createdBy: REVIEW_BY })), true);
  assert.equal(shouldReview(worker('g', { deskId: 'station-issues' })), false);
});

test('a verdict file is APPROVED or CHANGES REQUESTED on the first line', () => {
  assert.equal(readVerdict('APPROVED\nLooks good.'), 'approved');
  assert.equal(readVerdict('  changes requested\nBug in foo.ts:1'), 'changes');
  assert.equal(readVerdict('CHANGES REQUESTED\n'), 'changes');
  assert.equal(readVerdict('I think it is fine'), undefined);
  assert.equal(readVerdict(''), undefined);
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
  assert.equal(f.hired[0].model, 'sonnet');
  assert.equal(f.reviews.holding('impl'), true);

  const reviewer = f.workers.find((w) => w.createdBy === REVIEW_BY)!;
  writeFileSync(path.join(f.dir, reviewer.worktree!.path, VERDICT_FILE), 'CHANGES REQUESTED\nMissing a test for the empty state.\n');
  reviewer.status = 'done';
  f.reviews.onWorker(reviewer);
  assert.equal(f.told.length, 1);
  assert.equal(f.told[0].id, 'impl');
  assert.match(f.told[0].text, /Missing a test/);
  assert.equal(f.reviews.holding('impl'), true);

  impl.status = 'done';
  f.reviews.onWorker(impl);
  assert.equal(f.hired.length, 2);

  const second = f.workers.filter((w) => w.createdBy === REVIEW_BY)[1];
  writeFileSync(path.join(f.dir, second.worktree!.path, VERDICT_FILE), 'APPROVED\nThe empty state is covered.\n');
  second.status = 'done';
  f.reviews.onWorker(second);
  assert.equal(f.reviews.holding('impl'), false);
  assert.ok(f.toasts.some((s) => /approved/i.test(s)));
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
  const reviewer = f.workers.find((w) => w.createdBy === REVIEW_BY)!;
  reviewer.status = 'done';
  f.reviews.onWorker(reviewer);
  assert.equal(f.told.filter((x) => x.id === reviewer.id).length, 1);
  assert.match(f.told.find((x) => x.id === reviewer.id)!.text, new RegExp(VERDICT_FILE));
});
