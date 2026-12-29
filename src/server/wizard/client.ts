/** Browser script for the local wizard. Talks only to this loopback server. */
export const WIZARD_JS = `
const token = document.querySelector('meta[name="wizard-token"]').content;
const steps = ['welcome', 'folders', 'network', 'access', 'agents', 'keys', 'https', 'more', 'run'];
let step = 0;
let state = null;

const $ = (id) => document.getElementById(id);

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { 'content-type': 'application/json', 'x-wizard-token': token, ...(opts.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || res.statusText);
  return body;
}

function show(i) {
  step = Math.max(0, Math.min(steps.length - 1, i));
  for (const name of steps) $('step-' + name).hidden = name !== steps[step];
  for (const btn of document.querySelectorAll('nav.steps button')) btn.classList.toggle('on', btn.dataset.step === steps[step]);
  $('back').disabled = step === 0;
  $('next').hidden = step === steps.length - 1;
}

function fill() {
  const s = state.settings || {};
  for (const el of document.querySelectorAll('[data-setting]')) {
    const key = el.dataset.setting;
    if (el.type === 'checkbox') el.checked = !!s[key];
    else el.value = s[key] ?? '';
  }
  for (const el of document.querySelectorAll('[data-secret]')) {
    const info = state.secrets[el.dataset.secret] || { set: false, hint: '' };
    el.value = '';
    el.placeholder = info.set ? 'Saved ' + info.hint + ' — type to replace' : 'Not set';
    const note = document.querySelector('[data-saved="' + el.dataset.secret + '"]');
    if (note) note.textContent = info.set ? 'Saved on this computer as ' + info.hint : 'Not saved yet';
  }
  const st = state.office;
  const label = st.running ? 'Office is running at ' + st.url : 'Office is stopped';
  for (const id of ['run-dot', 'run-dot-2']) $(id)?.classList.toggle('on', !!st.running);
  for (const id of ['run-label', 'run-label-2']) if ($(id)) $(id).textContent = label;
  $('open-office').disabled = !st.running;
}

async function refresh() {
  state = await api('/api/state');
  fill();
}

function collect() {
  const settings = {};
  for (const el of document.querySelectorAll('[data-setting]')) {
    settings[el.dataset.setting] = el.type === 'checkbox' ? el.checked : el.value.trim();
  }
  const secrets = {};
  const clearSecrets = [];
  for (const el of document.querySelectorAll('[data-secret]')) {
    if (el.value.trim()) secrets[el.dataset.secret] = el.value.trim();
  }
  for (const el of document.querySelectorAll('[data-clear]')) {
    if (el.checked) clearSecrets.push(el.dataset.clear);
  }
  return { settings, secrets, clearSecrets };
}

async function save() {
  $('error').textContent = '';
  state = await api('/api/settings', { method: 'POST', body: JSON.stringify(collect()) });
  fill();
}

async function act(path) {
  $('error').textContent = '';
  try {
    await save();
    state = await api(path, { method: 'POST', body: '{}' });
    fill();
  } catch (err) {
    $('error').textContent = err.message;
  }
}

document.querySelector('nav.steps').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-step]');
  if (btn) show(steps.indexOf(btn.dataset.step));
});
$('back').onclick = () => show(step - 1);
$('next').onclick = async () => { try { await save(); show(step + 1); } catch (err) { $('error').textContent = err.message; } };
$('save').onclick = () => save().catch((err) => { $('error').textContent = err.message; });
$('start').onclick = () => act('/api/start');
$('restart').onclick = () => act('/api/restart');
$('stop').onclick = () => act('/api/stop');
$('open-office').onclick = () => { if (state?.office?.url) window.open(state.office.url, '_blank'); };
$('close').onclick = () => window.close();
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close(); });

refresh().then(() => show(0)).catch((err) => { $('error').textContent = err.message; });
setInterval(() => refresh().catch(() => {}), 4000);
`;
