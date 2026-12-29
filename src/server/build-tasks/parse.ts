// Turn Cloud Agents API JSON into the bounded records the office sends a browser.
// Unknown fields, tool arguments, thinking and anything that looks like a key are dropped.
import {
  BUILD_TASK_ID,
  buildTaskUrl,
  isBuildTaskId,
  type BuildTask,
  type BuildTaskLine,
  type BuildTaskRepo,
  type BuildTaskRun,
} from '../../shared/build-tasks.js';

const MAX_NAME = 120;
const MAX_TEXT = 8_000;
const MAX_LINES = 80;
const MAX_REPOS = 8;
const RUN_ID = /^run-[A-Za-z0-9][A-Za-z0-9-]{7,78}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const t = value.trim();
  return t && t.length <= max ? t : t ? t.slice(0, max) : undefined;
}

/** Stream deltas keep their spaces: "Looking at " + "the office." */
function delta(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  return value.length <= max ? value : value.slice(0, max);
}

function iso(value: unknown): string {
  const t = text(value, 40);
  return t && !Number.isNaN(Date.parse(t)) ? t : '';
}

/** Drop anything that could be an API key or bearer token if it slipped into a message. */
export function redactSecrets(value: string, key?: string): string {
  let out = value;
  if (key && key.length >= 8) out = out.split(key).join('[redacted]');
  return out.replace(/\b(?:key|token|bearer)[_-]?[A-Za-z0-9]{16,}\b/gi, '[redacted]');
}

function reposOf(value: unknown): BuildTaskRepo[] {
  if (!Array.isArray(value)) return [];
  const out: BuildTaskRepo[] = [];
  for (const item of value) {
    if (out.length >= MAX_REPOS) break;
    const url = isRecord(item) ? text(item.url, 200) : text(item, 200);
    if (!url) continue;
    const startingRef = isRecord(item) ? text(item.startingRef, 80) : undefined;
    out.push(startingRef ? { url, startingRef } : { url });
  }
  return out;
}

export function parseTask(value: unknown): BuildTask | undefined {
  if (!isRecord(value) || !isBuildTaskId(value.id)) return undefined;
  const name = text(value.name, MAX_NAME) ?? value.id;
  const status = text(value.status, 40) ?? 'IDLE';
  const latestRunId = typeof value.latestRunId === 'string' && RUN_ID.test(value.latestRunId) ? value.latestRunId : undefined;
  return {
    id: value.id,
    name,
    status,
    url: buildTaskUrl(value.id),
    createdAt: iso(value.createdAt),
    updatedAt: iso(value.updatedAt) || iso(value.createdAt),
    latestRunId,
    repos: reposOf(value.repos),
  };
}

export function parseTaskList(value: unknown): { tasks: BuildTask[]; nextCursor?: string } {
  if (!isRecord(value) || !Array.isArray(value.items)) return { tasks: [] };
  const tasks: BuildTask[] = [];
  for (const item of value.items) {
    const task = parseTask(item);
    if (task) tasks.push(task);
  }
  const next = typeof value.nextCursor === 'string' && BUILD_TASK_ID.test(value.nextCursor) ? value.nextCursor : undefined;
  return next ? { tasks, nextCursor: next } : { tasks };
}

export function parseRun(value: unknown): BuildTaskRun | undefined {
  if (!isRecord(value) || typeof value.id !== 'string' || !RUN_ID.test(value.id)) return undefined;
  const status = text(value.status, 40) ?? '';
  const result = text(value.result, MAX_TEXT);
  let branch: string | undefined;
  let prUrl: string | undefined;
  const git = isRecord(value.git) ? value.git.branches : undefined;
  if (Array.isArray(git) && isRecord(git[0])) {
    branch = text(git[0].branch, 120);
    const pr = text(git[0].prUrl, 200);
    if (pr && /^https:\/\/(github\.com|gitlab\.com)\//i.test(pr)) prUrl = pr;
  }
  const run: BuildTaskRun = { id: value.id, status };
  if (result) run.result = result;
  if (branch) run.branch = branch;
  if (prUrl) run.prUrl = prUrl;
  return run;
}

interface SseEvent {
  event: string;
  data: string;
}

/** Split an SSE body into events. Incomplete trailing frames are ignored. */
export function parseSse(body: string): SseEvent[] {
  const out: SseEvent[] = [];
  for (const block of body.split(/\n\n/)) {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split(/\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
    }
    if (data.length) out.push({ event, data: data.join('\n') });
  }
  return out;
}

function payload(data: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(data) as unknown;
    return isRecord(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Assistant text, tool names and status from a run stream. Tool arguments, results and
 * thinking are left out: they can hold secrets, and the office is only watching.
 */
export function linesFromSse(body: string, key?: string): BuildTaskLine[] {
  const lines: BuildTaskLine[] = [];
  let assistant = '';
  const flush = () => {
    const t = assistant.trim();
    assistant = '';
    if (!t || lines.length >= MAX_LINES) return;
    lines.push({ kind: 'assistant', text: redactSecrets(t.slice(0, MAX_TEXT), key) });
  };
  for (const ev of parseSse(body)) {
    if (lines.length >= MAX_LINES) break;
    const data = payload(ev.data);
    if (ev.event === 'assistant') {
      const piece = data ? delta(data.text, MAX_TEXT) : undefined;
      if (piece) assistant += piece;
    } else if (ev.event === 'tool_call') {
      flush();
      const name = data ? text(data.name, 80) : undefined;
      const status = data ? text(data.status, 20) : undefined;
      if (name) lines.push({ kind: 'tool', text: status === 'completed' ? name : `${name}…` });
    } else if (ev.event === 'status' || ev.event === 'result') {
      flush();
      const status = data ? text(data.status, 40) : undefined;
      if (status) lines.push({ kind: 'status', text: status });
      if (ev.event === 'result') {
        const result = data ? text(data.text, MAX_TEXT) : undefined;
        if (result) lines.push({ kind: 'assistant', text: redactSecrets(result, key) });
      }
    }
  }
  flush();
  return lines.slice(0, MAX_LINES);
}
