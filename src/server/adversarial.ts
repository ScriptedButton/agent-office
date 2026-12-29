// After a desk worker finishes a task in its own worktree, the office hires a separate reviewer
// to challenge the change. The implementer's queue task stays open until that review approves,
// or until the round limit is reached. Reviewers, board agents, meetings and shells are left alone.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AgentEffort, AgentProvider, WorkerInfo, WorkerKind } from '../shared/protocol.js';
import { DESK_BY_ID, nextFreeSeat } from '../shared/layout.js';
import { fillPrompt } from '../shared/prompts.js';
import { chooseForTask } from './craft.js';
import type { PromptId } from '../shared/prompts.js';

export const REVIEW_BY = 'office (review)';
export const VERDICT_FILE = '.review-verdict.md';
export const MAX_ROUNDS = 3;

export function isReviewer(w: Pick<WorkerInfo, 'createdBy'>): boolean {
  return w.createdBy === REVIEW_BY;
}

/** A desk implementer the office will send a reviewer after: a task, its own worktree, not a station or meeting. */
export function shouldReview(w: WorkerInfo): boolean {
  if (w.kind !== 'agent' || !w.worktree || !w.prompt?.trim() || w.meeting || isReviewer(w)) return false;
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

type Phase = 'reviewing' | 'fixing' | 'approved' | 'gave-up';

interface Record_ {
  implementerId: string;
  reviewerId?: string;
  round: number;
  phase: Phase;
  nudged?: boolean;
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
  /** Called when a held queue task may finish (approved or gave up). */
  released?(implementerId: string): void;
}

export class AdversarialReviews {
  private records = new Map<string, Record_>();
  private byReviewer = new Map<string, string>();
  private statePath: string;
  private starting = new Set<string>();

  constructor(
    dataDir: string,
    private workers: ReviewWorkers,
  ) {
    this.statePath = path.join(dataDir, 'reviews.json');
    this.restore();
  }

  /** A queue task for this worker must not finish while a review is still open. */
  holding(workerId: string): boolean {
    const r = this.records.get(workerId);
    return !!r && r.phase !== 'approved' && r.phase !== 'gave-up';
  }

  onWorker(w: WorkerInfo) {
    if (isReviewer(w)) this.reviewerUpdated(w);
    else this.implementerUpdated(w);
  }

  onWorkerGone(id: string) {
    const impl = this.byReviewer.get(id);
    if (impl) {
      this.byReviewer.delete(id);
      const r = this.records.get(impl);
      if (r && r.phase === 'reviewing') {
        r.phase = 'gave-up';
        r.reviewerId = undefined;
        this.persist();
        this.workers.released?.(impl);
      }
    }
    if (this.records.has(id)) {
      const r = this.records.get(id)!;
      if (r.reviewerId) this.byReviewer.delete(r.reviewerId);
      this.records.delete(id);
      this.persist();
    }
  }

  shutdown() {
    this.persist();
  }

  private implementerUpdated(w: WorkerInfo) {
    if (w.status !== 'done' || !shouldReview(w)) return;
    const r = this.records.get(w.id);
    if (r?.phase === 'approved' || r?.phase === 'gave-up' || r?.phase === 'reviewing') return;
    if (this.starting.has(w.id)) return;
    const fetching = this.workers.fetchBase?.();
    if (fetching) {
      this.starting.add(w.id);
      void fetching.then(() => {
        this.starting.delete(w.id);
        const live = this.workers.list().find((x) => x.id === w.id);
        if (live) this.hireReviewer(live);
      });
      return;
    }
    this.hireReviewer(w);
  }

  private hireReviewer(w: WorkerInfo) {
    if (w.status !== 'done' || !shouldReview(w)) return;
    const prev = this.records.get(w.id);
    if (prev?.phase === 'approved' || prev?.phase === 'gave-up' || prev?.phase === 'reviewing') return;
    const round = (prev?.round ?? 0) + 1;
    if (round > MAX_ROUNDS) {
      this.records.set(w.id, { implementerId: w.id, round: prev?.round ?? MAX_ROUNDS, phase: 'gave-up' });
      this.persist();
      this.workers.toast(`🔍 Review of ${w.name} stopped after ${MAX_ROUNDS} rounds without approval`, 'warn');
      this.workers.released?.(w.id);
      return;
    }
    const desk = nextFreeSeat((id) => this.workers.occupied(id), this.workers.wing?.() ?? 0)?.id;
    if (!desk) {
      this.workers.toast(`🔍 Couldn't hire a reviewer for ${w.name}: every desk is taken`, 'warn');
      return;
    }
    const prompt = fillPrompt(this.workers.promptText('worker.review'), {
      name: w.name,
      branch: w.worktree!.branch,
      path: w.worktree!.path,
      task: w.prompt ?? '',
      file: VERDICT_FILE,
    });
    const pick = chooseForTask(w.provider ?? this.workers.provider, prompt, { job: 'review' });
    const hired = this.workers.spawn(desk, REVIEW_BY, prompt, true, 'agent', w.provider ?? this.workers.provider, pick.model, pick.effort, undefined, this.workers.ownerOf(w.id));
    if (typeof hired === 'string') {
      this.workers.toast(`🔍 Couldn't hire a reviewer for ${w.name}: ${hired}`, 'warn');
      return;
    }
    this.records.set(w.id, { implementerId: w.id, reviewerId: hired.id, round, phase: 'reviewing' });
    this.byReviewer.set(hired.id, w.id);
    this.persist();
    this.workers.toast(`🔍 ${hired.name} is reviewing ${w.name}'s work`, 'info');
  }

  private reviewerUpdated(w: WorkerInfo) {
    if (w.status !== 'done') return;
    const implId = this.byReviewer.get(w.id);
    const r = implId ? this.records.get(implId) : undefined;
    if (!r || r.phase !== 'reviewing' || r.reviewerId !== w.id) return;
    const file = w.worktree ? path.join(this.workers.projectDir, w.worktree.path, VERDICT_FILE) : '';
    const text = file && existsSync(file) ? readFileSync(file, 'utf8') : '';
    const verdict = readVerdict(text);
    if (!verdict) {
      if (!r.nudged) {
        r.nudged = true;
        this.persist();
        this.workers.tell(w.id, fillPrompt(this.workers.promptText('worker.verdict'), { file: VERDICT_FILE }));
        return;
      }
      this.askFix(implId!, r, text.trim() || 'The reviewer wrote no verdict.');
      return;
    }
    if (verdict === 'approved') {
      r.phase = 'approved';
      this.persist();
      const impl = this.workers.list().find((x) => x.id === implId);
      this.workers.toast(`🔍 ${w.name} approved ${impl?.name ?? 'the work'}`, 'info');
      this.workers.released?.(implId!);
      return;
    }
    this.askFix(implId!, r, text);
  }

  private askFix(implId: string, r: Record_, findings: string) {
    r.phase = 'fixing';
    r.nudged = false;
    this.persist();
    this.workers.tell(implId, fillPrompt(this.workers.promptText('worker.fix'), { findings }));
    const impl = this.workers.list().find((x) => x.id === implId);
    this.workers.toast(`🔍 ${impl?.name ?? 'The worker'} has review findings to fix`, 'info');
  }

  private restore() {
    try {
      const raw = JSON.parse(readFileSync(this.statePath, 'utf8')) as { records?: Record_[] };
      for (const r of raw.records ?? []) {
        if (!r?.implementerId || !r.phase) continue;
        this.records.set(r.implementerId, r);
        if (r.reviewerId) this.byReviewer.set(r.reviewerId, r.implementerId);
      }
    } catch {
      // none yet
    }
  }

  private persist() {
    try {
      mkdirSync(path.dirname(this.statePath), { recursive: true });
      writeFileSync(this.statePath, JSON.stringify({ records: [...this.records.values()] }, null, 2), { mode: 0o600 });
    } catch {
      // disk issues shouldn't take the office down
    }
  }
}
