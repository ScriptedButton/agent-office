import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ExtrasState } from '../shared/protocol.js';

/**
 * Whether the building's extras are on: toys, holidays and lounge extras, picked in ⚙️ Settings by
 * anyone and kept in .agent-office/extras.json. The same on every floor; off until someone turns them on.
 */
export class Extras {
  private saved?: Required<ExtrasState>;
  private path: string;

  constructor(
    dataDir: string,
    private onState: (state: ExtrasState) => void,
  ) {
    this.path = path.join(dataDir, 'extras.json');
    this.restore();
  }

  get on(): boolean {
    return this.saved?.on ?? false;
  }

  state(): ExtrasState {
    return this.saved ? { ...this.saved } : { on: false };
  }

  set(on: boolean, by: string) {
    this.saved = { on, by, at: Date.now() };
    this.persist();
    this.onState(this.state());
  }

  private restore() {
    try {
      const s = JSON.parse(readFileSync(this.path, 'utf8')) as Partial<ExtrasState>;
      if (typeof s.on === 'boolean') this.saved = { on: s.on, by: typeof s.by === 'string' ? s.by : 'someone', at: typeof s.at === 'number' ? s.at : 0 };
    } catch {
      // never set: the office stays work-first
    }
  }

  private persist() {
    try {
      writeFileSync(this.path, JSON.stringify(this.saved ?? {}, null, 2), { mode: 0o600 });
    } catch {
      // disk issues shouldn't take the office down
    }
  }
}
