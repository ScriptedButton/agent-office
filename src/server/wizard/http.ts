// Loopback-only HTTP for the desktop wizard. Not part of the office visitors open.
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import { wizardPage } from './page.js';
import { mergeSecrets, publicSecrets, readStore, saveStore, type WizardSettings } from './store.js';
import { officeStatus, restartOffice, startOffice, stopOffice } from './launch.js';

export interface WizardServer {
  url: string;
  host: string;
  port: number;
  token: string;
  close(): Promise<void>;
}

function loopback(addr: string | undefined): boolean {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let n = 0;
    req.on('data', (c) => {
      n += c.length;
      if (n > 64_000) {
        reject(new Error('too large'));
        req.destroy();
        return;
      }
      chunks.push(c as Buffer);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res: http.ServerResponse, status: number, body: unknown, type = 'application/json') {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(data);
}

async function statePayload() {
  const store = readStore();
  return { settings: store.settings, secrets: publicSecrets(store), office: await officeStatus() };
}

function asSettings(raw: unknown): WizardSettings {
  if (!raw || typeof raw !== 'object') return {};
  const src = raw as Record<string, unknown>;
  const out: WizardSettings = {};
  const texts = ['project', 'home', 'projects', 'port', 'host', 'agent', 'agentArgs', 'dshProfile', 'strataUrl', 'tlsCert', 'tlsKey', 'budget', 'maxWorkers', 'city', 'weather'] as const;
  for (const key of texts) if (typeof src[key] === 'string') out[key] = src[key].trim();
  for (const key of ['noOpen', 'strata', 'selfSigned', 'trustProxy', 'budgetPause', 'realTimeSky'] as const) {
    if (typeof src[key] === 'boolean') out[key] = src[key];
  }
  return out;
}

export async function startWizardServer(opts: { port?: number; token?: string } = {}): Promise<WizardServer> {
  const token = opts.token || randomBytes(24).toString('hex');
  const host = '127.0.0.1';
  const server = http.createServer(async (req, res) => {
    try {
      if (!loopback(req.socket.remoteAddress)) return send(res, 403, { error: 'local only' });
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        return send(res, 200, wizardPage(token), 'text/html; charset=utf-8');
      }
      const given = req.headers['x-wizard-token'];
      if (url.pathname.startsWith('/api/') && given !== token) return send(res, 401, { error: 'missing wizard token' });

      if (req.method === 'GET' && url.pathname === '/api/state') return send(res, 200, await statePayload());

      if (req.method === 'POST' && url.pathname === '/api/settings') {
        const body = JSON.parse((await readBody(req)) || '{}') as { settings?: unknown; secrets?: Record<string, unknown>; clearSecrets?: string[] };
        const current = readStore();
        saveStore({
          settings: { ...current.settings, ...asSettings(body.settings) },
          secrets: mergeSecrets(current.secrets, body.secrets ?? {}, body.clearSecrets ?? []),
        });
        return send(res, 200, await statePayload());
      }
      if (req.method === 'POST' && url.pathname === '/api/start') {
        await startOffice();
        return send(res, 200, await statePayload());
      }
      if (req.method === 'POST' && url.pathname === '/api/restart') {
        await restartOffice();
        return send(res, 200, await statePayload());
      }
      if (req.method === 'POST' && url.pathname === '/api/stop') {
        await stopOffice();
        return send(res, 200, await statePayload());
      }
      send(res, 404, { error: 'not found' });
    } catch (err) {
      send(res, 500, { error: (err as Error).message });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 0, host, () => resolve());
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : opts.port ?? 0;
  return {
    url: `http://${host}:${port}`,
    host,
    port,
    token,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}
