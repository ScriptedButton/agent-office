// What a worker's terminal runs, and the extra args in front of its provider's own command line.
import type { AgentProvider, WorkerInfo } from '../../shared/protocol.js';
import { providerCommand } from '../agents.js';
import { WIN, defaultShell, resolveCommand } from './process.js';

/** Each harness's command and extra args, looked up as a worker starts (see HarnessSetup). */
export interface HarnessLaunch {
  command(provider: AgentProvider): string;
  args(provider: AgentProvider): readonly string[];
}

/** The executable, its resolved path, and the args a shell or agent starts with. */
export function agentLaunch(
  info: WorkerInfo,
  opts: {
    defaultProvider: AgentProvider;
    agentCmd: string;
    agentArgs: string[];
    agentPath: string | null;
    harnesses?: HarnessLaunch;
  },
): { command: string; commandPath: string | null | undefined; base: string[] } {
  if (info.kind === 'shell') {
    return { command: defaultShell(), commandPath: undefined, base: WIN && !process.env.SHELL ? [] : ['-l'] };
  }
  const provider = info.provider ?? opts.defaultProvider;
  if (opts.harnesses) {
    const command = opts.harnesses.command(provider);
    return { command, commandPath: resolveCommand(command), base: [...opts.harnesses.args(provider)] };
  }
  const configured = provider === opts.defaultProvider;
  const command = providerCommand(provider, opts.agentCmd);
  return {
    command,
    commandPath: configured ? opts.agentPath : resolveCommand(command),
    base: configured ? [...opts.agentArgs] : [],
  };
}
