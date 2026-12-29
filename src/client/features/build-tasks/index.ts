import type { Ctx } from '../../core/context';
import { openBuildTasks } from '../../ui/build-tasks';

/** Grok Build tasks launched outside the office: list them and watch one. Read-only. */
export function installBuildTasks(_ctx: Ctx) {
  return { openBuildTasks };
}
