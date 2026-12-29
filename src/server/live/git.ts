import { execFile } from 'node:child_process';

export interface CheckoutState {
  branch: string;
  clean: boolean;
  head: string;
  upstream: string;
  behind: boolean;
  ahead: boolean;
}

export interface ApplyResult {
  updated: boolean;
  files: string[];
  reason?: string;
}

function git(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, encoding: 'utf8', timeout: 60_000 }, (err, out, errOut) => {
      if (err) reject(new Error((errOut || out || err.message).trim()));
      else resolve(out.trim());
    });
  });
}

async function gitOk(cwd: string, args: string[]): Promise<string | undefined> {
  try {
    return await git(cwd, args);
  } catch {
    return undefined;
  }
}

/** Branch, cleanliness, and how this checkout sits against origin/main. Does not fetch. */
export async function inspectCheckout(dir: string): Promise<CheckoutState> {
  const branch = (await gitOk(dir, ['rev-parse', '--abbrev-ref', 'HEAD'])) ?? '';
  const head = (await gitOk(dir, ['rev-parse', 'HEAD'])) ?? '';
  const upstream = (await gitOk(dir, ['rev-parse', 'origin/main'])) ?? '';
  const porcelain = (await gitOk(dir, ['status', '--porcelain'])) ?? 'dirty';
  const behindN = upstream ? Number(await gitOk(dir, ['rev-list', '--count', 'HEAD..origin/main'])) || 0 : 0;
  const aheadN = upstream ? Number(await gitOk(dir, ['rev-list', '--count', 'origin/main..HEAD'])) || 0 : 0;
  return { branch, clean: porcelain === '', head, upstream, behind: behindN > 0, ahead: aheadN > 0 };
}

/**
 * Fast-forwards a clean `main` checkout to origin/main. Leaves dirty trees, feature branches and
 * local commits alone, so a live office never throws away work that isn't on GitHub yet.
 */
export async function applyMain(dir: string): Promise<ApplyResult> {
  try {
    await git(dir, ['fetch', '--quiet', 'origin', 'main']);
  } catch (err) {
    return { updated: false, files: [], reason: `Couldn't fetch origin/main: ${(err as Error).message}` };
  }
  const state = await inspectCheckout(dir);
  if (state.branch !== 'main') return { updated: false, files: [], reason: `This checkout is on ${state.branch || 'a detached HEAD'}, not main` };
  if (!state.clean) return { updated: false, files: [], reason: 'This checkout has uncommitted changes, so it stays where it is' };
  if (state.ahead) return { updated: false, files: [], reason: 'This checkout has local commits that origin/main does not' };
  if (!state.behind) return { updated: false, files: [] };
  const before = state.head;
  try {
    await git(dir, ['merge', '--ff-only', '--quiet', 'origin/main']);
  } catch (err) {
    return { updated: false, files: [], reason: `Couldn't fast-forward to origin/main: ${(err as Error).message}` };
  }
  const files = ((await gitOk(dir, ['diff', '--name-only', before, 'HEAD'])) ?? '').split('\n').filter(Boolean);
  return { updated: true, files };
}
