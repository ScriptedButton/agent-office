// Docker on the office's machine: list what's there, start and stop it, and keep the Docker window
// up to date while someone has it open. Talks to the `docker` CLI already on the machine; nothing
// extra to install. Names from a browser are checked before they go on a command line.

import { execFile } from 'node:child_process';
import type { DockerOp, DockerState } from '../shared/protocol.js';
import { dockerError, dockerImageRef, dockerName, parseContainers, parseDisk, parseImages, parseNetworks, parseStacks, parseVolumes } from './docker/parse.js';

const POLL_MS = 4_000;
const LOG_LINES = 200;
const QUICK_MS = 12_000;
const PULL_MS = 120_000;

export interface DockerRun {
  code: number;
  stdout: string;
  stderr: string;
  missing: boolean;
}

export type DockerExec = (args: string[], timeoutMs: number) => Promise<DockerRun>;

/** Runs `docker` with these arguments. Never through a shell. */
export function dockerExec(bin = 'docker'): DockerExec {
  return (args, timeoutMs) =>
    new Promise((resolve) => {
      execFile(bin, args, { encoding: 'utf8', timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
        const missing = !!err && (err as NodeJS.ErrnoException).code === 'ENOENT';
        const code = missing ? 127 : err && typeof (err as { code?: unknown }).code === 'number' ? ((err as { code: number }).code) : err ? 1 : 0;
        resolve({ code, stdout: stdout ?? '', stderr: stderr ?? (err && !missing ? String(err.message ?? err) : ''), missing });
      });
    });
}

const empty = (error: string): DockerState => ({
  ok: false,
  error,
  compose: false,
  containers: [],
  images: [],
  volumes: [],
  networks: [],
  stacks: [],
  at: Date.now(),
});

/**
 * Docker on this machine. Snapshots go to whoever is watching (the Docker window), every few
 * seconds while anyone is, and not at all when nobody is.
 */
export class Docker {
  private last: DockerState = empty('Looking for Docker…');
  private watchers = new Set<string>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private scanning = false;
  private scanningDone: Promise<void> = Promise.resolve();
  private stacks = new Map<string, string>();

  constructor(
    private onChange: (state: DockerState) => void,
    private exec: DockerExec = dockerExec(),
  ) {}

  state(): DockerState {
    return this.last;
  }

  /** `id` has the Docker window open. */
  watch(id: string) {
    this.watchers.add(id);
    this.start();
  }

  isWatching(id: string) {
    return this.watchers.has(id);
  }

  unwatch(id: string) {
    this.watchers.delete(id);
    if (!this.watchers.size) this.stop();
  }

  watching(): boolean {
    return this.watchers.size > 0;
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Reads Docker now and tells the watchers, if the snapshot changed. */
  async refresh(): Promise<DockerState> {
    if (this.scanning) {
      await this.scanningDone;
      return this.last;
    }
    this.scanning = true;
    let done: () => void = () => {};
    this.scanningDone = new Promise((resolve) => (done = resolve));
    try {
      const next = await this.snapshot();
      const changed = JSON.stringify({ ...next, at: 0 }) !== JSON.stringify({ ...this.last, at: 0 });
      this.last = next;
      if (changed) this.onChange(next);
      return next;
    } finally {
      this.scanning = false;
      done();
    }
  }

  /** The last lines of a container's log. */
  async logs(id: unknown): Promise<{ id: string; text: string; error?: string }> {
    const name = dockerName(id);
    if (!name) return { id: '', text: '', error: 'That isn’t a container name.' };
    const r = await this.exec(['logs', '--tail', String(LOG_LINES), '--timestamps', name], QUICK_MS);
    if (r.code !== 0) return { id: name, text: '', error: dockerError(r.stderr || r.stdout, r.missing) };
    const text = (r.stdout + (r.stderr && r.stdout ? `\n${r.stderr}` : r.stderr)).slice(-80_000);
    return { id: name, text: text || '(no output)' };
  }

  /**
   * Does `op`. Returns why it didn't, or undefined when it did. Refreshes the snapshot after.
   */
  async act(op: DockerOp, id?: unknown, ref?: unknown): Promise<string | undefined> {
    const run = (args: string[], ms = QUICK_MS) => this.exec(args, ms);
    const fail = (r: DockerRun) => (r.code === 0 ? undefined : dockerError(r.stderr || r.stdout, r.missing));
    let err: string | undefined;
    switch (op) {
      case 'container.start':
      case 'container.stop':
      case 'container.restart':
      case 'container.pause':
      case 'container.unpause': {
        const name = dockerName(id);
        if (!name) return 'That isn’t a container name.';
        err = fail(await run([op.slice('container.'.length), name]));
        break;
      }
      case 'container.rm': {
        const name = dockerName(id);
        if (!name) return 'That isn’t a container name.';
        err = fail(await run(['rm', '-f', name]));
        break;
      }
      case 'image.pull': {
        const image = dockerImageRef(ref);
        if (!image) return 'That isn’t an image name.';
        err = fail(await run(['pull', image], PULL_MS));
        break;
      }
      case 'image.rm': {
        const image = dockerImageRef(id) ?? dockerName(id);
        if (!image) return 'That isn’t an image.';
        err = fail(await run(['rmi', image]));
        break;
      }
      case 'volume.rm': {
        const name = dockerName(id);
        if (!name) return 'That isn’t a volume name.';
        err = fail(await run(['volume', 'rm', name]));
        break;
      }
      case 'stack.up':
      case 'stack.down':
      case 'stack.restart': {
        const name = dockerName(id);
        if (!name) return 'That isn’t a Compose project name.';
        const files = this.stacks.get(name);
        if (!files) return 'That Compose project isn’t on the office’s machine any more.';
        const fileArgs = files.split(',').flatMap((f) => f.trim() ? ['-f', f.trim()] : []);
        if (!fileArgs.length) return 'That Compose project has no compose file the office can see.';
        const verb = op === 'stack.up' ? ['up', '-d'] : op === 'stack.down' ? ['down'] : ['restart'];
        err = fail(await run(['compose', '-p', name, ...fileArgs, ...verb], op === 'stack.up' ? PULL_MS : QUICK_MS));
        break;
      }
      case 'system.prune':
        err = fail(await run(['system', 'prune', '-f'], PULL_MS));
        break;
    }
    await this.refresh();
    return err;
  }

  private start() {
    if (this.timer) return;
    this.timer = setInterval(() => void this.refresh(), POLL_MS);
    this.timer.unref?.();
  }

  private async snapshot(): Promise<DockerState> {
    const ver = await this.exec(['version', '--format', '{{.Server.Version}}'], QUICK_MS);
    if (ver.code !== 0 || !ver.stdout.trim()) return empty(dockerError(ver.stderr || ver.stdout, ver.missing));
    const [ps, images, volumes, networks, composeVer, stacks, df] = await Promise.all([
      this.exec(['ps', '-a', '--format', '{{json .}}'], QUICK_MS),
      this.exec(['images', '--format', '{{json .}}'], QUICK_MS),
      this.exec(['volume', 'ls', '--format', '{{json .}}'], QUICK_MS),
      this.exec(['network', 'ls', '--format', '{{json .}}'], QUICK_MS),
      this.exec(['compose', 'version'], QUICK_MS),
      this.exec(['compose', 'ls', '-a', '--format', 'json'], QUICK_MS),
      this.exec(['system', 'df', '--format', 'json'], QUICK_MS),
    ]);
    const compose = composeVer.code === 0;
    const stackRows = compose && stacks.code === 0 ? parseStacks(stacks.stdout) : [];
    this.stacks = new Map(stackRows.map((s) => [s.name, s.files]));
    return {
      ok: true,
      version: ver.stdout.trim(),
      compose,
      disk: df.code === 0 ? parseDisk(df.stdout) : undefined,
      containers: ps.code === 0 ? parseContainers(ps.stdout) : [],
      images: images.code === 0 ? parseImages(images.stdout) : [],
      volumes: volumes.code === 0 ? parseVolumes(volumes.stdout) : [],
      networks: networks.code === 0 ? parseNetworks(networks.stdout) : [],
      stacks: stackRows,
      at: Date.now(),
    };
  }
}
