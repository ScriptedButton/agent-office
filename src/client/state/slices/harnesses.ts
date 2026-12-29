import type { HarnessesState } from '../../../shared/protocol';
import type { Slice } from '../store';

declare module '../store' {
  interface Store {
    /** Each harness's command, extra args, and whether it's installed: the same on every floor. */
    harnesses: HarnessesState;
  }
  interface Topics {
    harnesses: true;
  }
}

export const harnesses: Slice = {
  init(s) {
    s.harnesses = { items: [], ready: false };
  },
  on: {
    welcome(s, m) {
      s.harnesses = m.harnesses ?? { items: [], ready: false };
      return ['harnesses'];
    },
    harnesses(s, m) {
      s.harnesses = m.state;
      return ['harnesses'];
    },
  },
};
