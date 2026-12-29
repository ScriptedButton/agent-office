// Docker on the office's machine, for the 🐳 Docker window.
import { isDockerOp } from '../../../shared/protocol.js';
import type { DockerClientMsg } from '../../../shared/protocol.js';
import type { FeatureHooks, HandlerMap } from './types.js';

export const dockerHandlers = {
  'docker.watch'(ctx, c) {
    ctx.docker.watch(c.id);
    void ctx.docker.refresh().then((state) => {
      if (ctx.docker.isWatching(c.id)) ctx.sendTo(c, { t: 'docker', state });
    });
  },
  'docker.unwatch'(ctx, c) {
    ctx.docker.unwatch(c.id);
  },
  'docker.act'(ctx, c, msg) {
    if (!isDockerOp(msg.op)) return;
    const who = c.peer.name;
    void ctx.docker.act(msg.op, msg.id, msg.ref).then((err) => {
      if (err) return ctx.warn(c, err);
      ctx.toastFloor(ctx.floorOf(c), dockerDid(who, msg.op, typeof msg.id === 'string' ? msg.id : typeof msg.ref === 'string' ? msg.ref : undefined));
    });
  },
  'docker.logs'(ctx, c, msg) {
    void ctx.docker.logs(msg.id).then((r) => ctx.sendTo(c, { t: 'docker.logs', id: r.id, text: r.text, error: r.error }));
  },
} satisfies HandlerMap<DockerClientMsg>;

export const dockerHooks: FeatureHooks = {
  closed(ctx, c) {
    ctx.docker.unwatch(c.id);
  },
};

function dockerDid(who: string, op: string, name?: string): string {
  const what = name ? ` ${name}` : '';
  switch (op) {
    case 'container.start':
      return `🐳 ${who} started${what}`;
    case 'container.stop':
      return `🐳 ${who} stopped${what}`;
    case 'container.restart':
      return `🐳 ${who} restarted${what}`;
    case 'container.pause':
      return `🐳 ${who} paused${what}`;
    case 'container.unpause':
      return `🐳 ${who} unpaused${what}`;
    case 'container.rm':
      return `🐳 ${who} removed container${what}`;
    case 'image.pull':
      return `🐳 ${who} pulled${what}`;
    case 'image.rm':
      return `🐳 ${who} removed image${what}`;
    case 'volume.rm':
      return `🐳 ${who} removed volume${what}`;
    case 'stack.up':
      return `🐳 ${who} started Compose${what}`;
    case 'stack.down':
      return `🐳 ${who} stopped Compose${what}`;
    case 'stack.restart':
      return `🐳 ${who} restarted Compose${what}`;
    case 'system.prune':
      return `🐳 ${who} pruned unused Docker data`;
    default:
      return `🐳 ${who} updated Docker`;
  }
}
