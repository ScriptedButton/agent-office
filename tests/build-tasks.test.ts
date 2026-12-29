import test from 'node:test';
import assert from 'node:assert/strict';
import { isBuildTaskId, taskOnRepo, type BuildTask } from '../src/shared/build-tasks.js';
import { BuildTasks, type FetchFn } from '../src/server/build-tasks.js';
import { linesFromSse, parseRun, parseTask, parseTaskList, redactSecrets } from '../src/server/build-tasks/parse.js';

const KEY = 'cursor_test_key_not_a_real_secret';
const ID = 'bc-197f6b09-3d37-5bdb-ae65-93d500d5dabc';
const RUN = 'run-00000000-0000-0000-0000-000000000001';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function withKey<T>(fn: () => Promise<T> | T): Promise<T> {
  const prev = process.env.CURSOR_API_KEY;
  process.env.CURSOR_API_KEY = KEY;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (prev === undefined) delete process.env.CURSOR_API_KEY;
      else process.env.CURSOR_API_KEY = prev;
    });
}

function withoutKey<T>(fn: () => Promise<T> | T): Promise<T> {
  const prev = process.env.CURSOR_API_KEY;
  delete process.env.CURSOR_API_KEY;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (prev === undefined) delete process.env.CURSOR_API_KEY;
      else process.env.CURSOR_API_KEY = prev;
    });
}

test('build task ids are bc- ids, never a path', () => {
  assert.equal(isBuildTaskId(ID), true);
  for (const bad of ['', 'bc-', '../etc', 'bc-197f6b09/../x', 'run-00000000-0000-0000-0000-000000000001', 12, null]) {
    assert.equal(isBuildTaskId(bad), false, String(bad));
  }
});

test('a task matches a floor repo from either GitHub URL form', () => {
  const task = { repos: [{ url: 'https://github.com/ScriptedButton/agent-office' }] } as BuildTask;
  assert.equal(taskOnRepo(task, 'ScriptedButton/agent-office'), true);
  assert.equal(taskOnRepo({ ...task, repos: [{ url: 'github.com/ScriptedButton/agent-office' }] }, 'ScriptedButton/agent-office'), true);
  assert.equal(taskOnRepo(task, 'other/repo'), false);
  assert.equal(taskOnRepo(task, undefined), true);
});

test('parseTask keeps identity fields and always builds the Grok Build URL', () => {
  const task = parseTask({
    id: ID,
    name: 'Existing Grok Build tasks',
    status: 'ACTIVE',
    url: 'https://evil.example/steal',
    createdAt: '2026-04-13T18:30:00.000Z',
    updatedAt: '2026-04-13T18:45:00.000Z',
    latestRunId: RUN,
    repos: [{ url: 'https://github.com/ScriptedButton/agent-office', startingRef: 'main' }],
    secret: KEY,
  });
  assert.ok(task);
  assert.equal(task.url, `https://cursor.com/agents/${ID}`);
  assert.equal(task.latestRunId, RUN);
  assert.equal(JSON.stringify(task).includes(KEY), false);
  assert.equal(parseTask({ id: 'nope', name: 'x' }), undefined);
});

test('parseTaskList skips items that are not tasks', () => {
  const listed = parseTaskList({
    items: [{ id: ID, name: 'One', status: 'IDLE', createdAt: '2026-04-13T18:30:00.000Z', updatedAt: '2026-04-13T18:30:00.000Z' }, { id: 'bad' }, 'x'],
  });
  assert.equal(listed.tasks.length, 1);
  assert.equal(listed.tasks[0].id, ID);
});

test('parseRun keeps the result and only a GitHub or GitLab PR URL', () => {
  const run = parseRun({
    id: RUN,
    status: 'FINISHED',
    result: 'Opened the pull request.',
    git: { branches: [{ repoUrl: 'github.com/ScriptedButton/agent-office', branch: 'cursor/x', prUrl: 'https://github.com/ScriptedButton/agent-office/pull/5' }] },
  });
  assert.deepEqual(run, {
    id: RUN,
    status: 'FINISHED',
    result: 'Opened the pull request.',
    branch: 'cursor/x',
    prUrl: 'https://github.com/ScriptedButton/agent-office/pull/5',
  });
  assert.equal(parseRun({ id: RUN, status: 'FINISHED', git: { branches: [{ prUrl: 'https://evil.example/pr' }] } })?.prUrl, undefined);
});

test('a run stream becomes assistant lines and tool names, never tool arguments', () => {
  const sse = [
    'event: status',
    'data: {"runId":"' + RUN + '","status":"RUNNING"}',
    '',
    'event: assistant',
    'data: {"text":"Looking at "}',
    '',
    'event: assistant',
    'data: {"text":"the office."}',
    '',
    'event: thinking',
    'data: {"text":"secret plan ' + KEY + '"}',
    '',
    'event: tool_call',
    'data: {"callId":"c1","name":"read_file","status":"completed","args":{"path":"/etc/passwd"},"result":{"secret":"' + KEY + '"}}',
    '',
    'event: assistant',
    'data: {"text":"Key was ' + KEY + '"}',
    '',
  ].join('\n');
  const lines = linesFromSse(sse, KEY);
  assert.deepEqual(
    lines.map((l) => [l.kind, l.text]),
    [
      ['status', 'RUNNING'],
      ['assistant', 'Looking at the office.'],
      ['tool', 'read_file'],
      ['assistant', 'Key was [redacted]'],
    ],
  );
  assert.equal(JSON.stringify(lines).includes('/etc/passwd'), false);
  assert.equal(JSON.stringify(lines).includes(KEY), false);
});

test('redactSecrets strips the API key from a message', () => {
  assert.equal(redactSecrets(`failed with ${KEY}`, KEY), 'failed with [redacted]');
});

test('listing without CURSOR_API_KEY does not call the API', async () => {
  await withoutKey(async () => {
    let called = 0;
    const fetchFn: FetchFn = async () => {
      called++;
      return json({});
    };
    const list = await new BuildTasks(fetchFn).list();
    assert.equal(list.ok, false);
    assert.equal(list.keyed, false);
    assert.match(list.error ?? '', /CURSOR_API_KEY/);
    assert.equal(called, 0);
  });
});

test('listing with a key fills repos and never returns the key', async () => {
  await withKey(async () => {
    const seen: string[] = [];
    const fetchFn: FetchFn = async (url, init) => {
      seen.push(url);
      assert.equal((init?.headers as Record<string, string>).authorization, `Bearer ${KEY}`);
      if (url.includes('/v1/agents?')) {
        return json({
          items: [{ id: ID, name: 'Existing Grok Build tasks', status: 'ACTIVE', createdAt: '2026-04-13T18:30:00.000Z', updatedAt: '2026-04-13T18:45:00.000Z', latestRunId: RUN }],
        });
      }
      if (url.endsWith(`/v1/agents/${ID}`)) {
        return json({
          id: ID,
          name: 'Existing Grok Build tasks',
          status: 'ACTIVE',
          createdAt: '2026-04-13T18:30:00.000Z',
          updatedAt: '2026-04-13T18:45:00.000Z',
          latestRunId: RUN,
          repos: [{ url: 'https://github.com/ScriptedButton/agent-office' }],
        });
      }
      return json({ error: 'unexpected' }, 500);
    };
    const list = await new BuildTasks(fetchFn).list();
    assert.equal(list.ok, true);
    assert.equal(list.tasks[0].repos[0].url, 'https://github.com/ScriptedButton/agent-office');
    assert.equal(JSON.stringify(list).includes(KEY), false);
    assert.ok(seen.some((u) => u.includes('/v1/agents?')));
  });
});

test('a refused key is reported without echoing the key', async () => {
  await withKey(async () => {
    const fetchFn: FetchFn = async () => json({ error: `bad ${KEY}` }, 401);
    const list = await new BuildTasks(fetchFn).list();
    assert.equal(list.ok, false);
    assert.equal(list.keyed, true);
    assert.match(list.error ?? '', /refused/);
    assert.equal((list.error ?? '').includes(KEY), false);
  });
});

test('detail rejects a bad id without fetching, and watches a real one read-only', async () => {
  await withKey(async () => {
    let called = 0;
    const fetchFn: FetchFn = async (url) => {
      called++;
      if (url.endsWith(`/v1/agents/${ID}`)) {
        return json({
          id: ID,
          name: 'Existing Grok Build tasks',
          status: 'IDLE',
          createdAt: '2026-04-13T18:30:00.000Z',
          updatedAt: '2026-04-13T18:45:00.000Z',
          latestRunId: RUN,
          repos: [{ url: 'github.com/ScriptedButton/agent-office' }],
        });
      }
      if (url.endsWith(`/runs/${RUN}`)) {
        return json({ id: RUN, status: 'FINISHED', result: 'Done.', git: { branches: [{ branch: 'cursor/x' }] } });
      }
      if (url.endsWith(`/runs/${RUN}/stream`)) {
        return new Response(`event: assistant\ndata: {"text":"Watching."}\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } });
      }
      return json({}, 404);
    };
    const tasks = new BuildTasks(fetchFn);
    const bad = await tasks.detail('../etc/passwd');
    assert.equal(bad.ok, false);
    assert.equal(called, 0);
    const detail = await tasks.detail(ID);
    assert.equal(detail.ok, true);
    assert.equal(detail.task?.id, ID);
    assert.equal(detail.run?.branch, 'cursor/x');
    assert.equal(detail.lines.some((l) => l.text === 'Watching.'), true);
    assert.equal(JSON.stringify(detail).includes(KEY), false);
  });
});
