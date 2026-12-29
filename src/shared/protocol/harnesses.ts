// Each agent harness's own command and extra args, so workers on different harnesses can run together
// without restarting the office for each one (see server/harnesses.ts).

import type { AgentProvider } from './agents.js';

/** One harness as ⚙️ Settings and the hire dialog see it. */
export interface HarnessInfo {
  provider: AgentProvider;
  /** The executable this harness runs as now. */
  command: string;
  /** Extra args passed to that executable. */
  args: string[];
  /** Whether `command` was found on the office machine, once the office has looked. */
  installed?: boolean;
  /** Where that executable is, when it was found. */
  path?: string;
  /** Who last overrode the command or args in ⚙️ Settings. */
  by?: string;
  at?: number;
}

/** Every harness this office can start, the same on every floor. */
export interface HarnessesState {
  items: HarnessInfo[];
  /** The office has finished looking for each harness's executable. */
  ready: boolean;
}

export type HarnessesClientMsg =
  /** Look again for each harness's executable. */
  | { t: 'harnesses.refresh' }
  /**
   * Override one harness's command and extra args (admins only). `command` null (or the default)
   * and `args` null put that harness back to `--agent` / `--agent-args` or its own executable.
   */
  | { t: 'harnesses.set'; provider: AgentProvider; command?: string | null; args?: string | null };

export type HarnessesServerMsg = { t: 'harnesses'; state: HarnessesState };
