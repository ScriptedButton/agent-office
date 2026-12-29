// Whether this office is the live development one, and which client bundle it is serving.
import { send } from '../util.js';
import { clientStamp } from '../../live/stamp.js';
import type { Route } from '../router.js';

export const liveRoutes = {
  stamp: {
    path: '/api/live',
    auth: 'public',
    handle(ctx, { res }) {
      const live = process.env.AGENT_OFFICE_LIVE === '1';
      send(res, 200, { live, client: live ? clientStamp(ctx.publicDir) : '' });
    },
  },
} satisfies Record<string, Route>;
