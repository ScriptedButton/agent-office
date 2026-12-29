// Wizard settings and secrets live in this user's config folder, readable only by them.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SECRET_KEYS } from './catalog.js';

export interface WizardSettings {
  project?: string;
  home?: string;
  projects?: string;
  port?: string;
  host?: string;
  noOpen?: boolean;
  agent?: string;
  agentArgs?: string;
  dshProfile?: string;
  strata?: boolean;
  strataUrl?: string;
  tlsCert?: string;
  tlsKey?: string;
  selfSigned?: boolean;
  trustProxy?: boolean;
  budget?: string;
  budgetPause?: boolean;
  maxWorkers?: string;
  city?: string;
  weather?: string;
  realTimeSky?: boolean;
}

export type WizardSecrets = Partial<Record<(typeof SECRET_KEYS)[number], string>>;

export interface WizardStore {
  settings: WizardSettings;
  secrets: WizardSecrets;
}

const EMPTY: WizardStore = { settings: {}, secrets: {} };

/** ~/.config/agent-office/wizard, or $XDG_CONFIG_HOME/agent-office/wizard. */
export function wizardDir(): string {
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'agent-office', 'wizard');
}

export function storePath(): string {
  return path.join(wizardDir(), 'wizard.json');
}

export function pidPath(): string {
  return path.join(wizardDir(), 'office.pid');
}

function ensureDir() {
  mkdirSync(wizardDir(), { recursive: true, mode: 0o700 });
  chmodSync(wizardDir(), 0o700);
}

export function readStore(): WizardStore {
  try {
    const raw = JSON.parse(readFileSync(storePath(), 'utf8')) as Partial<WizardStore>;
    return {
      settings: raw.settings && typeof raw.settings === 'object' ? raw.settings : {},
      secrets: raw.secrets && typeof raw.secrets === 'object' ? raw.secrets : {},
    };
  } catch {
    return { settings: {}, secrets: {} };
  }
}

export function saveStore(next: WizardStore): void {
  ensureDir();
  const clean: WizardStore = { settings: { ...next.settings }, secrets: {} };
  for (const key of SECRET_KEYS) {
    const value = next.secrets[key];
    if (typeof value === 'string' && value) clean.secrets[key] = value;
  }
  writeFileSync(storePath(), JSON.stringify(clean, null, 2) + '\n', { mode: 0o600 });
  chmodSync(storePath(), 0o600);
}

/** Last four characters, never the whole secret. Empty stays empty. */
export function maskSecret(value: string | undefined): string {
  if (!value) return '';
  if (value.length <= 4) return '••••';
  return `••••${value.slice(-4)}`;
}

export function publicSecrets(store: WizardStore = readStore()): Record<string, { set: boolean; hint: string }> {
  const out: Record<string, { set: boolean; hint: string }> = {};
  for (const key of SECRET_KEYS) {
    const value = store.secrets[key];
    out[key] = { set: !!value, hint: maskSecret(value) };
  }
  return out;
}

export function mergeSecrets(current: WizardSecrets, incoming: Record<string, unknown>, clear: readonly string[] = []): WizardSecrets {
  const next: WizardSecrets = { ...current };
  for (const key of clear) if (SECRET_KEYS.includes(key)) delete next[key];
  for (const key of SECRET_KEYS) {
    const value = incoming[key];
    if (typeof value === 'string' && value.trim()) next[key] = value.trim();
  }
  return next;
}

export function storeExists(): boolean {
  return existsSync(storePath());
}

export { EMPTY as emptyStore };
