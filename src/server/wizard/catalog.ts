// The flags and environment the office already reads. The wizard never invents a flag: every
// entry here is one loadConfig (src/server/config.ts) or a worker's inherited environment uses.

export interface FlagSpec {
  flag: string;
  /** Short aliases such as -p, when the office takes them. */
  aliases?: readonly string[];
  key: string;
  kind: 'text' | 'flag' | 'secret';
  env?: string;
  label: string;
  hint: string;
}

export interface EnvSpec {
  key: string;
  secret: boolean;
  label: string;
  hint: string;
}

/** Office command-line options from docs/configuration.md and config.ts HELP. */
export const OFFICE_FLAGS: readonly FlagSpec[] = [
  { flag: '--home', key: 'home', kind: 'text', env: 'AGENT_OFFICE_HOME', label: 'Office home', hint: 'Where the office keeps its data (default ~/agent-office).' },
  { flag: '--projects', key: 'projects', kind: 'text', env: 'AGENT_OFFICE_PROJECTS', label: 'Projects folder', hint: 'Where new floors are cloned, as <dir>/<owner>/<repo>.' },
  { flag: '--port', aliases: ['-p'], key: 'port', kind: 'text', env: 'PORT', label: 'Port', hint: 'Port to listen on (default 4600).' },
  { flag: '--host', aliases: ['-H'], key: 'host', kind: 'text', label: 'Bind address', hint: 'Default 127.0.0.1: only this machine. 0.0.0.0 lets the network in.' },
  { flag: '--password', key: 'password', kind: 'secret', env: 'AGENT_OFFICE_PASSWORD', label: 'Office password', hint: 'Shared office password. Leave blank to keep the saved one.' },
  { flag: '--claim-token', key: 'claimToken', kind: 'secret', env: 'AGENT_OFFICE_CLAIM_TOKEN', label: 'Claim token', hint: 'Show the generated password once at /claim?t=….' },
  { flag: '--no-open', key: 'noOpen', kind: 'flag', env: 'AGENT_OFFICE_NO_OPEN', label: "Don't open a browser", hint: 'Print the sign-in link instead of opening the office.' },
  { flag: '--agent', key: 'agent', kind: 'text', env: 'AGENT_OFFICE_AGENT', label: 'Default agent', hint: 'claude, codex, opencode, grok, muse, dsh, pi or cursor-agent.' },
  { flag: '--agent-args', key: 'agentArgs', kind: 'text', env: 'AGENT_OFFICE_AGENT_ARGS', label: 'Agent args', hint: 'Extra args for the default agent, e.g. --model opus.' },
  { flag: '--dsh-profile', key: 'dshProfile', kind: 'text', env: 'AGENT_OFFICE_DSH_PROFILE', label: 'DSH profile', hint: 'DeepSeek Harness profile over ACP (default acp).' },
  { flag: '--strata', key: 'strata', kind: 'flag', env: 'AGENT_OFFICE_STRATA', label: 'Use Strata', hint: 'Point Claude Code, Codex, OpenCode and Pi at a local Strata server.' },
  { flag: '--strata-url', key: 'strataUrl', kind: 'text', env: 'AGENT_OFFICE_STRATA_URL', label: 'Strata URL', hint: 'Strata server root (default http://127.0.0.1:8080).' },
  { flag: '--tls-cert', key: 'tlsCert', kind: 'text', label: 'TLS certificate', hint: 'PEM certificate for HTTPS. Goes with --tls-key.' },
  { flag: '--tls-key', key: 'tlsKey', kind: 'text', label: 'TLS key', hint: 'PEM private key for HTTPS. Goes with --tls-cert.' },
  { flag: '--self-signed', key: 'selfSigned', kind: 'flag', label: 'Self-signed HTTPS', hint: 'Serve HTTPS with a generated self-signed certificate.' },
  { flag: '--trust-proxy', key: 'trustProxy', kind: 'flag', label: 'Trust proxy', hint: 'Trust X-Forwarded-* headers behind Caddy or nginx.' },
  { flag: '--turn', key: 'turn', kind: 'secret', env: 'AGENT_OFFICE_TURN', label: 'TURN servers', hint: 'Voice TURN URLs, several separated by spaces.' },
  { flag: '--budget', key: 'budget', kind: 'text', env: 'AGENT_OFFICE_BUDGET', label: 'Daily budget', hint: 'Daily tracked Claude Code budget in USD.' },
  { flag: '--budget-pause', key: 'budgetPause', kind: 'flag', env: 'AGENT_OFFICE_BUDGET_PAUSE', label: 'Pause at budget', hint: 'Nobody can hire a new worker until the next day.' },
  { flag: '--max-workers', key: 'maxWorkers', kind: 'text', env: 'AGENT_OFFICE_MAX_WORKERS', label: 'Max workers', hint: 'Most workers at once, across every floor.' },
  { flag: '--webhook', key: 'webhook', kind: 'secret', env: 'AGENT_OFFICE_WEBHOOK', label: 'Webhook', hint: 'Slack or Discord webhook when a worker needs input or finishes.' },
  { flag: '--city', key: 'city', kind: 'text', env: 'AGENT_OFFICE_CITY', label: 'City', hint: 'Real city for the sun and live weather.' },
  { flag: '--weather', key: 'weather', kind: 'text', env: 'AGENT_OFFICE_WEATHER', label: 'Weather', hint: 'clear, cloudy, rain, storm, snow or fog.' },
  { flag: '--real-time-sky', key: 'realTimeSky', kind: 'flag', env: 'AGENT_OFFICE_SKY_CLOCK', label: 'Real-time sky', hint: 'Start the sky on the real clock, not a day an hour.' },
];

/** Environment the office process or its workers actually use. */
export const OFFICE_ENV: readonly EnvSpec[] = [
  { key: 'AGENT_OFFICE_HOME', secret: false, label: 'Office home', hint: 'Same as --home.' },
  { key: 'AGENT_OFFICE_PROJECTS', secret: false, label: 'Projects folder', hint: 'Same as --projects.' },
  { key: 'PORT', secret: false, label: 'Port', hint: 'Same as --port.' },
  { key: 'AGENT_OFFICE_PASSWORD', secret: true, label: 'Office password', hint: 'Same as --password.' },
  { key: 'AGENT_OFFICE_CLAIM_TOKEN', secret: true, label: 'Claim token', hint: 'Same as --claim-token.' },
  { key: 'AGENT_OFFICE_NO_OPEN', secret: false, label: "Don't open a browser", hint: 'Same as --no-open when set to 1.' },
  { key: 'AGENT_OFFICE_AGENT', secret: false, label: 'Default agent', hint: 'Same as --agent.' },
  { key: 'AGENT_OFFICE_AGENT_ARGS', secret: false, label: 'Agent args', hint: 'Same as --agent-args.' },
  { key: 'AGENT_OFFICE_DSH_PROFILE', secret: false, label: 'DSH profile', hint: 'Same as --dsh-profile.' },
  { key: 'AGENT_OFFICE_STRATA', secret: false, label: 'Use Strata', hint: 'Same as --strata when set to 1.' },
  { key: 'AGENT_OFFICE_STRATA_URL', secret: false, label: 'Strata URL', hint: 'Same as --strata-url. STRATA_URL is the older name.' },
  { key: 'STRATA_URL', secret: false, label: 'Strata URL', hint: 'Used when AGENT_OFFICE_STRATA_URL is unset.' },
  { key: 'STRATA_API_KEY', secret: true, label: 'Strata API key', hint: 'Stays in the office environment. Never a command-line flag.' },
  { key: 'AGENT_OFFICE_STRATA_KEY', secret: true, label: 'Strata API key (office name)', hint: 'Used when STRATA_API_KEY is unset.' },
  { key: 'AGENT_OFFICE_TURN', secret: true, label: 'TURN servers', hint: 'Same as --turn.' },
  { key: 'AGENT_OFFICE_BUDGET', secret: false, label: 'Daily budget', hint: 'Same as --budget.' },
  { key: 'AGENT_OFFICE_BUDGET_PAUSE', secret: false, label: 'Pause at budget', hint: 'Same as --budget-pause when set to 1.' },
  { key: 'AGENT_OFFICE_MAX_WORKERS', secret: false, label: 'Max workers', hint: 'Same as --max-workers.' },
  { key: 'AGENT_OFFICE_WEBHOOK', secret: true, label: 'Webhook', hint: 'Same as --webhook.' },
  { key: 'AGENT_OFFICE_CITY', secret: false, label: 'City', hint: 'Same as --city.' },
  { key: 'AGENT_OFFICE_WEATHER', secret: false, label: 'Weather', hint: 'Same as --weather.' },
  { key: 'AGENT_OFFICE_SKY_CLOCK', secret: false, label: 'Sky clock', hint: 'Set to real for --real-time-sky.' },
  { key: 'CURSOR_API_KEY', secret: true, label: 'Cursor API key', hint: 'A Cursor worker signs in with this when it is set. The office does not scrub it.' },
  { key: 'ANTHROPIC_API_KEY', secret: true, label: 'Anthropic API key', hint: 'Claude workers inherit this from the office environment.' },
  { key: 'CLAUDE_CODE_OAUTH_TOKEN', secret: true, label: 'Claude OAuth token', hint: 'From claude setup-token; Claude workers inherit it.' },
];

export const SECRET_KEYS: readonly string[] = OFFICE_ENV.filter((e) => e.secret).map((e) => e.key);

export const AGENT_CHOICES = ['claude', 'codex', 'opencode', 'grok', 'muse', 'dsh', 'pi', 'cursor-agent'] as const;

export const WEATHER_CHOICES = ['', 'clear', 'cloudy', 'rain', 'storm', 'snow', 'fog'] as const;

export function catalogHasFlag(flag: string): boolean {
  return OFFICE_FLAGS.some((f) => f.flag === flag || f.aliases?.includes(flag));
}

export function flagByKey(key: string): FlagSpec | undefined {
  return OFFICE_FLAGS.find((f) => f.key === key);
}
