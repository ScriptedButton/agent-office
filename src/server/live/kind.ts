/** What a set of changed paths needs before the running office shows them. */
export interface ReloadKind {
  /** Rebuild the client bundle; the open page reloads itself. */
  client: boolean;
  /** Restart the server process in place, on the same port. */
  server: boolean;
  /** Install packages first (package.json or the lockfile changed). */
  install: boolean;
}

const CLIENT = /^(src\/client\/|vite\.config\.ts$|tsconfig\.client\.json$|tsconfig\.base\.json$)/;
const SERVER = /^(src\/server\/|bin\/|tsconfig\.server\.json$|tsconfig\.base\.json$)/;
const SHARED = /^src\/shared\//;
const INSTALL = /^(package\.json|package-lock\.json|pnpm-lock\.yaml)$/;

/** Which parts of a merge (or a local edit) the live office has to pick up. */
export function reloadKind(files: readonly string[]): ReloadKind {
  const kind: ReloadKind = { client: false, server: false, install: false };
  for (const raw of files) {
    const file = raw.replace(/\\/g, '/');
    if (INSTALL.test(file)) {
      kind.install = true;
      kind.client = true;
      kind.server = true;
    } else if (SHARED.test(file) || file === 'tsconfig.base.json') {
      kind.client = true;
      kind.server = true;
    } else {
      if (CLIENT.test(file)) kind.client = true;
      if (SERVER.test(file)) kind.server = true;
    }
  }
  return kind;
}
