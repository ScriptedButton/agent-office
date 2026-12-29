// When the office starts, fill in what the wizard saved and the environment or command line left unset.
import { OFFICE_FLAGS } from './catalog.js';
import { readStore, storeExists, type WizardStore } from './store.js';

const HAS_VALUE = new Set(OFFICE_FLAGS.filter((f) => f.kind !== 'flag').flatMap((f) => [f.flag, ...(f.aliases ?? [])]));

function argvHas(argv: readonly string[], flag: string, aliases: readonly string[] = []): boolean {
  return argv.some((a) => a === flag || aliases.includes(a));
}

function envUnset(env: NodeJS.ProcessEnv, key: string): boolean {
  return env[key] === undefined || env[key] === '';
}

function applyEnv(store: WizardStore, env: NodeJS.ProcessEnv, argv: readonly string[]) {
  const s = store.settings;
  const set = (key: string, value: string | undefined, flag?: string, aliases?: readonly string[]) => {
    if (!value || !envUnset(env, key)) return;
    if (flag && argvHas(argv, flag, aliases)) return;
    env[key] = value;
  };
  set('AGENT_OFFICE_HOME', s.home, '--home');
  set('AGENT_OFFICE_PROJECTS', s.projects, '--projects');
  set('PORT', s.port, '--port', ['-p']);
  set('AGENT_OFFICE_AGENT', s.agent, '--agent');
  set('AGENT_OFFICE_AGENT_ARGS', s.agentArgs, '--agent-args');
  set('AGENT_OFFICE_DSH_PROFILE', s.dshProfile, '--dsh-profile');
  set('AGENT_OFFICE_STRATA_URL', s.strataUrl, '--strata-url');
  set('AGENT_OFFICE_BUDGET', s.budget, '--budget');
  set('AGENT_OFFICE_MAX_WORKERS', s.maxWorkers, '--max-workers');
  set('AGENT_OFFICE_CITY', s.city, '--city');
  set('AGENT_OFFICE_WEATHER', s.weather, '--weather');
  if (s.noOpen && envUnset(env, 'AGENT_OFFICE_NO_OPEN') && !argvHas(argv, '--no-open')) env.AGENT_OFFICE_NO_OPEN = '1';
  if (s.strata && envUnset(env, 'AGENT_OFFICE_STRATA') && !argvHas(argv, '--strata')) env.AGENT_OFFICE_STRATA = '1';
  if (s.budgetPause && envUnset(env, 'AGENT_OFFICE_BUDGET_PAUSE') && !argvHas(argv, '--budget-pause')) env.AGENT_OFFICE_BUDGET_PAUSE = '1';
  if (s.realTimeSky && envUnset(env, 'AGENT_OFFICE_SKY_CLOCK') && !argvHas(argv, '--real-time-sky')) env.AGENT_OFFICE_SKY_CLOCK = 'real';
  for (const [key, value] of Object.entries(store.secrets)) {
    if (value && envUnset(env, key)) env[key] = value;
  }
}

/** Flags the office has no environment variable for, plus the optional project folder. */
function extraArgv(store: WizardStore, argv: readonly string[]): string[] {
  const s = store.settings;
  const extra: string[] = [];
  if (s.host && !argvHas(argv, '--host', ['-H'])) extra.push('--host', s.host);
  if (s.tlsCert && !argvHas(argv, '--tls-cert')) extra.push('--tls-cert', s.tlsCert);
  if (s.tlsKey && !argvHas(argv, '--tls-key')) extra.push('--tls-key', s.tlsKey);
  if (s.selfSigned && !argvHas(argv, '--self-signed')) extra.push('--self-signed');
  if (s.trustProxy && !argvHas(argv, '--trust-proxy')) extra.push('--trust-proxy');
  let projectGiven = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (HAS_VALUE.has(a)) {
      i++;
      continue;
    }
    if (!a.startsWith('-')) projectGiven = true;
  }
  if (s.project && !projectGiven) extra.push(s.project);
  return extra;
}

/**
 * Apply saved wizard settings to this process. Secrets go into `env`, never onto argv, so they
 * don't show up in a process list. The command line and a variable already set still win.
 */
export function applySavedLaunch(argv: string[], env: NodeJS.ProcessEnv = process.env): string[] {
  if (!storeExists()) return argv;
  const store = readStore();
  applyEnv(store, env, argv);
  return [...extraArgv(store, argv), ...argv];
}
