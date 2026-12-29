// After a desk worker finishes a task in its own worktree, the office hires a separate reviewer
// to challenge the change. The implementer's queue task stays open until that review approves,
// or until the round limit is reached. Reviewers, board agents, meetings and shells are left alone.

import { randomBytes } from 'node:crypto';
import { closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readSync, realpathSync, renameSync, unlinkSync, writeSync } from 'node:fs';
import path from 'node:path';
import type { AgentEffort, AgentProvider, WorkerInfo, WorkerKind } from '../shared/protocol.js';
import { DESK_BY_ID, nextFreeSeat } from '../shared/layout.js';
import { fillPrompt } from '../shared/prompts.js';
import { beginOfficeReviewerSpawn, chooseForTask, clearOfficeReviewerToken, takeOfficeReviewerSpawn } from './craft.js';
import type { PromptId } from '../shared/prompts.js';

/** Display label only. Reviewer identity is an office-only spawn mark and the recorded worker id. */
export const REVIEW_BY = 'office (review)';
export const VERDICT_FILE = '.review-verdict.md';
export const MAX_ROUNDS = 3;
export const VERDICT_MAX = 16_384;
export const PROMPT_SNIPPET_MAX = 4_000;

const PHASES = new Set(['reviewing', 'fixing', 'approved', 'gave-up']);
const ID = /^[a-f0-9]{8,32}$/;
const TOKEN = /^[a-f0-9]{32}$/;

export function isReviewer(w: Pick<WorkerInfo, 'id'>, reviewers: ReadonlySet<string>): boolean {
  return reviewers.has(w.id);
}

/** A desk implementer the office will send a reviewer after: a task, its own worktree, not a station or meeting. */
export function shouldReview(w: WorkerInfo, reviewers: ReadonlySet<string> = new Set()): boolean {
  if (w.kind !== 'agent' || !w.worktree || !w.prompt?.trim() || w.meeting || isReviewer(w, reviewers)) return false;
  if (DESK_BY_ID.get(w.deskId)?.station) return false;
  return true;
}

/** APPROVED or CHANGES REQUESTED on the first non-empty line; anything else is not a verdict. */
export function readVerdict(text: string): 'approved' | 'changes' | undefined {
  const line = text.replace(/\r\n?/g, '\n').split('\n').map((s) => s.trim()).find(Boolean) ?? '';
  if (/^approved\b/i.test(line)) return 'approved';
  if (/^changes requested\b/i.test(line)) return 'changes';
  return undefined;
}

/** The verdict repeats this round's token on its own line. */
export function verdictHasToken(text: string, token: string): boolean {
  if (!TOKEN.test(token)) return false;
  return text.replace(/\r\n?/g, '\n').split('\n').some((line) => line.trim() === `REVIEW-TOKEN: ${token}`);
}

export function clipUntrusted(text: string, max = PROMPT_SNIPPET_MAX): string {
  const clean = text.replace(/\r\n?/g, '\n').replace(/\0/g, '');
  return clean.length > max ? `${clean.slice(0, max)}\n…` : clean;
}

/** Wraps untrusted text so it cannot close the fence and continue as instructions. */
export function delimit(label: string, text: string): string {
  const body = clipUntrusted(text).split(`----- end ${label} -----`).join('----- end -----');
  return `----- begin ${label} -----\n${body}\n----- end ${label} -----`;
}

export interface VerdictRead {
  text: string;
  mtimeMs: number;
}

/**
 * Reads `.review-verdict.md` only as a regular file with one link inside the reviewer's real worktree.
 * Symlinks, hard links, paths that escape the project, and oversized files are refused.
 */
export function readVerdictFile(projectDir: string, worktreePath: string): VerdictRead | undefined {
  if (!worktreePath || path.isAbsolute(worktreePath) || worktreePath.split(/[\\/]/).includes('..')) return undefined;
  let fd: number | undefined;
  try {
    const root = realpathSync(projectDir);
    const tree = realpathSync(path.resolve(root, worktreePath));
    const treeRel = path.relative(root, tree);
    if (!treeRel || treeRel === '..' || treeRel.startsWith(`..${path.sep}`) || path.isAbsolute(treeRel)) return undefined;
    const file = path.join(tree, VERDICT_FILE);
    const listed = lstatSync(file);
    if (!listed.isFile() || listed.isSymbolicLink() || listed.nlink !== 1 || listed.size > VERDICT_MAX) return undefined;
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > VERDICT_MAX) return undefined;
    const real = realpathSync(file);
    const inside = path.relative(tree, real);
    if (!inside || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) return undefined;
    const buf = Buffer.alloc(stat.size);
    const n = readSync(fd, buf, 0, buf.length, 0);
    return { text: buf.subarray(0, n).toString('utf8'), mtimeMs: stat.mtimeMs };
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Removes the verdict so a later overwrite cannot be read as this round's decision. */
export function takeVerdictFile(projectDir: string, worktreePath: string): void {
  try {
    const root = realpathSync(projectDir);
    const tree = realpathSync(path.resolve(root, worktreePath));
    const file = path.join(tree, VERDICT_FILE);
    const listed = lstatSync(file);
    if (listed.isSymbolicLink() || !listed.isFile()) {
      unlinkSync(file);
      return;
    }
    unlinkSync(file);
  } catch {
    // already gone
  }
}

type Phase = 'reviewing' | 'fixing' | 'approved' | 'gave-up';

interface Record_ {
  implementerId: string;
  reviewerId?: string;
  round: number;
  phase: Phase;
  nudged?: boolean;
  hiredAt?: number;
}

export interface ReviewWorkers {
  list(): WorkerInfo[];
  occupied(deskId: string): boolean;
  spawn(deskId: string, by: string, prompt: string, worktree: boolean, kind: WorkerKind, provider?: AgentProvider, model?: string, effort?: AgentEffort, meeting?: undefined, owner?: string): WorkerInfo | string;
  tell(id: string, text: string): void;
  ownerOf(id: string): string | undefined;
  toast(text: string, level?: 'info' | 'warn' | 'error'): void;
  promptText(id: PromptId): string;
  projectDir: string;
  provider: AgentProvider;
  wing?: () => number;
  fetchBase?: () => Promise<void> | undefined;
  released?(implementerId: string): void;
}

export class AdversarialReviews {
  private records = new Map<string, Record_>();
  private byReviewer = new Map<string, string>();
  private reviewerIds = new Set<string>();
  private tokens = new Map<string, string>();
  private statePath: string;
  private starting = new Set<string>();

  constructor(
    dataDir: string,
    private workers: ReviewWorkers,
  ) {
    this.statePath = path.join(dataDir, 'reviews.json');
    this.restore();
  }

  reviewerSet(): ReadonlySet<string> {
    return this.reviewerIds;
  }

  /** A queue task for this worker must not finish while a review is still open. */
  holding(workerId: string): boolean {
    if (this.starting.has(workerId)) return true;
    const r = this.records.get(workerId);
    return !!r && r.phase !== 'approved' && r.phase !== 'gave-up';
  }

  onWorker(w: WorkerInfo) {
    if (isReviewer(w, this.reviewerIds)) this.reviewerUpdated(w);
    else this.implementerUpdated(w);
  }

  onWorkerGone(id: string) {
    const impl = this.byReviewer.get(id);
    if (impl) {
      this.byReviewer.delete(id);
      this.reviewerIds.delete(id);
      const r = this.records.get(impl);
      if (r && r.phase === 'reviewing') {
        r.phase = 'gave-up';
        r.reviewerId = undefined;
        this.tokens.delete(impl);
        this.persist();
        this.workers.released?.(impl);
      }
    }
    if (this.records.has(id)) {
      const r = this.records.get(id)!;
      if (r.reviewerId) {
        this.byReviewer.delete(r.reviewerId);
        this.reviewerIds.delete(r.reviewerId);
      }
      this.records.delete(id);
      this.tokens.delete(id);
      this.starting.delete(id);
      this.persist();
    }
  }

  shutdown() {
    this.persist();
  }

  private implementerUpdated(w: WorkerInfo) {
    if (w.status !== 'done' || !shouldReview(w, this.reviewerIds)) return;
    const r = this.records.get(w.id);
    if (r?.phase === 'approved' || r?.phase === 'gave-up') return;
    if (r?.phase === 'reviewing' && r.reviewerId) return;
    if (this.starting.has(w.id)) return;
    // Hold the queue before hiring, so a done turn cannot finish the task first.
    if (!r || r.phase === 'fixing') {
      const round = (r?.round ?? 0) + 1;
      if (round > MAX_ROUNDS) {
        this.records.set(w.id, { implementerId: w.id, round: r?.round ?? MAX_ROUNDS, phase: 'gave-up' });
        this.tokens.delete(w.id);
        this.persist();
        this.workers.toast(`🔍 Review of ${w.name} stopped after ${MAX_ROUNDS} rounds without approval`, 'warn');
        this.workers.released?.(w.id);
        return;
      }
      this.records.set(w.id, { implementerId: w.id, round, phase: 'reviewing' });
      this.tokens.set(w.id, randomBytes(16).toString('hex'));
      this.persist();
    }
    const fetching = this.workers.fetchBase?.();
    if (fetching) {
      this.starting.add(w.id);
      void fetching.then(() => {
        this.starting.delete(w.id);
        const live = this.workers.list().find((x) => x.id === w.id);
        if (live) this.hireReviewer(live);
        else this.workers.released?.(w.id);
      });
      return;
    }
    this.hireReviewer(w);
  }

  private hireReviewer(w: WorkerInfo) {
    if (w.status !== 'done' || !shouldReview(w, this.reviewerIds)) return;
    const prev = this.records.get(w.id);
    if (!prev || prev.phase !== 'reviewing' || prev.reviewerId) return;
    const desk = nextFreeSeat((id) => this.workers.occupied(id), this.workers.wing?.() ?? 0)?.id;
    if (!desk) {
      this.workers.toast(`🔍 Couldn't hire a reviewer for ${w.name}: every desk is taken`, 'warn');
      return;
    }
    const token = this.tokens.get(w.id) ?? randomBytes(16).toString('hex');
    this.tokens.set(w.id, token);
    const prompt = fillPrompt(this.workers.promptText('worker.review'), {
      name: clipUntrusted(w.name, 80),
      branch: clipUntrusted(w.worktree!.branch, 120),
      path: clipUntrusted(w.worktree!.path, 200),
      task: delimit('task', w.prompt ?? ''),
      file: VERDICT_FILE,
    });
    const pick = chooseForTask(w.provider ?? this.workers.provider, 'review this change', { job: 'review' });
    beginOfficeReviewerSpawn(token);
    let hired: WorkerInfo | string;
    try {
      hired = this.workers.spawn(desk, REVIEW_BY, prompt, true, 'agent', w.provider ?? this.workers.provider, pick.model, pick.effort, undefined, this.workers.ownerOf(w.id));
    } finally {
      takeOfficeReviewerSpawn();
      clearOfficeReviewerToken();
    }
    if (typeof hired === 'string') {
      this.workers.toast(`🔍 Couldn't hire a reviewer for ${w.name}: ${hired}`, 'warn');
      return;
    }
    this.records.set(w.id, { ...prev, reviewerId: hired.id, hiredAt: Date.now() });
    this.byReviewer.set(hired.id, w.id);
    this.reviewerIds.add(hired.id);
    this.persist();
    this.workers.toast(`🔍 ${hired.name} is reviewing ${w.name}'s work`, 'info');
  }

  private reviewerUpdated(w: WorkerInfo) {
    if (w.status !== 'done') return;
    const implId = this.byReviewer.get(w.id);
    const r = implId ? this.records.get(implId) : undefined;
    if (!r || r.phase !== 'reviewing' || r.reviewerId !== w.id) return;
    const read = w.worktree ? readVerdictFile(this.workers.projectDir, w.worktree.path) : undefined;
    const fresh = !!read && (!r.hiredAt || read.mtimeMs + 2_000 >= r.hiredAt);
    const text = fresh ? read!.text : undefined;
    if (w.worktree) takeVerdictFile(this.workers.projectDir, w.worktree.path);
    const verdict = text !== undefined ? readVerdict(text) : undefined;
    const token = this.tokens.get(implId!);
    const tokenOk = !!token && !!text && verdictHasToken(text, token);
    if (!verdict || !tokenOk) {
      if (!r.nudged) {
        r.nudged = true;
        this.persist();
        this.workers.tell(w.id, fillPrompt(this.workers.promptText('worker.verdict'), { file: VERDICT_FILE }));
        return;
      }
      this.askFix(implId!, r, text?.trim() || 'The reviewer wrote no verdict.');
      return;
    }
    if (verdict === 'approved') {
      r.phase = 'approved';
      this.tokens.delete(implId!);
      this.persist();
      const impl = this.workers.list().find((x) => x.id === implId);
      this.workers.toast(`🔍 ${w.name} approved ${impl?.name ?? 'the work'}`, 'info');
      this.workers.released?.(implId!);
      return;
    }
    this.askFix(implId!, r, text ?? '');
  }

  private askFix(implId: string, r: Record_, findings: string) {
    r.phase = 'fixing';
    r.nudged = false;
    this.tokens.delete(implId);
    this.persist();
    this.workers.tell(implId, fillPrompt(this.workers.promptText('worker.fix'), { findings: delimit('findings', findings) }));
    const impl = this.workers.list().find((x) => x.id === implId);
    this.workers.toast(`🔍 ${impl?.name ?? 'The worker'} has review findings to fix`, 'info');
  }

  private restore() {
    let fd: number | undefined;
    try {
      const listed = lstatSync(this.statePath);
      if (!listed.isFile() || listed.isSymbolicLink() || listed.nlink !== 1 || listed.size > 1_000_000) return;
      fd = openSync(this.statePath, constants.O_RDONLY | constants.O_NOFOLLOW);
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1_000_000) return;
      const buf = Buffer.alloc(stat.size);
      const n = readSync(fd, buf, 0, buf.length, 0);
      const raw = JSON.parse(buf.subarray(0, n).toString('utf8')) as { records?: unknown };
      if (!Array.isArray(raw.records)) return;
      for (const item of raw.records) {
        const r = readRecord(item);
        if (!r) continue;
        // Disk is not enough to skip a review. Tokens are not on disk, so an open review starts over.
        if (r.phase === 'approved' || r.phase === 'gave-up' || r.phase === 'reviewing') r.phase = 'fixing';
        r.reviewerId = undefined;
        this.records.set(r.implementerId, r);
      }
    } catch {
      // none yet, or unreadable
    } finally {
      if (fd !== undefined) closeSync(fd);
    }
  }

  private persist() {
    let fd: number | undefined;
    let tmp: string | undefined;
    try {
      mkdirSync(path.dirname(this.statePath), { recursive: true });
      try {
        if (lstatSync(this.statePath).isSymbolicLink()) unlinkSync(this.statePath);
      } catch {
        // no file yet
      }
      tmp = `${this.statePath}.${randomBytes(12).toString('hex')}.tmp`;
      fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
      const body = Buffer.from(JSON.stringify({ records: [...this.records.values()] }, null, 2));
      writeSync(fd, body);
      fsyncSync(fd);
      closeSync(fd);
      fd = undefined;
      renameSync(tmp, this.statePath);
      tmp = undefined;
    } catch {
      // disk issues shouldn't take the office down
    } finally {
      if (fd !== undefined) closeSync(fd);
      if (tmp) {
        try { unlinkSync(tmp); } catch { /* leftover temp */ }
      }
    }
  }
}

function readRecord(value: unknown): Record_ | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const r = value as Record<string, unknown>;
  if (typeof r.implementerId !== 'string' || !ID.test(r.implementerId)) return undefined;
  if (typeof r.phase !== 'string' || !PHASES.has(r.phase)) return undefined;
  if (typeof r.round !== 'number' || !Number.isInteger(r.round) || r.round < 1 || r.round > MAX_ROUNDS + 1) return undefined;
  return {
    implementerId: r.implementerId,
    round: r.round,
    phase: r.phase as Phase,
    ...(r.nudged === true ? { nudged: true } : {}),
    ...(typeof r.hiredAt === 'number' ? { hiredAt: r.hiredAt } : {}),
  };
}
