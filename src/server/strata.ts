// Strata (https://github.com/Niko1221/Strata) is a local LLM server, not a coding CLI. With
// --strata, Claude Code, Codex, OpenCode and Pi workers talk to that server. The office reads
// the address and key from its own environment, probes the server at launch, and points each
// worker at it. It never writes the person's ~/.claude, ~/.codex, OpenCode or Pi config, and
// the address and key never go to the browser or the logs.
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { AgentProvider } from '../shared/providers.js';
import type { LaunchInput, LaunchPlan, SomeAdapter } from './providers/types.js';

/** Harnesses Strata's own `strata connect` knows how to point at the local server. */
export const STRATA_HARNESSES = ['claude', 'codex', 'opencode', 'pi'] as const;
export type StrataHarness = (typeof STRATA_HARNESSES)[number];

const PLACEHOLDER_KEY = 'strata-local';
const PROBE_MS = 4000;
const CACHE_MS = 5000;
const OUTPUT_CAP = 4096;
const TESTED_CONTEXT = 32768;
const COMPACT_AT = 15000;

export interface StrataTarget {
  /** Server root, no trailing slash and no /v1. */
  url: string;
  /** Real key, or the placeholder Strata's tested configs use when the server has none. */
  key: string;
  model: string;
  context: number;
}

export function strataRequested(): boolean {
  return process.env.AGENT_OFFICE_STRATA === '1';
}

/** The server root the office will call. Rejects a URL that carries credentials. */
export function strataRoot(raw = process.env.AGENT_OFFICE_STRATA_URL || process.env.STRATA_URL || 'http://127.0.0.1:8080'): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Strata address is not a valid URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Strata address must be http or https');
  if (parsed.username || parsed.password) throw new Error('Strata address must not include a username or password');
  if (!parsed.hostname) throw new Error('Strata address must name a host');
  let root = `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
  if (root.toLowerCase().endsWith('/v1')) root = root.slice(0, -3).replace(/\/+$/, '');
  return root;
}

export function strataKey(): string {
  const key = process.env.STRATA_API_KEY || process.env.AGENT_OFFICE_STRATA_KEY || '';
  return key || PLACEHOLDER_KEY;
}

function contextOf(model: Record<string, unknown>): number {
  const meta = model.meta && typeof model.meta === 'object' ? (model.meta as Record<string, unknown>) : undefined;
  for (const value of [model.max_model_len, model.context_length, model.max_context_length, meta?.n_ctx]) {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 1024) return Math.floor(value);
  }
  return TESTED_CONTEXT;
}

function modelOf(body: unknown): { id: string; context: number } | undefined {
  if (!body || typeof body !== 'object') return;
  const data = (body as { data?: unknown }).data;
  const first = Array.isArray(data) ? data[0] : undefined;
  if (!first || typeof first !== 'object') return;
  const row = first as Record<string, unknown>;
  if (typeof row.id !== 'string' || !row.id || row.id.length > 256 || /[\s\p{Cc}\p{Cf}]/u.test(row.id)) return;
  return { id: row.id, context: contextOf(row) };
}

/** Runs off the office thread so launch can wait for the answer. The key stays in workerData, not argv. */
const PROBE = `
import { writeFileSync } from 'node:fs';
import { workerData } from 'node:worker_threads';
const { url, key, out, shared } = workerData;
const flag = new Int32Array(shared);
const headers = key ? { authorization: 'Bearer ' + key } : {};
const get = async (path) => {
  const res = await fetch(url + path, { headers, signal: AbortSignal.timeout(2500) });
  if (!res.ok) throw new Error('status');
  const text = await res.text();
  try { return JSON.parse(text); } catch { return {}; }
};
let body = { ok: false };
try {
  let models;
  try { models = await get('/v1/models'); }
  catch {
    await get('/health');
    models = {};
  }
  body = { ok: true, models: models ?? {} };
} catch {
  body = { ok: false };
}
try { writeFileSync(out, JSON.stringify(body)); } catch {}
Atomics.store(flag, 0, 1);
Atomics.notify(flag, 0);
`;

let cached: { at: number; target: StrataTarget } | undefined;

/** Ask the local server what it is serving. Launch is synchronous, so the office waits on a worker. */
export function probeStrata(now = Date.now()): StrataTarget {
  if (cached && now - cached.at < CACHE_MS) return cached.target;
  const url = strataRoot();
  const key = strataKey();
  const dir = mkdtempSync(path.join(tmpdir(), 'agent-office-strata-'));
  const out = path.join(dir, 'probe.json');
  const shared = new SharedArrayBuffer(4);
  const flag = new Int32Array(shared);
  const worker = new Worker(PROBE, {
    eval: true,
    workerData: { url, key: key === PLACEHOLDER_KEY ? '' : key, out, shared },
  });
  try {
    const waited = Atomics.wait(flag, 0, 0, PROBE_MS);
    if (waited === 'timed-out' || !existsSync(out)) {
      throw new Error('Strata is not reachable. Start a model with strata launch on the office machine.');
    }
    let parsed: { ok?: unknown; models?: unknown };
    try {
      parsed = JSON.parse(readFileSync(out, 'utf8')) as { ok?: unknown; models?: unknown };
    } catch {
      throw new Error('Strata answered with something that is not a model list.');
    }
    if (parsed.ok !== true) throw new Error('Strata is not reachable. Start a model with strata launch on the office machine.');
    const listed = modelOf(parsed.models);
    const target = { url, key, model: listed?.id ?? 'strata', context: listed?.context ?? TESTED_CONTEXT };
    cached = { at: now, target };
    return target;
  } finally {
    void worker.terminate();
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Drop the cached probe. Tests use this between servers. */
export function forgetStrata(): void {
  cached = undefined;
}

function outputCap(context: number): number {
  return Math.max(OUTPUT_CAP, Math.floor(context / 8));
}

function inputLimit(context: number): number {
  return Math.max(1024, context - OUTPUT_CAP);
}

function compactAt(context: number): number {
  const tested = TESTED_CONTEXT - OUTPUT_CAP;
  return Math.max(COMPACT_AT, Math.floor((inputLimit(context) * COMPACT_AT) / tested));
}

/** Claude Code reads the Anthropic Messages API from the server root and adds /v1/messages itself. */
export function claudeStrataEnv(target: StrataTarget): Record<string, string> {
  const env: Record<string, string> = {
    ANTHROPIC_BASE_URL: target.url,
    ANTHROPIC_AUTH_TOKEN: target.key,
    ANTHROPIC_MODEL: target.model,
    ANTHROPIC_SMALL_FAST_MODEL: target.model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: target.model,
    ANTHROPIC_DEFAULT_OPUS_MODEL: target.model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: target.model,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(target.context),
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(outputCap(target.context)),
  };
  if (target.context <= 40960) env.CLAUDE_CODE_SIMPLE = '1';
  return env;
}

function toml(value: string): string {
  return JSON.stringify(value);
}

/** Codex -c overrides. Approval and sandbox stay whatever Codex is already set to. */
export function codexStrataArgs(target: StrataTarget, model = target.model): string[] {
  const pairs: [string, string][] = [
    ['model', model],
    ['model_provider', 'strata'],
    ['model_context_window', String(target.context)],
    ['model_auto_compact_token_limit', String(compactAt(target.context))],
    ['model_providers.strata.name', 'Strata (local)'],
    ['model_providers.strata.base_url', `${target.url}/v1`],
    ['model_providers.strata.wire_api', 'responses'],
    ['model_providers.strata.env_key', 'STRATA_API_KEY'],
  ];
  return pairs.flatMap(([key, value]) => ['-c', `${key}=${key === 'model_context_window' || key === 'model_auto_compact_token_limit' ? value : toml(value)}`]);
}

export function openCodeStrataConfig(target: StrataTarget): Record<string, unknown> {
  return {
    model: `strata/${target.model}`,
    provider: {
      strata: {
        npm: '@ai-sdk/openai-compatible',
        name: 'Strata (local)',
        options: { baseURL: `${target.url}/v1`, apiKey: target.key },
        models: {
          [target.model]: {
            name: `${target.model} (Strata, local)`,
            limit: { context: target.context, input: inputLimit(target.context), output: outputCap(target.context) },
          },
        },
      },
    },
    providers: {
      strata: {
        package: '@opencode/ai/providers/openai-compatible',
        name: 'Strata (local)',
        settings: { baseURL: `${target.url}/v1`, apiKey: target.key },
        models: {
          [target.model]: {
            name: `${target.model} (Strata, local)`,
            type: 'chat',
            limit: { context: target.context, input: inputLimit(target.context), output: outputCap(target.context) },
          },
        },
      },
    },
  };
}

/** Add the Strata provider to OpenCode's inline config. Existing plugin and MCP entries stay. */
export function mergeOpenCodeStrata(existing: string | undefined, target: StrataTarget): string {
  let config: Record<string, unknown> = {};
  if (existing) {
    try {
      const parsed: unknown = JSON.parse(existing);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      config = { ...(parsed as Record<string, unknown>) };
    } catch {
      throw new Error('OPENCODE_CONFIG_CONTENT must be valid JSON');
    }
  }
  const strata = openCodeStrataConfig(target);
  const theirs = config.provider && typeof config.provider === 'object' && !Array.isArray(config.provider) ? (config.provider as Record<string, unknown>) : {};
  const theirsNew = config.providers && typeof config.providers === 'object' && !Array.isArray(config.providers) ? (config.providers as Record<string, unknown>) : {};
  config.provider = { ...theirs, ...(strata.provider as Record<string, unknown>) };
  config.providers = { ...theirsNew, ...(strata.providers as Record<string, unknown>) };
  config.model = strata.model;
  return JSON.stringify(config);
}

function piSourceDir(): string {
  return process.env.PI_CODING_AGENT_DIR || path.join(homedir(), '.pi', 'agent');
}

/** A Pi agent dir of the office's own: the person's files stay linked, models and settings point at Strata. */
export function writePiStrataAgent(dataDir: string, target: StrataTarget): string {
  const dest = path.join(dataDir, 'strata-pi-agent');
  mkdirSync(dest, { recursive: true, mode: 0o700 });
  const source = piSourceDir();
  if (existsSync(source)) {
    for (const name of readdirSync(source)) {
      if (name === 'models.json' || name === 'settings.json') continue;
      const from = path.join(source, name);
      const to = path.join(dest, name);
      if (existsSync(to)) continue;
      try {
        const dir = lstatSync(from).isDirectory();
        symlinkSync(from, to, dir ? 'junction' : 'file');
      } catch {
        // A link the office cannot make is left out; Pi still runs on the Strata model.
      }
    }
  }
  const models = {
    providers: {
      strata: {
        baseUrl: `${target.url}/v1`,
        api: 'openai-completions',
        apiKey: '$STRATA_API_KEY',
        compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
        models: [{ id: target.model, name: `${target.model} (Strata, local)`, reasoning: true, input: ['text'], contextWindow: target.context, maxTokens: outputCap(target.context) }],
      },
    },
  };
  const settings = { defaultProvider: 'strata', defaultModel: target.model };
  writeFileSync(path.join(dest, 'models.json'), JSON.stringify(models, null, 2) + '\n', { mode: 0o600 });
  writeFileSync(path.join(dest, 'settings.json'), JSON.stringify(settings, null, 2) + '\n', { mode: 0o600 });
  chmodSync(path.join(dest, 'models.json'), 0o600);
  chmodSync(path.join(dest, 'settings.json'), 0o600);
  return dest;
}

function dataDirOf(setup: unknown): string | undefined {
  if (!setup || typeof setup !== 'object') return;
  const dir = (setup as { dataDir?: unknown }).dataDir;
  return typeof dir === 'string' && dir ? dir : undefined;
}

/** Drop flags in place: the manager spawns the same array launch returned. */
function dropFlag(args: string[], names: string[]): void {
  const kept: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (names.includes(arg)) {
      if (args[i + 1] !== undefined && !args[i + 1].startsWith('-')) i++;
      continue;
    }
    if (names.some((name) => arg.startsWith(`${name}=`))) continue;
    kept.push(arg);
  }
  args.splice(0, args.length, ...kept);
}

function applyHarness(id: StrataHarness, input: LaunchInput<unknown, unknown>, plan: LaunchPlan, env: Record<string, string>, target: StrataTarget): void {
  env.STRATA_API_KEY = target.key;
  if (id === 'claude') {
    Object.assign(env, claudeStrataEnv(target));
    delete env.ANTHROPIC_API_KEY;
    delete env.CLAUDE_CODE_OAUTH_TOKEN;
    return;
  }
  if (id === 'codex') {
    const picked = input.h.info.model;
    plan.args.push(...codexStrataArgs(target, picked || target.model));
    return;
  }
  if (id === 'opencode') {
    env.OPENCODE_CONFIG_CONTENT = mergeOpenCodeStrata(env.OPENCODE_CONFIG_CONTENT, target);
    if (!input.resumeSessionId) {
      dropFlag(plan.args, ['--model', '-m']);
      plan.args.push('--model', `strata/${target.model}`);
      env.AGENT_OFFICE_MODEL = `strata/${target.model}`;
    }
    return;
  }
  const dataDir = dataDirOf(input.setup);
  if (!dataDir) throw new Error('Strata could not prepare Pi on this floor.');
  env.PI_CODING_AGENT_DIR = writePiStrataAgent(dataDir, target);
  env.PI_SKIP_VERSION_CHECK = '1';
  if (!input.h.info.model) {
    dropFlag(plan.args, ['--model', '--provider']);
    plan.args.push('--provider', 'strata', '--model', target.model);
  }
}

function isHarness(id: AgentProvider): id is StrataHarness {
  return (STRATA_HARNESSES as readonly string[]).includes(id);
}

/**
 * Point a compatible harness at Strata when the office was started with --strata. Other harnesses
 * are unchanged. The probe and any config write happen in finishEnv, which can fail the start
 * with a message the desk shows.
 */
export function withStrata(adapter: SomeAdapter): SomeAdapter {
  const launch = adapter.launch.bind(adapter);
  return {
    ...adapter,
    scrubEnv: [...(adapter.scrubEnv ?? []), 'STRATA_API_KEY', 'STRATA_URL'],
    get signIn() {
      if (adapter.id === 'claude' && strataRequested()) return undefined;
      return adapter.signIn;
    },
    launch(input: LaunchInput<unknown, unknown>): LaunchPlan {
      const plan = launch(input);
      if (!strataRequested() || !isHarness(adapter.id)) return plan;
      const previous = plan.finishEnv;
      return {
        ...plan,
        finishEnv(env) {
          previous?.(env);
          applyHarness(adapter.id as StrataHarness, input, plan, env, probeStrata());
        },
      };
    },
  };
}
