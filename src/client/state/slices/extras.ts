import type { ExtrasState } from '../../../shared/protocol';
import type { Slice } from '../store';

declare module '../store' {
  interface Store {
    /** Whether the building's extras are on: toys, holidays and lounge extras (⚙️ Settings). */
    extras: ExtrasState;
  }
  interface Topics {
    extras: true;
  }
}

export const extras: Slice = {
  init(s) {
    s.extras = { on: false };
  },
  on: {
    welcome(s, m) {
      s.extras = m.extras ?? { on: false };
      return ['extras'];
    },
    extras(s, m) {
      s.extras = m.state;
      return ['extras'];
    },
  },
};
