// How desk workers are launched and how a task that nobody picked a model for gets one: the
// superpowers brief, a kind read off the prompt, and a model or effort that fits that kind.
// Board agents, meetings and the office's own reviewers keep the prompts they already have.

import type { AgentEffort, AgentProvider } from '../shared/protocol.js';
import { takesEffort, takesModel } from '../shared/providers.js';
import { officePrompt, type PromptSource } from './prompts.js';
import { stationBrief } from './stations.js';
import type { StationKind } from '../shared/layout.js';

let nextSpawnIsReviewer = false;
let pendingReviewToken: string | undefined;

/** Marks the next manager.spawn as an office-hired reviewer. Visitors cannot set this. */
export function beginOfficeReviewerSpawn(token?: string) {
  nextSpawnIsReviewer = true;
  pendingReviewToken = token;
}

/** Consumes the office-only reviewer spawn mark. */
export function takeOfficeReviewerSpawn(): boolean {
  const yes = nextSpawnIsReviewer;
  nextSpawnIsReviewer = false;
  return yes;
}

/** The review token for the reviewer being launched, if this child env is that launch. */
export function peekOfficeReviewerToken(): string | undefined {
  return pendingReviewToken;
}

/** Drops a review token that no launch consumed. */
export function clearOfficeReviewerToken() {
  pendingReviewToken = undefined;
}

export type TaskKind = 'review' | 'design' | 'mechanical' | 'implement';

const REVIEW = /\b(review|adversarial|challenge|audit)\b/i;
const DESIGN = /\b(design|architect(?:ure)?|brainstorm|spec(?:ification)?|protocol)\b/i;
const MECHANICAL = /\b(typo|rename|lint|format(?:ting)?|whitespace|comment only|bump (?:the )?version)\b/i;

/** What a prompt is asking for, for model choice. Review wins over design; a typo fix is mechanical. */
export function classifyTask(prompt: string, job?: TaskKind): TaskKind {
  if (job) return job;
  const text = prompt.trim();
  if (!text) return 'implement';
  if (REVIEW.test(text)) return 'review';
  if (DESIGN.test(text)) return 'design';
  if (MECHANICAL.test(text) && text.length < 160) return 'mechanical';
  return 'implement';
}

const CLAUDE: Record<TaskKind, { model: string; effort: AgentEffort }> = {
  review: { model: 'sonnet', effort: 'high' },
  design: { model: 'opus', effort: 'high' },
  mechanical: { model: 'haiku', effort: 'low' },
  implement: { model: 'sonnet', effort: 'medium' },
};

const EFFORT: Record<TaskKind, AgentEffort> = {
  review: 'high',
  design: 'high',
  mechanical: 'low',
  implement: 'medium',
};

/**
 * A model and effort for this task. An explicit pick stays; anything left out is filled from the
 * task's kind. Claude gets a named alias; other providers keep their own model and only get an effort.
 */
export function chooseForTask(provider: AgentProvider, prompt: string, picked: { model?: string; effort?: AgentEffort; job?: TaskKind } = {}): { model?: string; effort?: AgentEffort } {
  if (provider === 'custom') return { ...(picked.model ? { model: picked.model } : {}), ...(picked.effort ? { effort: picked.effort } : {}) };
  const kind = classifyTask(prompt, picked.job);
  const model = picked.model ?? (provider === 'claude' && takesModel(provider) ? CLAUDE[kind].model : undefined);
  const effort = picked.effort ?? (takesEffort(provider) ? (provider === 'claude' ? CLAUDE[kind].effort : EFFORT[kind]) : undefined);
  return { ...(model ? { model } : {}), ...(effort ? { effort } : {}) };
}

export const TASK_KINDS: readonly TaskKind[] = ['review', 'design', 'mechanical', 'implement'];
export function isTaskKind(value: unknown): value is TaskKind {
  return value === 'review' || value === 'design' || value === 'mechanical' || value === 'implement';
}

/** The first prompt a worker is launched with: station brief, worker brief, or the task as it is. */
export function launchPrompt(opts: { prompt?: string; station?: boolean; meeting?: boolean; reviewer?: boolean; prompts?: PromptSource }): string | undefined {
  const prompt = opts.prompt?.trim() ? opts.prompt : undefined;
  if (!prompt) return undefined;
  if (opts.station || opts.meeting || opts.reviewer) return prompt;
  const brief = officePrompt(opts.prompts, 'worker.brief').trim();
  return brief ? `${brief}\n\n${prompt}` : prompt;
}

/** What `spawn` / `resume` send: a board agent's station brief, then `launchPrompt`. */
export function firstPrompt(station: StationKind | undefined, meeting: boolean, reviewer: boolean, prompt: string | undefined, prompts?: PromptSource): string | undefined {
  const body = launchPrompt({ prompt, station: !!station, meeting, reviewer, prompts });
  if (station && body) return `${stationBrief(station, prompts)}\n\n${body}`;
  return body;
}
