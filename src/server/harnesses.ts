// Each agent harness's own command and extra args, so combining harnesses doesn't mean restarting
// the office with a different --agent. Kept in .agent-office/harnesses.json; --agent and --agent-args
// still seed the harness the office was started with until someone overrides that one.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { AGENT_PROVIDERS, PROVIDER_META, isAgentProvider, type AgentProvider } from '../shared/providers.js';
import type { HarnessInfo, HarnessesState } from '../shared/protocol.js';
import { configuredProvider, providerCommand } from './agents.js';
import { resolveCommand } from './workers/process.js';
import type { HarnessLaunch } from './workers/launch.js';

const COMMAND_MAX = 512;
const ARG_MAX = 200;
const ARGS_MAX = 24;

/** Saved override for one harness. Missing fields fall back to --agent / --agent-args or the harness's own executable. */
interface Saved {
  command?: string;
  args?: string[];
  by: string;
  at: number;
}

function splitArgs(s: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

/** A command the office will spawn: a path or executable name, never a flag. A string is why it can't. */
export function readHarnessCommand(value: unknown): string | undefined | { error: string } {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') return { error: 'A harness command is a path or executable name' };
  const command = value.trim();
  if (!command) return undefined;
  if (command.length > COMMAND_MAX) return { error: `A harness command can be ${COMMAND_MAX} characters at most` };
  if (/[\p{Cc}\p{Cf}]/u.test(command) || command.startsWith('-')) return { error: 'A harness command can’t start with - or contain control characters' };
  return command;
}

/** Extra args from a string or a saved list. A string is why they can't. */
export function readHarnessArgs(value: unknown): string[] | undefined | { error: string } {
  if (value === undefined || value === null) return undefined;
  const args = Array.isArray(value) ? value : typeof value === 'string' ? splitArgs(value) : null;
  if (!args) return { error: 'Extra args are a string, like --model opus' };
  if (args.length > ARGS_MAX) return { error: `A harness can take ${ARGS_MAX} extra args at most` };
  const out: string[] = [];
  for (const arg of args) {
    if (typeof arg !== 'string' || !arg || arg.length > ARG_MAX || /[\p{Cc}\p{Cf}]/u.test(arg)) return { error: 'Each extra arg is a short word without control characters' };
    out.push(arg);
  }
  return out.length ? out : undefined;
}

function sameArgs(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** What each harness runs as, and the extra args it gets, for the whole office. */
export class HarnessSetup implements HarnessLaunch {
  private saved: Partial<Record<AgentProvider, Saved>> = {};
  private found: Partial<Record<AgentProvider, { installed: boolean; path?: string }>> = {};
  private ready = false;
  private looking: Promise<void> | undefined;
  private readonly file: string;
  readonly configured: AgentProvider;
  readonly list: AgentProvider[];

  constructor(
    dataDir: string,
    private agentCmd: string,
    private agentArgs: string[],
    private onState: (state: HarnessesState) => void,
  ) {
    this.configured = configuredProvider(agentCmd);
    this.list = AGENT_PROVIDERS.filter((p) => p !== 'custom' || this.configured === 'custom');
    this.file = path.join(dataDir, 'harnesses.json');
    this.restore();
  }

  command(provider: AgentProvider): string {
    const over = this.saved[provider]?.command;
    if (over) return over;
    if (provider === 'custom') return this.agentCmd;
    return providerCommand(provider, this.agentCmd);
  }

  args(provider: AgentProvider): readonly string[] {
    return this.saved[provider]?.args ?? (provider === this.configured ? this.agentArgs : []);
  }

  state(): HarnessesState {
    return {
      ready: this.ready,
      items: this.list.map((provider) => {
        const saved = this.saved[provider];
        const found = this.found[provider];
        const info: HarnessInfo = {
          provider,
          command: this.command(provider),
          args: [...this.args(provider)],
          ...(found ? { installed: found.installed, ...(found.path ? { path: found.path } : {}) } : {}),
          ...(saved ? { by: saved.by, at: saved.at } : {}),
        };
        return info;
      }),
    };
  }

  /** Looks for each harness's executable without holding up the office start. */
  look(): Promise<void> {
    this.looking ??= this.probe().finally(() => {
      this.looking = undefined;
    });
    return this.looking;
  }

  /** Override one harness. `command`/`args` null clears that field. Returns why it can't, if it can't. */
  set(provider: unknown, command: unknown, args: unknown, by: string): string | undefined {
    if (!isAgentProvider(provider) || !this.list.includes(provider)) return 'Unknown agent provider';
    if (provider === 'custom' && this.configured !== 'custom') return 'Custom is not the configured agent provider';
    const nextCommand = command === undefined ? this.saved[provider]?.command : readHarnessCommand(command);
    if (nextCommand && typeof nextCommand === 'object') return nextCommand.error;
    const nextArgs = args === undefined ? this.saved[provider]?.args : readHarnessArgs(args);
    if (nextArgs && typeof nextArgs === 'object' && !Array.isArray(nextArgs)) return nextArgs.error;
    const fallbackCmd = provider === 'custom' ? this.agentCmd : providerCommand(provider, this.agentCmd);
    const keepCmd = typeof nextCommand === 'string' && nextCommand !== fallbackCmd ? nextCommand : undefined;
    const fallbackArgs = provider === this.configured ? this.agentArgs : [];
    const keepArgs = Array.isArray(nextArgs) && !sameArgs(nextArgs, fallbackArgs) ? nextArgs : undefined;
    if (!keepCmd && !keepArgs) delete this.saved[provider];
    else this.saved[provider] = { ...(keepCmd ? { command: keepCmd } : {}), ...(keepArgs ? { args: keepArgs } : {}), by, at: Date.now() };
    this.persist();
    delete this.found[provider];
    this.ready = false;
    this.changed();
    void this.look();
    return undefined;
  }

  private async probe() {
    for (const provider of this.list) {
      const found = resolveCommand(this.command(provider));
      this.found[provider] = found ? { installed: true, path: found } : { installed: false };
    }
    this.ready = true;
    this.changed();
  }

  private changed() {
    this.onState(this.state());
  }

  private persist() {
    try {
      writeFileSync(this.file, JSON.stringify(this.saved, null, 2), { mode: 0o600 });
    } catch {
      // disk issues shouldn't take the office down
    }
  }

  private restore() {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch {
      return;
    }
    if (!raw || typeof raw !== 'object') return;
    for (const [id, v] of Object.entries(raw as Record<string, Saved>)) {
      if (!isAgentProvider(id) || !this.list.includes(id) || !v || typeof v !== 'object') continue;
      const command = typeof v.command === 'string' ? readHarnessCommand(v.command) : undefined;
      const args = v.args !== undefined ? readHarnessArgs(v.args) : undefined;
      if (command && typeof command === 'object') continue;
      if (args && typeof args === 'object' && !Array.isArray(args)) continue;
      if (typeof command !== 'string' && !Array.isArray(args)) continue;
      this.saved[id] = {
        ...(typeof command === 'string' ? { command } : {}),
        ...(Array.isArray(args) ? { args } : {}),
        by: typeof v.by === 'string' ? v.by : 'someone',
        at: typeof v.at === 'number' ? v.at : 0,
      };
    }
  }
}
