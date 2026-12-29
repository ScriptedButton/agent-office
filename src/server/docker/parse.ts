// Turning Docker CLI JSON into the office's Docker window state, and checking names the window sends.

import type { DockerContainer, DockerDisk, DockerImage, DockerNetwork, DockerStack, DockerVolume } from '../../shared/protocol.js';

/** Container, volume, network and Compose names Docker itself allows. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
/** Image ids (sha256:… or a short hex id) and repository:tag, including a registry host. */
const IMAGE = /^(?:[A-Za-z0-9][A-Za-z0-9._:/-]*(?::[A-Za-z0-9_][A-Za-z0-9._-]*)?(?:@sha256:[A-Fa-f0-9]{64})?)$/;

/** A container, volume, network or Compose name, or a container/image id. Rejects flags and paths. */
export function dockerName(v: unknown, max = 128): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  if (!s || s.length > max || s.startsWith('-') || s.includes('..') || s.includes('/') || s.includes('\\')) return undefined;
  if (NAME.test(s) || /^[A-Fa-f0-9]{12,64}$/.test(s) || /^sha256:[A-Fa-f0-9]{64}$/.test(s)) return s;
  return undefined;
}

/** An image to pull or remove: `nginx`, `nginx:alpine`, `ghcr.io/org/app:1`, or an id. */
export function dockerImageRef(v: unknown, max = 256): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  if (!s || s.length > max || s.startsWith('-') || s.includes('..') || s.includes('\\') || /\s/.test(s)) return undefined;
  return IMAGE.test(s) || dockerName(s) ? s : undefined;
}

/** One JSON value per line, as `docker … --format '{{json .}}'` prints. Skips blank and broken lines. */
export function jsonLines(text: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try {
      const v = JSON.parse(t) as unknown;
      if (v && typeof v === 'object' && !Array.isArray(v)) out.push(v as Record<string, unknown>);
    } catch {
      // A warning Docker mixed in, or a truncated line.
    }
  }
  return out;
}

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function parseContainers(text: string): DockerContainer[] {
  return jsonLines(text).map((r) => ({
    id: str(r.ID).slice(0, 64),
    name: str(r.Names).split(',')[0]?.replace(/^\//, '') || str(r.ID).slice(0, 12),
    image: str(r.Image),
    state: str(r.State).toLowerCase() || 'unknown',
    status: str(r.Status),
    ports: str(r.Ports),
    created: str(r.CreatedAt) || str(r.RunningFor),
  }));
}

export function parseImages(text: string): DockerImage[] {
  return jsonLines(text).map((r) => ({
    id: str(r.ID).replace(/^sha256:/, '').slice(0, 64),
    repo: str(r.Repository) || '<none>',
    tag: str(r.Tag) || '<none>',
    size: str(r.Size),
    created: str(r.CreatedSince) || str(r.CreatedAt),
  }));
}

export function parseVolumes(text: string): DockerVolume[] {
  return jsonLines(text).map((r) => ({
    name: str(r.Name),
    driver: str(r.Driver),
    mount: str(r.Mountpoint),
  }));
}

export function parseNetworks(text: string): DockerNetwork[] {
  return jsonLines(text).map((r) => ({
    id: str(r.ID).slice(0, 64),
    name: str(r.Name),
    driver: str(r.Driver),
    scope: str(r.Scope),
  }));
}

/** `docker compose ls --format json` is a JSON array, not one object per line. */
export function parseStacks(text: string): DockerStack[] {
  const t = text.trim();
  if (!t) return [];
  try {
    const v = JSON.parse(t) as unknown;
    const rows = Array.isArray(v) ? v : jsonLines(text);
    return rows
      .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && !Array.isArray(r))
      .map((r) => ({
        name: str(r.Name),
        status: str(r.Status),
        files: str(r.ConfigFiles),
      }))
      .filter((s) => s.name);
  } catch {
    return [];
  }
}

/** `docker system df --format json` is a JSON array, or one `{Type, Size}` object per line. */
export function parseDisk(text: string): DockerDisk | undefined {
  const t = text.trim();
  if (!t) return undefined;
  let rows: unknown[] = [];
  try {
    const v = JSON.parse(t) as unknown;
    rows = Array.isArray(v) ? v : v && typeof v === 'object' ? [v] : [];
  } catch {
    rows = jsonLines(text);
  }
  if (!rows.length) rows = jsonLines(text);
  const size = (type: string) => {
    const row = rows.find((r) => r && typeof r === 'object' && String((r as { Type?: unknown }).Type).toLowerCase().includes(type));
    return row && typeof row === 'object' ? str((row as { Size?: unknown }).Size) : '';
  };
  const disk = { images: size('image'), containers: size('container'), volumes: size('volume'), cache: size('cache') };
  return disk.images || disk.containers || disk.volumes || disk.cache ? disk : undefined;
}

/** Why Docker isn't usable, from the CLI's stderr. */
export function dockerError(stderr: string, missing: boolean): string {
  if (missing) return 'Docker isn’t installed on the office’s machine.';
  const s = stderr.trim();
  if (/cannot connect|is the docker daemon running|error during connect/i.test(s)) return 'The Docker daemon isn’t running on the office’s machine.';
  if (/permission denied|access denied/i.test(s)) return 'The office can’t talk to Docker: permission denied on the Docker socket.';
  return s.split('\n')[0]?.slice(0, 200) || 'Docker isn’t available on the office’s machine.';
}
