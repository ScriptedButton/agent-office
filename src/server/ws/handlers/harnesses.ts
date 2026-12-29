// Each harness's command and extra args (⚙️ Settings → Workers).
import type { HarnessesClientMsg } from '../../../shared/protocol.js';
import type { Ctx } from '../../office/context.js';
import type { HandlerMap } from './types.js';
import { PROVIDER_META } from '../../../shared/providers.js';

export const harnessesHandlers = {
  'harnesses.refresh'(ctx) {
    void ctx.harnesses.look();
  },
  'harnesses.set'(ctx, c, msg) {
    if (!ctx.meOf(c.accountId).admin) return ctx.warn(c, 'Only admins can set how a harness starts');
    const err = ctx.harnesses.set(msg.provider, msg.command, msg.args, c.peer.name);
    if (err) return ctx.warn(c, err);
    const name = PROVIDER_META[msg.provider]?.name ?? 'that harness';
    ctx.toastAll(`🤖 ${c.peer.name} set how ${name} starts`);
  },
} satisfies HandlerMap<HarnessesClientMsg>;
