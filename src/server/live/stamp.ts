import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * A short hash of the built page. Vite puts content hashes in the script tags, so a new client
 * bundle changes this and the open page knows to load it.
 */
export function clientStamp(publicDir: string): string {
  const file = path.join(publicDir, 'index.html');
  if (!existsSync(file)) return '';
  return createHash('sha1').update(readFileSync(file)).digest('hex').slice(0, 12);
}

