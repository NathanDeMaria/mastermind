import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import defaults from '../config.js';
import { Room } from '../src/room.js';
import { Store } from '../src/store.js';
import { createServer } from '../src/server.js';
import { createMock } from '../tools/mock-webhook.js';

// Its own puzzle, so editing config.js never breaks the tests.
const group = (name) => ({ category: `Secret ${name}`, color: '#336699', items: [1, 2, 3, 4].map((n) => `${name}${n}`) });
export const testConfig = (extra = {}) => ({
  ...structuredClone(defaults),
  groups: ['A', 'B', 'C', 'D'].map(group),
  mistakeLimit: 4,
  retryDelaySeconds: 60,
  webhook: { timeoutSeconds: 0.2, maxAttempts: 3, retryWaitSeconds: 0.01 },
  lossWebhook: { enabled: false },
  ...extra,
});

export const A = ['A1', 'A2', 'A3', 'A4'];
export const B = ['B1', 'B2', 'B3', 'B4'];
export const C = ['C1', 'C2', 'C3', 'C4'];
export const D = ['D1', 'D2', 'D3', 'D4'];
export const WRONG = [
  ['A1', 'A2', 'B1', 'B2'], ['A1', 'A2', 'C1', 'C2'], ['A1', 'A2', 'D1', 'D2'], ['B1', 'B2', 'C1', 'C2'],
];

export const listen = (server) => new Promise((r) => { server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${server.address().port}`)); });

export async function until(check) {
  for (let i = 0; i < 300; i++) {
    if (check()) return;
    await new Promise((r) => { setTimeout(r, 10); });
  }
  throw new Error('Timed out waiting');
}

export async function setup(t, { config, mode, secrets } = {}) {
  const mock = createMock({ mode });
  const mockUrl = await listen(mock);
  const clock = { ms: 1_000_000 };
  const options = {
    config: testConfig(config),
    secrets: { hostPin: '4821', solveUrl: `${mockUrl}/secret-id`, lossUrl: `${mockUrl}/loss`, testUrl: `${mockUrl}/test`, ...secrets },
    now: () => clock.ms,
    print: () => {},
  };
  const dir = mkdtempSync(join(tmpdir(), 'mastermind-'));
  const open = () => new Room({ ...options, store: new Store(dir) }); // call again to simulate a restart
  const room = open();
  const server = createServer(room, { print: () => {} });
  const url = await listen(server);
  t.after(() => { for (const s of [mock, server]) { s.closeAllConnections(); s.close(); } });

  const post = async (path, body = {}, cookie = '') => {
    const res = await fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
  };
  const guess = async (tiles) => (await post('/api/guess', { game: room.playerState().game, tiles })).body;
  return { room, mock, clock, url, post, guess, open, dir };
}
