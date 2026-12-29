import type { DockerContainer } from '../../shared/protocol';

/** Green for running, amber for paused or restarting, red for dead, muted for stopped. */
export function containerTone(c: DockerContainer): 'good' | 'warn' | 'bad' | 'muted' {
  if (c.state === 'running') return 'good';
  if (c.state === 'paused' || c.state === 'restarting') return 'warn';
  if (c.state === 'dead') return 'bad';
  return 'muted';
}

export function runningCount(containers: DockerContainer[]): number {
  return containers.filter((c) => c.state === 'running').length;
}
