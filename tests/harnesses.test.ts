import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HarnessSetup, readHarnessArgs, readHarnessCommand } from '../src/server/harnesses.js';
import { agentLaunch } from '../src/server/workers/launch.js';

function temp() {
  const dir = mkdtempSync(path.join(tmpdir(), 'harness-'));
  return { dir, close: () => rmSync(dir, { recursive: true, force: true }) };
}

test('each harness keeps its own command and args, seeded from --agent', () => {
  const t = temp();
  try {
    const setup = new HarnessSetup(t.dir, '/opt/claude', ['--verbose'], () => {});
    assert.equal(setup.command('claude'), '/opt/claude');
    assert.deepEqual(setup.args('claude'), ['--verbose']);
    assert.equal(setup.command('codex'), 'codex');
    assert.deepEqual(setup.args('codex'), []);
    assert.equal(setup.set('codex', '/opt/codex', '--search', 'Ada'), undefined);
    assert.equal(setup.command('codex'), '/opt/codex');
    assert.deepEqual(setup.args('codex'), ['--search']);
    assert.equal(setup.command('claude'), '/opt/claude');
    assert.deepEqual(setup.args('claude'), ['--verbose']);
    const again = new HarnessSetup(t.dir, '/opt/claude', ['--verbose'], () => {});
    assert.equal(again.command('codex'), '/opt/codex');
    assert.deepEqual(again.args('codex'), ['--search']);
    assert.equal(again.set('codex', null, null, 'Ada'), undefined);
    assert.equal(again.command('codex'), 'codex');
    assert.deepEqual(again.args('codex'), []);
  } finally {
    t.close();
  }
});

test('harness commands and args are checked before they are saved', () => {
  assert.deepEqual(readHarnessCommand('/opt/codex'), '/opt/codex');
  assert.equal(readHarnessCommand(''), undefined);
  assert.equal(typeof readHarnessCommand('-rf'), 'object');
  assert.equal(typeof readHarnessCommand('x\u0000'), 'object');
  assert.deepEqual(readHarnessArgs('--model opus'), ['--model', 'opus']);
  assert.equal(readHarnessArgs(''), undefined);
  assert.equal(typeof readHarnessArgs(['x\u0001']), 'object');
});

test('launch uses a harness setup when one is given, and --agent-args only for the configured agent otherwise', () => {
  const setup = {
    command: (p: string) => (p === 'codex' ? '/opt/codex' : 'claude'),
    args: (p: string) => (p === 'codex' ? ['--search'] : ['--verbose']),
  };
  const claude = agentLaunch({ kind: 'agent', provider: 'claude' } as never, {
    defaultProvider: 'claude',
    agentCmd: 'claude',
    agentArgs: ['--verbose'],
    agentPath: '/bin/claude',
    harnesses: setup as never,
  });
  const codex = agentLaunch({ kind: 'agent', provider: 'codex' } as never, {
    defaultProvider: 'claude',
    agentCmd: 'claude',
    agentArgs: ['--verbose'],
    agentPath: '/bin/claude',
    harnesses: setup as never,
  });
  assert.equal(claude.command, 'claude');
  assert.deepEqual(claude.base, ['--verbose']);
  assert.equal(codex.command, '/opt/codex');
  assert.deepEqual(codex.base, ['--search']);
  const legacy = agentLaunch({ kind: 'agent', provider: 'codex' } as never, {
    defaultProvider: 'claude',
    agentCmd: 'claude',
    agentArgs: ['--verbose'],
    agentPath: '/bin/claude',
  });
  assert.equal(legacy.command, 'codex');
  assert.deepEqual(legacy.base, []);
});

test('a saved harnesses.json with junk is ignored rather than launched', () => {
  const t = temp();
  try {
    writeFileSync(path.join(t.dir, 'harnesses.json'), JSON.stringify({ codex: { command: '-nope', args: ['ok'] }, nope: { command: 'x' } }));
    const setup = new HarnessSetup(t.dir, 'claude', [], () => {});
    assert.equal(setup.command('codex'), 'codex');
    assert.equal(JSON.parse(readFileSync(path.join(t.dir, 'harnesses.json'), 'utf8')).codex.command, '-nope');
  } finally {
    t.close();
  }
});
