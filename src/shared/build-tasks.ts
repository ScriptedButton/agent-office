// Grok Build / Cursor cloud-agent tasks the office can list and watch. Shared by the
// server (which talks to the Cloud Agents API) and the browser (which only sees these).

/** A cloud-agent id: `bc-` and a UUID-shaped tail. Never anything a browser could turn into a path. */
export const BUILD_TASK_ID = /^bc-[A-Za-z0-9][A-Za-z0-9-]{7,78}$/;

export type BuildTaskStatus = 'ACTIVE' | 'IDLE' | 'ARCHIVED' | string;

export interface BuildTaskRepo {
  url: string;
  startingRef?: string;
}

export interface BuildTask {
  id: string;
  name: string;
  status: BuildTaskStatus;
  /** Always `https://cursor.com/agents/<id>`, built here rather than taken from the API. */
  url: string;
  createdAt: string;
  updatedAt: string;
  latestRunId?: string;
  repos: BuildTaskRepo[];
}

export interface BuildTaskRun {
  id: string;
  status: string;
  result?: string;
  branch?: string;
  prUrl?: string;
}

export interface BuildTaskLine {
  kind: 'assistant' | 'tool' | 'status';
  text: string;
}

export interface BuildTaskList {
  ok: boolean;
  error?: string;
  /** True when CURSOR_API_KEY is set on the office machine. The key itself never leaves the server. */
  keyed: boolean;
  tasks: BuildTask[];
  at: number;
}

export interface BuildTaskDetail {
  ok: boolean;
  error?: string;
  task?: BuildTask;
  run?: BuildTaskRun;
  lines: BuildTaskLine[];
  at: number;
}

export function isBuildTaskId(value: unknown): value is string {
  return typeof value === 'string' && BUILD_TASK_ID.test(value);
}

export function buildTaskUrl(id: string): string {
  return `https://cursor.com/agents/${id}`;
}

/** `github.com/owner/repo`, lowercased, with a scheme and `.git` stripped. */
export function repoKey(url: string): string {
  return url
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

/** Whether this task is working on `owner/name` (the floor's GitHub repo). */
export function taskOnRepo(task: BuildTask, repo: string | undefined): boolean {
  if (!repo) return true;
  const want = repoKey(repo.includes('://') || repo.startsWith('github.com/') ? repo : `github.com/${repo}`);
  return task.repos.some((r) => {
    const got = repoKey(r.url);
    return got === want || got.endsWith(`/${want}`) || want.endsWith(`/${got}`);
  });
}
