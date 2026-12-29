// The desktop setup wizard: saved office settings, secrets that stay on the machine, and restart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { applySavedLaunch } from '../src/server/wizard/apply.js';
import { OFFICE_ENV, OFFICE_FLAGS, SECRET_KEYS, catalogHasFlag } from '../src/server/wizard/catalog.js';
import { launchArgv } from '../src/server/wizard/launch.js';
import { maskSecret, readStore, saveStore, storePath, wizardDir } from '../src/server/wizard/store.js';
import { startWizardServer } from '../src/server/wizard/http.js';

function isolate(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'agent-office-wizard-'));
  const previous = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test('the catalog only names flags and env the office actually takes', () => {
  const help = readFileSync(path.join(import.meta.dirname, '../src/server/config.ts'), 'utf8');
  for (const flag of OFFICE_FLAGS) {
    assert.ok(catalogHasFlag(flag.flag), flag.flag);
    assert.match(help, new RegExp(flag.flag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  const config = readFileSync(path.join(import.meta.dirname, '../src/server/config.ts'), 'utf8');
  const strataSrc = readFileSync(path.join(import.meta.dirname, '../src/server/strata.ts'), 'utf8');
  for (const env of OFFICE_ENV.filter((e) => e.key.startsWith('AGENT_OFFICE_') || e.key === 'PORT' || e.key === 'STRATA_URL')) {
    assert.match(config + strataSrc, new RegExp(env.key));
  }
  assert.ok(SECRET_KEYS.includes('CURSOR_API_KEY'));
  const cursor = readFileSync(path.join(import.meta.dirname, '../src/server/providers/cursor.ts'), 'utf8');
  assert.match(cursor, /CURSOR_API_KEY/);
  const signins = readFileSync(path.join(import.meta.dirname, '../src/server/signins.ts'), 'utf8');
  assert.match(signins, /ANTHROPIC_API_KEY/);
  assert.match(signins, /CLAUDE_CODE_OAUTH_TOKEN/);
  assert.match(strataSrc, /STRATA_API_KEY/);
  assert.match(strataSrc, /STRATA_URL/);
  assert.match(strataSrc, /AGENT_OFFICE_STRATA_KEY/);
  assert.ok(catalogHasFlag('--strata'));
  assert.ok(catalogHasFlag('--strata-url'));
  assert.equal(catalogHasFlag('--made-up'), false);
});

test('saved secrets stay in a user-only file and are never returned in full', (t) => {
  isolate(t);
  saveStore({
    settings: { port: '4700', agent: 'cursor-agent' },
    secrets: { CURSOR_API_KEY: 'cursor-secret-key-value', AGENT_OFFICE_PASSWORD: 'correct horse' },
  });
  const file = storePath();
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(wizardDir()).mode & 0o777, 0o700);
  const stored = readStore();
  assert.equal(stored.secrets.CURSOR_API_KEY, 'cursor-secret-key-value');
  assert.equal(maskSecret(stored.secrets.CURSOR_API_KEY), '••••alue');
  assert.doesNotMatch(maskSecret('cursor-secret-key-value'), /cursor-secret-key-value/);
  chmodSync(file, 0o600);
});

test('saved settings fill unset env and flags; the command line still wins', (t) => {
  isolate(t);
  saveStore({
    settings: { port: '4700', host: '127.0.0.1', agent: 'pi', noOpen: true, strata: true, strataUrl: 'http://127.0.0.1:8080' },
    secrets: { CURSOR_API_KEY: 'from-wizard', AGENT_OFFICE_PASSWORD: 'wizard-pass', STRATA_API_KEY: 'strata-secret' },
  });
  const env: NodeJS.ProcessEnv = {};
  const argv = applySavedLaunch(['--port', '4600'], env);
  assert.equal(env.CURSOR_API_KEY, 'from-wizard');
  assert.equal(env.AGENT_OFFICE_PASSWORD, 'wizard-pass');
  assert.equal(env.STRATA_API_KEY, 'strata-secret');
  assert.equal(env.AGENT_OFFICE_AGENT, 'pi');
  assert.equal(env.AGENT_OFFICE_STRATA, '1');
  assert.equal(env.AGENT_OFFICE_STRATA_URL, 'http://127.0.0.1:8080');
  assert.equal(env.PORT, undefined);
  assert.ok(!argv.includes('strata-secret'));
  assert.ok(argv.includes('--port') && argv.includes('4600'));
  assert.ok(argv.includes('--host'));
  assert.equal(env.AGENT_OFFICE_NO_OPEN, '1');
  assert.ok(!argv.includes('--password'));
  assert.ok(!argv.includes('from-wizard'));
  assert.ok(!argv.includes('wizard-pass'));
});

test('launch argv uses only real office flags and never puts secrets on the command line', (t) => {
  isolate(t);
  const args = launchArgv({
    settings: {
      home: '/tmp/office-home',
      port: '4700',
      host: '127.0.0.1',
      agent: 'cursor-agent',
      noOpen: true,
      selfSigned: true,
    },
    secrets: { CURSOR_API_KEY: 'secret', AGENT_OFFICE_PASSWORD: 'pw' },
  });
  assert.deepEqual(args.filter((a) => a.startsWith('-')).sort(), ['--agent', '--home', '--host', '--no-open', '--port', '--self-signed'].sort());
  assert.ok(!args.includes('secret'));
  assert.ok(!args.includes('pw'));
  assert.ok(!args.includes('--password'));
});

test('the wizard API is loopback-only and never echoes a saved key', async (t) => {
  isolate(t);
  saveStore({ settings: { port: '4600' }, secrets: { CURSOR_API_KEY: 'live-secret-key' } });
  const wizard = await startWizardServer({ port: 0, token: 'test-token' });
  t.after(() => wizard.close());
  assert.equal(wizard.host, '127.0.0.1');

  const denied = await fetch(`${wizard.url}/api/state`);
  assert.equal(denied.status, 401);

  const state = await fetch(`${wizard.url}/api/state`, { headers: { 'x-wizard-token': 'test-token' } });
  assert.equal(state.status, 200);
  const body = await state.text();
  assert.doesNotMatch(body, /live-secret-key/);
  const json = JSON.parse(body) as { secrets: Record<string, { set: boolean; hint: string }> };
  assert.equal(json.secrets.CURSOR_API_KEY.set, true);
  assert.match(json.secrets.CURSOR_API_KEY.hint, /••••/);

  const page = await fetch(wizard.url);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Office setup/);
  assert.match(html, /CURSOR_API_KEY/);
  assert.doesNotMatch(html, /live-secret-key/);
});

test('wizard --help names the command without starting the office', async () => {
  const cli = path.join(import.meta.dirname, '../src/server/cli.ts');
  const child = spawn(process.execPath, ['--import', 'tsx', cli, 'wizard', '--help'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let err = '';
  child.stdout.on('data', (c) => (out += c));
  child.stderr.on('data', (c) => (err += c));
  const code: number = await new Promise((resolve) => child.on('exit', (c) => resolve(c ?? 1)));
  assert.equal(code, 0, err);
  assert.match(out, /agent-office wizard/);
  assert.doesNotMatch(out + err, /agent-office is open/);
});
