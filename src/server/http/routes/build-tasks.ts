// Grok Build tasks launched outside the office: list them, and open one to watch.
// Read-only. The Cursor API key never leaves this process.
import { isBuildTaskId } from '../../../shared/build-tasks.js';
import { BuildTasks } from '../../build-tasks.js';
import { send } from '../util.js';
import type { Route } from '../router.js';

const tasks = new BuildTasks();

export const buildTaskRoutes = {
  list: {
    method: 'GET',
    path: '/api/build-tasks',
    auth: 'session',
    async handle(_ctx, { res }) {
      send(res, 200, await tasks.list());
    },
  },
  one: {
    method: 'GET',
    prefix: '/api/build-tasks/',
    auth: 'session',
    async handle(_ctx, { res, path: p }) {
      const id = p.slice('/api/build-tasks/'.length);
      if (!isBuildTaskId(id) || id.includes('/')) return send(res, 400, { error: 'Bad task id' });
      const detail = await tasks.detail(id);
      send(res, detail.ok ? 200 : detail.error === 'No such task' ? 404 : 502, detail);
    },
  },
} satisfies Record<string, Route>;
