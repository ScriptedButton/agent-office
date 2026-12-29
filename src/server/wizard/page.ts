import { AGENT_CHOICES, OFFICE_ENV, OFFICE_FLAGS, WEATHER_CHOICES } from './catalog.js';
import { WIZARD_JS } from './client.js';
import { WIZARD_CSS } from './style.js';

function field(flagKey: string, extra = ''): string {
  const flag = OFFICE_FLAGS.find((f) => f.key === flagKey)!;
  if (flag.kind === 'flag') {
    return `<label class="check"><input type="checkbox" data-setting="${flag.key}"> ${flag.label}<span class="hint"> ${flag.hint}</span></label>`;
  }
  if (flag.key === 'agent') {
    const opts = AGENT_CHOICES.map((a) => `<option value="${a}">${a}</option>`).join('');
    return `<label class="field">${flag.label}<span class="hint">${flag.hint} (${flag.flag})</span><select data-setting="agent"><option value="">claude</option>${opts}</select></label>`;
  }
  if (flag.key === 'weather') {
    const opts = WEATHER_CHOICES.map((a) => `<option value="${a}">${a || 'made up / city forecast'}</option>`).join('');
    return `<label class="field">${flag.label}<span class="hint">${flag.hint} (${flag.flag})</span><select data-setting="weather">${opts}</select></label>`;
  }
  const secret = flag.kind === 'secret';
  const attr = secret ? `data-secret="${flag.env}"` : `data-setting="${flag.key}"`;
  const type = secret ? 'password' : 'text';
  return `<label class="field">${flag.label}<span class="hint">${flag.hint} (${flag.flag}${flag.env ? ', env ' + flag.env : ''})</span>
    <span class="secret-row"><input type="${type}" ${attr} autocomplete="off">${secret ? `<label class="check"><input type="checkbox" data-clear="${flag.env}"> clear</label>` : ''}</span>
    ${secret ? `<span class="saved" data-saved="${flag.env}"></span>` : ''}</label>${extra}`;
}

function secretField(key: string): string {
  const env = OFFICE_ENV.find((e) => e.key === key)!;
  return `<label class="field">${env.label}<span class="hint">${env.hint} (${env.key})</span>
    <span class="secret-row"><input type="password" data-secret="${key}" autocomplete="off">
    <label class="check"><input type="checkbox" data-clear="${key}"> clear</label></span>
    <span class="saved" data-saved="${key}"></span></label>`;
}

/** The wizard page. The token is only for this local window; secrets are never written into it. */
export function wizardPage(token: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="wizard-token" content="${token}">
  <title>Office setup</title>
  <style>${WIZARD_CSS}</style>
</head>
<body>
  <div class="app">
    <header class="app-head">
      <div>
        <h1>Office setup</h1>
        <p>Local desktop wizard — settings stay on this computer.</p>
      </div>
      <button class="close" id="close" type="button" aria-label="Close">✕</button>
    </header>
    <div class="layout">
      <nav class="steps">
        <button type="button" data-step="welcome">1. Welcome</button>
        <button type="button" data-step="folders">2. Folders</button>
        <button type="button" data-step="network">3. Network</button>
        <button type="button" data-step="access">4. Access</button>
        <button type="button" data-step="agents">5. Agents</button>
        <button type="button" data-step="keys">6. Keys</button>
        <button type="button" data-step="https">7. HTTPS & voice</button>
        <button type="button" data-step="more">8. More</button>
        <button type="button" data-step="run">9. Start</button>
      </nav>
      <main>
        <p class="err" id="error"></p>
        <section id="step-welcome">
          <h2>Set up and manage this office</h2>
          <p class="lead">Walk through the settings people otherwise type by hand: folders, port, password, Cursor's API key, and the rest of the office command line. Then start or restart the office from here.</p>
          <div class="status"><span class="dot" id="run-dot"></span><span id="run-label">Checking…</span></div>
          <p class="note">This window is only on this computer. Office visitors never see it, and saved keys are never shown in full.</p>
        </section>
        <section id="step-folders" hidden>
          <h2>Where things live</h2>
          <p class="lead">Same as <code>agent-office [dir] --home --projects</code>.</p>
          <div class="grid">
            <label class="field">Project folder<span class="hint">Optional: start with this checkout as the first floor, like <code>agent-office ~/code/my-project</code>.</span><input data-setting="project"></label>
            ${field('home')}
            ${field('projects')}
          </div>
        </section>
        <section id="step-network" hidden>
          <h2>Network</h2>
          <div class="grid">${field('port')}${field('host')}</div>
          ${field('noOpen')}
        </section>
        <section id="step-access" hidden>
          <h2>Who can sign in</h2>
          <p class="lead">The password is saved on this computer and passed to the office in its environment, never on the command line.</p>
          ${field('password')}
          ${field('claimToken')}
        </section>
        <section id="step-agents" hidden>
          <h2>Default agent</h2>
          <div class="grid">${field('agent')}${field('agentArgs')}${field('dshProfile')}${field('maxWorkers')}${field('strataUrl')}</div>
          ${field('strata')}
          ${field('budget')}
          ${field('budgetPause')}
        </section>
        <section id="step-keys" hidden>
          <h2>Keys workers inherit</h2>
          <p class="lead">CURSOR_API_KEY stays in a Cursor worker's environment when it is set. Claude keys work the same way. Leave a box blank to keep the saved value.</p>
          ${secretField('CURSOR_API_KEY')}
          ${secretField('ANTHROPIC_API_KEY')}
          ${secretField('CLAUDE_CODE_OAUTH_TOKEN')}
          ${secretField('STRATA_API_KEY')}
          ${secretField('AGENT_OFFICE_STRATA_KEY')}
        </section>
        <section id="step-https" hidden>
          <h2>HTTPS and voice</h2>
          <div class="grid">${field('tlsCert')}${field('tlsKey')}</div>
          ${field('selfSigned')}
          ${field('trustProxy')}
          ${field('turn')}
        </section>
        <section id="step-more" hidden>
          <h2>City, weather, webhook</h2>
          <div class="grid">${field('city')}${field('weather')}</div>
          ${field('realTimeSky')}
          ${field('webhook')}
        </section>
        <section id="step-run" hidden>
          <h2>Start or restart</h2>
          <div class="status"><span class="dot" id="run-dot-2"></span><span id="run-label-2">Checking…</span></div>
          <p class="note">Restart sends SIGTERM, so workers keep running for the next office. Stop sends the same close as Ctrl+C.</p>
          <p class="note">Saved settings apply the next time the office starts, including a plain <code>agent-office</code> with no flags.</p>
          <div class="actions">
            <button class="btn primary" id="start" type="button">Start office</button>
            <button class="btn" id="restart" type="button">Restart office</button>
            <button class="btn danger" id="stop" type="button">Stop office</button>
            <button class="btn" id="open-office" type="button">Open office</button>
          </div>
        </section>
        <div class="actions">
          <button class="btn" id="back" type="button">Back</button>
          <button class="btn primary" id="next" type="button">Next</button>
          <button class="btn" id="save" type="button">Save</button>
        </div>
      </main>
    </div>
  </div>
  <script>${WIZARD_JS}</script>
</body>
</html>`;
}
