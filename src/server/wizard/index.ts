// agent-office wizard: a local desktop window for setting up and managing the office.
import { spawn } from 'node:child_process';
import { openBrowser } from '../browser.js';
import { startWizardServer } from './http.js';

const HELP = `agent-office wizard — desktop setup for this office

Usage:
  agent-office wizard [--port <n>] [--no-open]

Opens a local window on this computer for the settings people otherwise set by
hand: office folders, port, password, CURSOR_API_KEY and the other environment
the office reads, and the command-line options in docs/configuration.md.
Start, stop and restart the office from the same window.

The wizard listens on 127.0.0.1 only. It is not a page office visitors can open.
Secrets stay in this user's config folder and are never printed in full.

Options:
      --port <n>     Port for the wizard window (default: a free port)
      --no-open      Print the wizard URL instead of opening a window
  -h, --help         Show this help
`;

function openDesktop(url: string): boolean {
  if (process.env.SSH_CONNECTION || process.env.SSH_TTY || process.env.CI) return false;
  if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return false;
  if (process.platform === 'linux') {
    for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
      try {
        const child = spawn(bin, [`--app=${url}`, '--new-window'], { stdio: 'ignore', detached: true });
        child.on('error', () => {});
        child.unref();
        return true;
      } catch {
        // try the next browser
      }
    }
  }
  return openBrowser(url);
}

export async function wizardCommand(argv: string[]): Promise<number> {
  let port = 0;
  let open = true;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      process.stdout.write(HELP);
      return 0;
    }
    if (a === '--no-open') {
      open = false;
      continue;
    }
    if (a === '--port') {
      const v = argv[++i];
      port = Number(v);
      if (!Number.isInteger(port) || port <= 0 || port > 65535) {
        console.error('agent-office wizard: --port needs a port number');
        return 2;
      }
      continue;
    }
    console.error(`agent-office wizard: unknown option ${a}\n`);
    process.stderr.write(HELP);
    return 2;
  }

  const wizard = await startWizardServer({ port });
  console.log(`
  🏢  Office setup wizard

  ${wizard.url}
  (only this computer can open it)
`);
  if (open) openDesktop(wizard.url);

  await new Promise<void>((resolve) => {
    const stop = () => resolve();
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
  });
  await wizard.close();
  return 0;
}
