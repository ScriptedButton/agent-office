// The live development office: one process on the usual port that follows origin/main.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, watch, type FSWatcher } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyMain } from './git.js';
import { reloadKind, type ReloadKind } from './kind.js';

const FETCH_EVERY_MS = 8_000;
const RESTART_WAIT_MS = 400;

function findAppDir(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++, dir = path.dirname(dir)) {
    try {
      if (existsSync(path.join(dir, 'package.json'))) return dir;
    } catch {
      // keep looking
    }
  }
  return process.cwd();
}

function run(cmd: string, args: string[], cwd: string, timeout = 15 * 60_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: 'inherit' });
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${cmd} ${args.join(' ')} timed out`));
    }, timeout);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(' ')} exited ${code}`));
    });
  });
}

function bin(app: string, name: string): string {
  const local = path.join(app, 'node_modules', '.bin', name);
  return existsSync(local) ? local : name;
}

async function isOfficeCheckout(dir: string): Promise<boolean> {
  try {
    const pkg = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8')) as { name?: string };
    return pkg.name === 'agent-office' && existsSync(path.join(dir, '.git'));
  } catch {
    return false;
  }
}

function officeArgs(argv: string[], restart: boolean): string[] {
  const args = [...argv];
  if (restart && !args.includes('--no-open')) args.push('--no-open');
  return args;
}

function portOf(argv: string[]): number {
  const i = argv.findIndex((a) => a === '--port' || a === '-p');
  if (i >= 0 && argv[i + 1]) return Number(argv[i + 1]) || 4600;
  return Number(process.env.PORT) || 4600;
}

async function waitForHealth(port: number, tries = 80): Promise<void> {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`the office didn't open on port ${port}`);
}

/** Starts the development office and keeps it on origin/main, on one port. */
export async function liveCommand(argv: string[]): Promise<number> {
  const app = findAppDir();
  if (!(await isOfficeCheckout(app))) {
    console.error('agent-office live: run this from a git clone of agent-office, on main.');
    return 1;
  }
  if (!existsSync(path.join(app, 'src/server/cli.ts'))) {
    console.error('agent-office live: this install has no source to run. Clone the repo and try again.');
    return 1;
  }

  const port = portOf(argv);
  let child: ChildProcess | undefined;
  let closing = false;
  let stoppingChild = false;
  let busy = false;
  let ignoreWatchUntil = 0;
  const watchers: FSWatcher[] = [];

  const log = (line: string) => console.log(`  ${line}`);

  const stopChild = () =>
    new Promise<void>((resolve) => {
      if (!child || child.exitCode !== null) return resolve();
      const current = child;
      stoppingChild = true;
      const done = () => resolve();
      current.once('exit', done);
      current.kill('SIGTERM');
      setTimeout(() => {
        if (current.exitCode === null) current.kill('SIGKILL');
      }, 4000);
    });

  const startChild = async (restart: boolean) => {
    const cli = path.join(app, 'src/server/cli.ts');
    const started = spawn(process.execPath, ['--import', 'tsx', cli, ...officeArgs(argv, restart)], {
      cwd: app,
      stdio: 'inherit',
      env: { ...process.env, AGENT_OFFICE_LIVE: '1' },
    });
    child = started;
    started.on('exit', (code, signal) => {
      // The office handles SIGTERM and exits 0 so workers stay up. That is a restart, not a crash.
      if (closing || stoppingChild || child !== started) return;
      if (signal === 'SIGTERM') return;
      console.error(`agent-office live: the office exited (${code ?? signal}).`);
      process.exit(code ?? 1);
    });
    await waitForHealth(port);
    stoppingChild = false;
  };

  const rebuildClient = async () => {
    log('Rebuilding the client…');
    // Keep the previous files until the new ones are written, so an open page can still load mid-rebuild.
    await run(bin(app, 'vite'), ['build', '--emptyOutDir', 'false'], app);
  };

  const install = async () => {
    log('Installing packages…');
    await run('npm', ['install', '--no-audit', '--no-fund'], app);
  };

  const applyKind = async (kind: ReloadKind, why: string, held = false) => {
    if (!kind.client && !kind.server && !kind.install) {
      log(`${why}: nothing the office runs changed.`);
      return;
    }
    if (closing || (!held && busy)) return;
    if (!held) busy = true;
    try {
      log(why);
      if (kind.install) await install();
      if (kind.client) await rebuildClient();
      if (kind.server) {
        log(`Restarting the server on port ${port}…`);
        await stopChild();
        await new Promise((r) => setTimeout(r, RESTART_WAIT_MS));
        await startChild(true);
      } else if (kind.client) {
        log('Client updated. The open page will reload.');
      }
    } catch (err) {
      console.error(`agent-office live: ${(err as Error).message}`);
    } finally {
      if (!held) busy = false;
    }
  };

  const pullMain = async () => {
    if (busy || closing) return;
    busy = true;
    try {
      const applied = await applyMain(app);
      if (applied.reason) log(applied.reason);
      if (!applied.updated) return;
      ignoreWatchUntil = Date.now() + 3_000;
      const kind = reloadKind(applied.files);
      await applyKind(kind, `origin/main moved (${applied.files.length} file${applied.files.length === 1 ? '' : 's'}).`, true);
      ignoreWatchUntil = Date.now() + 3_000;
    } catch (err) {
      console.error(`agent-office live: ${(err as Error).message}`);
    } finally {
      busy = false;
    }
  };

  let serverTimer: NodeJS.Timeout | undefined;
  let clientTimer: NodeJS.Timeout | undefined;
  const onServerEdit = () => {
    if (closing || Date.now() < ignoreWatchUntil) return;
    clearTimeout(serverTimer);
    serverTimer = setTimeout(() => {
      void applyKind({ client: false, server: true, install: false }, 'Server files changed.');
    }, 400);
  };
  const onClientEdit = () => {
    if (closing || Date.now() < ignoreWatchUntil) return;
    clearTimeout(clientTimer);
    clientTimer = setTimeout(() => {
      void applyKind({ client: true, server: false, install: false }, 'Client files changed.');
    }, 400);
  };

  const shutdown = async () => {
    if (closing) return;
    closing = true;
    clearInterval(fetchTimer);
    clearTimeout(serverTimer);
    clearTimeout(clientTimer);
    for (const w of watchers) w.close();
    await stopChild();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  if (!existsSync(path.join(app, 'dist/public/index.html'))) await rebuildClient();

  for (const dir of ['src/server', 'src/shared']) {
    const full = path.join(app, dir);
    if (!existsSync(full)) continue;
    watchers.push(watch(full, { recursive: true }, onServerEdit));
  }
  for (const dir of ['src/client', 'src/shared']) {
    const full = path.join(app, dir);
    if (!existsSync(full)) continue;
    watchers.push(watch(full, { recursive: true }, onClientEdit));
  }
  if (existsSync(path.join(app, 'vite.config.ts'))) {
    watchers.push(watch(path.join(app, 'vite.config.ts'), onClientEdit));
  }

  log(`Live office on port ${port}. Merged pull requests on main reload it; leave this running.`);
  await startChild(false);
  await pullMain();
  const fetchTimer = setInterval(() => void pullMain(), FETCH_EVERY_MS);

  await new Promise(() => {});
  return 0;
}
