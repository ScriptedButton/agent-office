// Grok Build / Cursor cloud agents that were launched outside the office. The office
// lists and watches them through the Cloud Agents API. It never launches, follows up,
// cancels, archives or deletes them: connecting is read-only.
//
// The API key stays on the server (`CURSOR_API_KEY`). It is never sent to a browser and
// never written to a log.
import type { BuildTask, BuildTaskDetail, BuildTaskList } from '../shared/build-tasks.js';
import { isBuildTaskId } from '../shared/build-tasks.js';
import { linesFromSse, parseRun, parseTask, parseTaskList, redactSecrets } from './build-tasks/parse.js';

const API = 'https://api.cursor.com';
const LIST_LIMIT = 40;
const TIMEOUT_MS = 12_000;
const STREAM_MS = 2_500;
const STREAM_BYTES = 256 * 1024;
const CACHE_MS = 8_000;
const REPO_BATCH = 5;

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

function apiKey(): string | undefined {
  const key = process.env.CURSOR_API_KEY?.trim();
  return key || undefined;
}

function missing(): BuildTaskList {
  return {
    ok: false,
    keyed: false,
    error: 'No Cursor API key on the office machine. Set CURSOR_API_KEY to the key from the Grok / Cursor dashboard, then restart the office.',
    tasks: [],
    at: Date.now(),
  };
}

async function readCapped(res: Response, max: number, untilMs?: number): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  const stop = untilMs ? Date.now() + untilMs : 0;
  try {
    for (;;) {
      if (stop && Date.now() >= stop) break;
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const buf = Buffer.from(value);
      chunks.push(buf);
      size += buf.length;
      if (size >= max) break;
    }
  } catch {
    // Timed out or the stream closed: keep what arrived.
  } finally {
    reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks).subarray(0, max).toString('utf8');
}

async function apiGet(fetchFn: FetchFn, key: string, path: string, accept = 'application/json', timeoutMs = TIMEOUT_MS): Promise<{ status: number; body: string }> {
  const res = await fetchFn(`${API}${path}`, {
    method: 'GET',
    headers: { authorization: `Bearer ${key}`, accept },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const body = await readCapped(res, STREAM_BYTES, accept === 'text/event-stream' ? timeoutMs : undefined);
  return { status: res.status, body };
}

function failStatus(status: number): string {
  return status === 401 || status === 403 ? 'The Cursor API key on the office machine was refused. Check CURSOR_API_KEY.' : `The Cloud Agents API answered ${status}.`;
}

/**
 * Lists and watches existing Grok Build tasks. Instantiated by the HTTP routes; tests pass
 * their own fetch.
 */
export class BuildTasks {
  private cache: BuildTaskList | undefined;

  constructor(private readonly fetchFn: FetchFn = fetch) {}

  async list(): Promise<BuildTaskList> {
    const key = apiKey();
    if (!key) return missing();
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache;
    try {
      const { status, body } = await apiGet(this.fetchFn, key, `/v1/agents?limit=${LIST_LIMIT}&includeArchived=false`);
      if (status !== 200) {
        const fail: BuildTaskList = { ok: false, keyed: true, error: failStatus(status), tasks: [], at: Date.now() };
        this.cache = fail;
        return fail;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(body);
      } catch {
        return { ok: false, keyed: true, error: 'The Cloud Agents API sent a list the office could not read.', tasks: [], at: Date.now() };
      }
      const listed = parseTaskList(parsed);
      const tasks = await this.fillRepos(key, listed.tasks);
      const ok: BuildTaskList = { ok: true, keyed: true, tasks, at: Date.now() };
      this.cache = ok;
      return ok;
    } catch (err) {
      return { ok: false, keyed: true, error: redactSecrets((err as Error).message || 'Could not reach the Cloud Agents API.', key), tasks: [], at: Date.now() };
    }
  }

  async detail(id: string): Promise<BuildTaskDetail> {
    const at = Date.now();
    if (!isBuildTaskId(id)) return { ok: false, error: 'Bad task id', lines: [], at };
    const key = apiKey();
    if (!key) return { ok: false, error: missing().error, lines: [], at };
    try {
      const got = await apiGet(this.fetchFn, key, `/v1/agents/${id}`);
      if (got.status === 404) return { ok: false, error: 'No such task', lines: [], at };
      if (got.status !== 200) return { ok: false, error: failStatus(got.status), lines: [], at };
      let raw: unknown;
      try {
        raw = JSON.parse(got.body);
      } catch {
        return { ok: false, error: 'The Cloud Agents API sent a task the office could not read.', lines: [], at };
      }
      const task = parseTask(raw);
      if (!task) return { ok: false, error: 'The Cloud Agents API sent a task the office could not read.', lines: [], at };
      const run = task.latestRunId ? await this.run(key, id, task.latestRunId) : undefined;
      const lines = task.latestRunId ? await this.snapshot(key, id, task.latestRunId) : [];
      if (!lines.length && run?.result) lines.push({ kind: 'assistant', text: redactSecrets(run.result, key) });
      return { ok: true, task, run, lines, at };
    } catch (err) {
      return { ok: false, error: redactSecrets((err as Error).message || 'Could not reach the Cloud Agents API.', key), lines: [], at };
    }
  }

  /** List items omit repos. Get Agent fills them in so a floor can hide other projects' tasks. */
  private async fillRepos(key: string, tasks: BuildTask[]): Promise<BuildTask[]> {
    const out = tasks.slice();
    for (let i = 0; i < out.length; i += REPO_BATCH) {
      const batch = out.slice(i, i + REPO_BATCH);
      const filled = await Promise.all(batch.map((t) => this.withRepos(key, t)));
      for (let j = 0; j < filled.length; j++) out[i + j] = filled[j];
    }
    return out;
  }

  private async withRepos(key: string, task: BuildTask): Promise<BuildTask> {
    if (task.repos.length) return task;
    try {
      const { status, body } = await apiGet(this.fetchFn, key, `/v1/agents/${task.id}`);
      if (status !== 200) return task;
      return parseTask(JSON.parse(body)) ?? task;
    } catch {
      return task;
    }
  }

  private async run(key: string, id: string, runId: string) {
    try {
      const { status, body } = await apiGet(this.fetchFn, key, `/v1/agents/${id}/runs/${runId}`);
      if (status !== 200) return undefined;
      return parseRun(JSON.parse(body));
    } catch {
      return undefined;
    }
  }

  /** A short read of the latest run's stream. The office disconnects; it does not stay attached to the agent. */
  private async snapshot(key: string, id: string, runId: string) {
    try {
      const { status, body } = await apiGet(this.fetchFn, key, `/v1/agents/${id}/runs/${runId}/stream`, 'text/event-stream', STREAM_MS);
      if (status !== 200) return [];
      return linesFromSse(body, key);
    } catch {
      return [];
    }
  }
}
