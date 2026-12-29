/** Desktop wizard look: the office's paper, ink and accent, laid out as a local app window. */
export const WIZARD_CSS = `
:root {
  --ink: #2b2d42;
  --paper: #fffaf3;
  --paper-2: #fff1de;
  --accent: #ff8a5b;
  --muted: #7a6f65;
  --good: #06d6a0;
  --bad: #ef476f;
  --shadow: 0 4px 0 var(--ink);
  --radius: 16px;
  --font: 'Nunito', ui-rounded, 'SF Pro Rounded', system-ui, sans-serif;
}
* { box-sizing: border-box; }
html, body { margin: 0; min-height: 100%; background: #bfe3ff; color: var(--ink); font-family: var(--font); }
body { padding: 24px; }
.app {
  max-width: 920px; margin: 0 auto; background: var(--paper);
  border: 3px solid var(--ink); border-radius: 20px; box-shadow: var(--shadow);
  min-height: calc(100vh - 48px); display: flex; flex-direction: column;
}
header.app-head {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 16px 20px; border-bottom: 3px solid var(--ink); background: var(--paper-2);
  border-radius: 17px 17px 0 0;
}
header h1 { margin: 0; font-size: 22px; }
header p { margin: 4px 0 0; color: var(--muted); font-weight: 700; font-size: 13px; }
.close {
  width: 40px; height: 40px; border: 3px solid var(--ink); border-radius: 12px;
  background: #fff; font-size: 20px; font-weight: 900; cursor: pointer; box-shadow: 0 3px 0 var(--ink);
}
.layout { display: grid; grid-template-columns: 220px 1fr; flex: 1; }
nav.steps { padding: 16px; border-right: 3px solid var(--ink); display: flex; flex-direction: column; gap: 8px; }
nav.steps button {
  text-align: left; border: 3px solid var(--ink); border-radius: 12px; background: #fff;
  padding: 8px 10px; font: inherit; font-weight: 800; cursor: pointer;
}
nav.steps button.on { background: var(--accent); color: #fff; }
main { padding: 20px; }
h2 { margin: 0 0 8px; }
.lead { color: var(--muted); font-weight: 700; margin: 0 0 16px; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
label.field { display: flex; flex-direction: column; gap: 4px; font-weight: 800; font-size: 13px; }
label.field span.hint { font-weight: 600; color: var(--muted); }
input, select, textarea {
  font: inherit; font-weight: 700; padding: 8px 10px; border: 3px solid var(--ink);
  border-radius: 12px; background: #fff;
}
.check { display: flex; align-items: center; gap: 8px; font-weight: 800; margin: 8px 0; }
.status {
  display: flex; gap: 10px; align-items: center; padding: 10px 12px; border: 3px solid var(--ink);
  border-radius: 12px; background: #fff; margin-bottom: 16px; font-weight: 800;
}
.dot { width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--ink); background: #ccc; }
.dot.on { background: var(--good); }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
.btn {
  display: inline-flex; align-items: center; padding: 8px 12px; font: inherit; font-weight: 800;
  border: 3px solid var(--ink); border-radius: 12px; background: #fff; cursor: pointer;
  box-shadow: 0 3px 0 var(--ink);
}
.btn.primary { background: var(--accent); color: #fff; }
.btn.danger { background: var(--bad); color: #fff; }
.btn:disabled { opacity: .5; cursor: default; }
[hidden] { display: none !important; }
.note { font-size: 13px; font-weight: 700; color: var(--muted); }
.secret-row { display: flex; gap: 8px; align-items: center; }
.secret-row input { flex: 1; }
.saved { font-size: 12px; font-weight: 800; color: var(--muted); }
.err { color: var(--bad); font-weight: 800; }
@media (max-width: 720px) {
  .layout { grid-template-columns: 1fr; }
  nav.steps { flex-direction: row; flex-wrap: wrap; border-right: 0; border-bottom: 3px solid var(--ink); }
  .grid { grid-template-columns: 1fr; }
}
`;
