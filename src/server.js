import http from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HostAuth } from './auth.js';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2' };
const HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'self'",
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Only files found here at startup can be served, so no request can reach
// config or .env.
function publicFiles() {
  const files = new Map();
  for (const dir of ['', 'fonts/']) {
    for (const name of readdirSync(join(PUBLIC, dir))) {
      const type = TYPES[extname(name)];
      if (type) files.set(`/${dir}${name}`, { type, body: readFileSync(join(PUBLIC, dir, name)) });
    }
  }
  files.set('/', files.get('/index.html'));
  files.set('/host', files.get('/host.html'));
  files.set('/admin', files.get('/host.html'));
  return files;
}

function themeCss(theme) {
  const vars = Object.entries(theme).filter(([, v]) => /^#[0-9a-f]{6}$/i.test(v))
    .map(([k, v]) => `--${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${v}`);
  return `:root{${vars.join(';')}}`;
}

async function readJson(req) {
  // Browsers can't send this type from another site without permission.
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) throw new HttpError(415, 'Send JSON.');
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 4096) throw new HttpError(413, 'Too large.');
  }
  try {
    const body = JSON.parse(text || '{}');
    if (body && typeof body === 'object') return body;
  } catch { /* reported below */ }
  throw new HttpError(400, 'That was not valid JSON.');
}

export function createServer(room, { print = console.log } = {}) {
  const files = publicFiles();
  files.set('/theme.css', { type: TYPES['.css'], body: themeCss(room.config.theme) });
  const auth = new HostAuth(room.secrets.hostPin);

  const player = {
    'GET /api/state': () => ({ state: room.playerState() }),
    'POST /api/guess': (body) => {
      // A guess made on a board that has since been reset must not count.
      const outcome = room.isCurrent(body.game) ? room.guess(body.tiles) : { result: 'stale' };
      return { ...outcome, state: room.playerState() };
    },
    'POST /api/shuffle': () => { room.shuffle(); return { state: room.playerState() }; },
    'POST /api/retry': () => ({ ok: room.retry(), state: room.playerState() }),
  };

  const sendFor = (kind) => async () => {
    const result = await room.hostSend(kind);
    if (!result) throw new HttpError(409, 'A webhook is already being sent. Wait for it to finish.');
    return { ...result, state: room.hostState() };
  };
  const host = {
    'GET /host/api/state': () => ({ state: room.hostState() }),
    'POST /host/api/reset': () => { room.reset(); return { state: room.hostState() }; },
    'POST /host/api/life': () => {
      if (!room.addLife()) throw new HttpError(409, 'No life added: the game is already solved, or this attempt has the most extra lives allowed.');
      return { state: room.hostState() };
    },
    'POST /host/api/trigger': sendFor('manual'),
    'POST /host/api/test': sendFor('test'),
    'POST /host/api/dismiss': () => { room.dismissAlerts(); return { state: room.hostState() }; },
  };

  const cookie = (value, age) => `mm_host=${value}; Path=/host; HttpOnly; SameSite=Strict; Max-Age=${age}`;

  async function handle(req, res) {
    const path = req.url.split('?')[0];
    const route = `${req.method} ${path}`;
    const json = (status, body, headers = {}) => {
      res.writeHead(status, { ...HEADERS, 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(body));
    };

    if (req.method === 'GET' && files.has(path)) {
      const file = files.get(path);
      res.writeHead(200, { ...HEADERS, 'content-type': file.type });
      return res.end(file.body);
    }
    if (route === 'POST /host/api/login') {
      const result = auth.login((await readJson(req)).pin, req.socket.remoteAddress);
      if (result.error) throw new HttpError(result.status, result.error);
      return json(200, { ok: true }, { 'set-cookie': cookie(result.token, 43200) });
    }
    if (path.startsWith('/host/api/') && !auth.check(req.headers.cookie)) throw new HttpError(401, 'Enter the PIN.');
    if (route === 'POST /host/api/logout') {
      auth.logout(req.headers.cookie);
      return json(200, { ok: true }, { 'set-cookie': cookie('', 0) });
    }
    const action = (Object.hasOwn(player, route) && player[route]) || (Object.hasOwn(host, route) && host[route]);
    if (!action) throw new HttpError(404, 'Not found.');
    return json(200, await action(req.method === 'POST' ? await readJson(req) : {}));
  }

  return http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (!err.status) print(`Error: ${err.stack}`);
      if (res.headersSent) return res.destroy();
      res.writeHead(err.status ?? 500, { ...HEADERS, 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: err.status ? err.message : 'Something went wrong on the server.' }));
    });
  });
}
