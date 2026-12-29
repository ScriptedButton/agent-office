import type { DockerState } from '../../../shared/protocol';
import type { Slice } from '../store';

declare module '../store' {
  interface Store {
    /** Docker on the office's machine, while someone has the 🐳 Docker window open. */
    docker: DockerState;
  }
  interface Topics {
    docker: true;
  }
}

const empty = (): DockerState => ({
  ok: false,
  error: 'Looking for Docker…',
  compose: false,
  containers: [],
  images: [],
  volumes: [],
  networks: [],
  stacks: [],
  at: 0,
});

export const docker: Slice = {
  init(s) {
    s.docker = empty();
  },
  on: {
    docker(s, m) {
      s.docker = m.state;
      return ['docker'];
    },
  },
};
