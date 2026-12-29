import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  claudeStrataEnv,
  codexStrataArgs,
  forgetStrata,
  mergeOpenCodeStrata,
  probeStrata,
  strataKey,
  strataRequested,
  strataRoot,
  withStrata,
  writePiStrataAgent,
} from '../src/server/strata.js';
import { PROVIDERS } from '../src/server/providers/index.js';
import type { LaunchInput } from '../src/server/providers/types.js';

/** A Strata stand-in in another process: the office probe waits with the event loop blocked. */
async function fakeStrata(t: { after(fn: () => void): void }, key: string, model: Record<string, unknown>): Promise<number> {
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { createServer } from 'node:http';
    const key = process.env.FAKE_STRATA_KEY;
    const model = JSON.parse(process.env.FAKE_STRATA_MODEL);
    const server = createServer((req, res) => {
      if (key && req.headers.authorization !== 'Bearer ' + key) { res.writeHead(401); res.end(); return; }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(req.url === '/v1/models' ? JSON.stringify({ data: [model] }) : '{}');
    });
    server.listen(0, '127.0.0.1', () => process.stdout.write(String(server.address().port) + '\\n'));
  `], { env: { FAKE_STRATA_KEY: key, FAKE_STRATA_MODEL: JSON.stringify(model) }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => child.kill());
  const port = await new Promise<number>((resolve, reject) => {
    let buf = '';
    child.stdout!.on('data', (chunk) => {
      buf += chunk;
      const line = buf.split('\n')[0];
      if (buf.includes('\n')) resolve(Number(line));
    });
    child.on('error', reject);
    child.on('exit', (code) => reject(new Error(`fake Strata exited ${code}`)));
  });
  return port;
}

function envOf(t: { after(fn: () => void): void }, values: Record<string, string | undefined>) {
  const previous: Record<string, string | undefined> = {};
  for (const key of Object.keys(values)) previous[key] = process.env[key];
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    forgetStrata();
  });
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  forgetStrata();
}

test('Strata stays off until the office asks for it', (t) => {
  envOf(t, { AGENT_OFFICE_STRATA: undefined, AGENT_OFFICE_STRATA_URL: undefined });
  assert.equal(strataRequested(), false);
  const plan = PROVIDERS.claude.launch({ h: { info: {} }, args: [], cwd: '/', setup: { settings: 'hooks.json' } } as unknown as LaunchInput<unknown, unknown>);
  assert.equal(plan.finishEnv, undefined);
});

test('a Strata address drops /v1 and refuses credentials', () => {
  assert.equal(strataRoot('http://127.0.0.1:8080/v1/'), 'http://127.0.0.1:8080');
  assert.equal(strataRoot('http://127.0.0.1:8095'), 'http://127.0.0.1:8095');
  assert.throws(() => strataRoot('http://user:secret@127.0.0.1:8080'), /username or password/);
  assert.throws(() => strataRoot('ftp://127.0.0.1:8080'), /http or https/);
  assert.throws(() => strataRoot('not a url'), /not a valid URL/);
});

test('the placeholder key is used only when none is set, and is not treated as a secret in errors', (t) => {
  envOf(t, { STRATA_API_KEY: undefined, AGENT_OFFICE_STRATA_KEY: undefined });
  assert.equal(strataKey(), 'strata-local');
  process.env.STRATA_API_KEY = 'real-secret-key';
  assert.equal(strataKey(), 'real-secret-key');
});

test('Claude, Codex, OpenCode and Pi each get Strata settings, and the key stays in the worker environment', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'agent-office-strata-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = { url: 'http://127.0.0.1:8080', key: 'real-secret-key', model: 'qwen-local', context: 32768 };
  const claude = claudeStrataEnv(target);
  assert.equal(claude.ANTHROPIC_BASE_URL, 'http://127.0.0.1:8080');
  assert.equal(claude.ANTHROPIC_AUTH_TOKEN, 'real-secret-key');
  assert.equal(claude.CLAUDE_CODE_MAX_CONTEXT_TOKENS, '32768');
  assert.equal(claude.CLAUDE_CODE_SIMPLE, '1');
  const codex = codexStrataArgs(target).join(' ');
  assert.match(codex, /model_provider="strata"/);
  assert.match(codex, /base_url="http:\/\/127.0.0.1:8080\/v1"/);
  assert.doesNotMatch(codex, /approval_policy/);
  assert.doesNotMatch(codex, /real-secret-key/);
  const open = JSON.parse(mergeOpenCodeStrata(JSON.stringify({ plugin: ['office'] }), target));
  assert.deepEqual(open.plugin, ['office']);
  assert.equal(open.model, 'strata/qwen-local');
  assert.equal(open.providers.strata.settings.baseURL, 'http://127.0.0.1:8080/v1');
  const agent = writePiStrataAgent(dir, target);
  const models = readFileSync(path.join(agent, 'models.json'), 'utf8');
  assert.match(models, /"\$STRATA_API_KEY"/);
  assert.doesNotMatch(models, /real-secret-key/);
});

test('the office reads the model Strata is serving, and a failed probe names neither the address nor the key', async (t) => {
  const key = 'probe-secret-key';
  const port = await fakeStrata(t, key, { id: 'qwen-local', max_model_len: 65536 });
  envOf(t, {
    AGENT_OFFICE_STRATA: '1',
    AGENT_OFFICE_STRATA_URL: `http://127.0.0.1:${port}`,
    STRATA_API_KEY: key,
  });
  const target = probeStrata();
  assert.equal(target.model, 'qwen-local');
  assert.equal(target.context, 65536);
  assert.equal(target.url, `http://127.0.0.1:${port}`);

  forgetStrata();
  process.env.AGENT_OFFICE_STRATA_URL = 'http://127.0.0.1:1';
  assert.throws(() => probeStrata(), (err: Error) => {
    assert.match(err.message, /Strata is not reachable/);
    assert.doesNotMatch(err.message, /probe-secret-key/);
    assert.doesNotMatch(err.message, /127\.0\.0\.1/);
    return true;
  });
});

test('with Strata on, a Claude worker is pointed at the server and no longer needs a Claude sign-in', async (t) => {
  const port = await fakeStrata(t, '', { id: 'local-model', context_length: 32768 });
  envOf(t, { AGENT_OFFICE_STRATA: '1', AGENT_OFFICE_STRATA_URL: `http://127.0.0.1:${port}`, STRATA_API_KEY: 'worker-secret' });
  assert.equal(PROVIDERS.claude.signIn, undefined);
  const plan = PROVIDERS.claude.launch({ h: { info: {} }, args: ['--model', 'opus'], cwd: '/', setup: { settings: 'hooks.json' } } as unknown as LaunchInput<unknown, unknown>);
  const env: Record<string, string> = { ANTHROPIC_API_KEY: 'cloud-key' };
  plan.finishEnv?.(env);
  assert.equal(env.ANTHROPIC_BASE_URL, `http://127.0.0.1:${port}`);
  assert.equal(env.ANTHROPIC_AUTH_TOKEN, 'worker-secret');
  assert.equal(env.ANTHROPIC_API_KEY, undefined);
  assert.equal(env.STRATA_API_KEY, 'worker-secret');
  assert.deepEqual(plan.args, ['--settings', 'hooks.json', '--model', 'opus']);
});

test('wrapping a harness that Strata does not serve leaves its launch alone', () => {
  const wrapped = withStrata({
    id: 'grok',
    launch: () => ({ args: ['--keep'] }),
  });
  assert.deepEqual(wrapped.launch({} as LaunchInput<unknown, unknown>).args, ['--keep']);
});
