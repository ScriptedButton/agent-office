import type { Ctx } from '../../core/context';
import { takeDockerLogs } from '../../ui/docker-logs';
import { openDocker } from '../../ui/docker';

/** The 🐳 Docker window: snapshots while it's open, and a container's log when asked. */
export function installDocker(ctx: Ctx) {
  ctx.messages.on('docker.logs', (m) => takeDockerLogs(m.id, m.text, m.error));
  return { openDocker: () => openDocker(ctx.net) };
}
