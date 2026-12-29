// Docker on the office's machine: containers, images, volumes, networks and Compose stacks.

/** A container as `docker ps` reports it. */
export interface DockerContainer {
  id: string;
  name: string;
  image: string;
  /** running, exited, paused, created, restarting, dead… */
  state: string;
  /** Docker's own line, e.g. "Up 2 hours". */
  status: string;
  ports: string;
  created: string;
}

/** An image as `docker images` reports it. */
export interface DockerImage {
  id: string;
  repo: string;
  tag: string;
  size: string;
  created: string;
}

/** A volume as `docker volume ls` reports it. */
export interface DockerVolume {
  name: string;
  driver: string;
  mount: string;
}

/** A network as `docker network ls` reports it. */
export interface DockerNetwork {
  id: string;
  name: string;
  driver: string;
  scope: string;
}

/** A Compose project as `docker compose ls` reports it. */
export interface DockerStack {
  name: string;
  status: string;
  /** The compose files, on the office's machine. */
  files: string;
}

/** How much disk Docker is using, as `docker system df` reports it. */
export interface DockerDisk {
  images: string;
  containers: string;
  volumes: string;
  cache: string;
}

/**
 * Docker on the office's machine, for the 🐳 Docker window. `ok` is false when the CLI isn't
 * there, the daemon isn't running, or this user can't talk to it; `error` says which.
 */
export interface DockerState {
  ok: boolean;
  error?: string;
  version?: string;
  compose: boolean;
  disk?: DockerDisk;
  containers: DockerContainer[];
  images: DockerImage[];
  volumes: DockerVolume[];
  networks: DockerNetwork[];
  stacks: DockerStack[];
  /** When this snapshot was taken. */
  at: number;
}

/** What the Docker window can ask the office to do. */
export type DockerOp =
  | 'container.start'
  | 'container.stop'
  | 'container.restart'
  | 'container.pause'
  | 'container.unpause'
  | 'container.rm'
  | 'image.pull'
  | 'image.rm'
  | 'volume.rm'
  | 'stack.up'
  | 'stack.down'
  | 'stack.restart'
  | 'system.prune';

export const DOCKER_OPS: readonly DockerOp[] = [
  'container.start',
  'container.stop',
  'container.restart',
  'container.pause',
  'container.unpause',
  'container.rm',
  'image.pull',
  'image.rm',
  'volume.rm',
  'stack.up',
  'stack.down',
  'stack.restart',
  'system.prune',
];

export const isDockerOp = (v: unknown): v is DockerOp => typeof v === 'string' && (DOCKER_OPS as readonly string[]).includes(v);

export type DockerClientMsg =
  /** Open the Docker window: the office starts sending snapshots, and sends one now. */
  | { t: 'docker.watch' }
  /** Close it: stop sending this browser snapshots. */
  | { t: 'docker.unwatch' }
  /** Start, stop, pull, remove… `id` is the container, image, volume or stack; `ref` is the image to pull. */
  | { t: 'docker.act'; op: DockerOp; id?: string; ref?: string }
  /** The last lines of a container's log. */
  | { t: 'docker.logs'; id: string };

export type DockerServerMsg =
  | { t: 'docker'; state: DockerState }
  | { t: 'docker.logs'; id: string; text: string; error?: string };
