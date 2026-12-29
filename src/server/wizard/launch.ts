// Start, stop and restart the office from the wizard. Restart is SIGTERM, the same signal a
// plain `kill` or systemd uses: workers keep running in their terminal host for the next office.
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { OFFICE_FLAGS } from './catalog.js';
import { pidPath, readStore, type WizardStore } from './store.js';

export interface OfficeStatus {
  running: boolean;
  pid?: number;
  port: number;
  host: string;
  url: string;
}

let child: ChildProcess | undefined;

function officePort(store: WizardStore = readStore()): number {
  const n = Number(store.settings.port || process.env.PORT || 4600);
  return Number.isInteger(n) && n > 0 ? n : 4600;
}

function officeHost(store: WizardStore = readStore()): string {
  return store.settings.host || '127.0.0.1';
}

function healthUrl(store: WizardStore = readStore()): string {
  const tls = !!(store.settings.selfSigned || (store.settings.tlsCert && store.settings.tlsKey));
  const host = officeHost(store);
  const loopback = host === '0.0.0.0' || host === '::' || host === 'localhost' || host === '::1' || host.startsWith('127.');
  return `${tls ? 'https' : 'http'}://${loopback ? '127.0.0.1' : host}:${officePort(store)}/api/health`;
}

/** Argv for `agent-office`, secrets left off so they never land in a process list. */
export function launchArgv(store: WizardStore = readStore()): string[] {
  const s = store.settings;
  const args: string[] = [];
  if (s.project) args.push(s.project);
  for (const flag of OFFICE_FLAGS) {
    if (flag.kind === 'secret') continue;
    const value = s[flag.key as keyof typeof s];
    if (flag.kind === 'flag') {
      if (value) args.push(flag.flag);
    } else if (typeof value === 'string' && value) {
      args.push(flag.flag, value);
    }
  }
  if (!args.includes('--no-open')) args.push('--no-open');
  return args;
}

export function launchEnv(store: WizardStore = readStore(), base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  for (const [key, value] of Object.entries(store.secrets)) if (value) env[key] = value;
  return env;
}

function cliEntry(): { cmd: string; args: string[] } {
  const self = process.argv[1] ? path.resolve(process.argv[1]) : '';
  if (self.endsWith(`${path.sep}cli.ts`)) return { cmd: process.execPath, args: ['--import', 'tsx', self] };
  if (self.endsWith(`${path.sep}cli.js`)) return { cmd: process.execPath, args: [self] };
  return { cmd: process.execPath, args: [self || path.join(process.cwd(), 'bin', 'agent-office.js')] };
}

function readPid(): number | undefined {
  try {
    const n = Number(readFileSync(pidPath(), 'utf8'));
    return Number.isInteger(n) && n > 1 ? n : undefined;
  } catch {
    return undefined;
  }
}

function writePid(pid: number) {
  writeFileSync(pidPath(), String(pid), { mode: 0o600 });
}

function clearPid() {
  try {
    unlinkSync(pidPath());
  } catch {
    // already gone
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function portOpen(port: number, host: string): Promise<boolean> {
  const target = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  return new Promise((resolve) => {
    const sock = net.connect({ host: target, port });
    const done = (up: boolean) => {
      sock.destroy();
      resolve(up);
    };
    sock.setTimeout(600, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
}

async function healthy(store: WizardStore): Promise<boolean> {
  try {
    const res = await fetch(healthUrl(store), { signal: AbortSignal.timeout(800) });
    return res.ok;
  } catch {
    return portOpen(officePort(store), officeHost(store));
  }
}

export async function officeStatus(): Promise<OfficeStatus> {
  const store = readStore();
  const port = officePort(store);
  const host = officeHost(store);
  const pid = child?.pid ?? readPid();
  const running = (pid !== undefined && alive(pid)) || (await healthy(store));
  const scheme = store.settings.selfSigned || (store.settings.tlsCert && store.settings.tlsKey) ? 'https' : 'http';
  const shown = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
  return { running, pid: running ? pid : undefined, port, host, url: `${scheme}://${shown === '127.0.0.1' ? 'localhost' : shown}:${port}` };
}

async function waitUntil(pred: () => Promise<boolean>, tries: number, ms: number): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (await pred()) return true;
    await new Promise((r) => setTimeout(r, ms));
  }
  return pred();
}

export async function startOffice(): Promise<OfficeStatus> {
  const store = readStore();
  const status = await officeStatus();
  if (status.running) return status;
  const entry = cliEntry();
  const started = spawn(entry.cmd, [...entry.args, ...launchArgv(store)], {
    cwd: store.settings.project || process.cwd(),
    env: launchEnv(store),
    stdio: 'ignore',
    detached: true,
  });
  started.unref();
  child = started;
  if (started.pid) writePid(started.pid);
  const up = await waitUntil(() => healthy(store), 80, 150);
  if (!up) throw new Error(`the office didn't open on port ${officePort(store)}`);
  return officeStatus();
}

async function signalOffice(signal: NodeJS.Signals): Promise<void> {
  const pid = child?.pid ?? readPid();
  if (pid && alive(pid)) {
    try {
      process.kill(pid, signal);
    } catch {
      // already gone
    }
  }
  const store = readStore();
  await waitUntil(async () => !(await healthy(store)), 40, 150);
  if (pid && alive(pid)) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // gone
    }
  }
  child = undefined;
  clearPid();
}

/** Close the office the way Ctrl+C does: workers stop too. */
export async function stopOffice(): Promise<OfficeStatus> {
  await signalOffice('SIGINT');
  return officeStatus();
}

/** Restart the way SIGTERM does: workers keep running for the next office. */
export async function restartOffice(): Promise<OfficeStatus> {
  const status = await officeStatus();
  if (status.running) await signalOffice('SIGTERM');
  return startOffice();
}
