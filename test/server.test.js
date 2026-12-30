import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { A, B, C, D, WRONG, listen, setup, until } from './helpers.js';

const win = async (g) => { for (const x of [A, B, C]) await g.guess(x); return g.guess(D); };
const lose = async (g) => { let r; for (const x of WRONG) r = await g.guess(x); return r; };
const settled = (g) => until(() => !['idle', 'started'].includes(g.room.game.solveAction));
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('a win fires the action once, despite double taps, refreshes and restarts', async (t) => {
  const g = await setup(t);
  for (const x of [A, B, C]) await g.guess(x);
  const replies = await Promise.all(Array.from({ length: 10 }, () => g.guess(D)));
  assert.equal(replies.filter((r) => r.result === 'won').length, 1);
  await settled(g);
  for (let i = 0; i < 3; i++) assert.equal((await (await fetch(`${g.url}/api/state`)).json()).state.status, 'won');
  assert.equal(g.open().game.status, 'won');
  await pause(50);
  assert.equal(g.mock.calls.length, 1);
  assert.equal(g.mock.calls[0].method, 'POST');
  assert.equal(g.mock.calls[0].body.event, 'solved');
  assert.equal(g.room.game.solveAction, 'ok');
});

test('a double-tapped wrong guess costs one mistake', async (t) => {
  const g = await setup(t);
  await Promise.all([g.guess(WRONG[0]), g.guess(WRONG[0])]);
  assert.equal(g.room.game.mistakes, 1);
});

test('two phones submitting at once are handled one after the other', async (t) => {
  const g = await setup(t);
  // The same right answer: one counts, the other is free.
  const same = await Promise.all([g.guess(A), g.guess([...A].reverse())]);
  assert.deepEqual(same.map((r) => r.result).sort(), ['correct', 'stale']);
  assert.equal(g.room.game.mistakes, 0);
  // Two different wrong answers: both count.
  await Promise.all([g.guess(['B1', 'B2', 'C1', 'C2']), g.guess(['B1', 'B2', 'D1', 'D2'])]);
  assert.equal(g.room.game.mistakes, 2);
  // Two different wrong answers with one life left: the second changes nothing.
  await g.guess(['C1', 'C2', 'D1', 'D2']);
  const last = await Promise.all([g.guess(['B1', 'B3', 'C1', 'C3']), g.guess(['B1', 'B3', 'D1', 'D3'])]);
  assert.deepEqual(last.map((r) => r.result).sort(), ['locked', 'lost']);
  assert.equal(g.room.game.mistakes, 4);
});

test('an extra life from the host reopens the game, and the win still fires once', async (t) => {
  const g = await setup(t);
  const { cookie } = await g.post('/host/api/login', { pin: '4821' });
  assert.equal((await fetch(`${g.url}/admin`)).status, 200);
  await lose(g);
  assert.equal((await g.post('/host/api/life', {}, cookie)).body.state.status, 'playing');
  assert.equal((await win(g)).result, 'won');
  await settled(g);
  assert.equal((await g.post('/host/api/life', {}, cookie)).status, 409);
  assert.equal(g.mock.calls.length, 1);
});

test('a loss fires nothing by default, and a win after a retry fires once', async (t) => {
  const g = await setup(t);
  assert.equal((await lose(g)).result, 'lost');
  assert.equal((await g.post('/api/retry')).body.ok, false);
  await pause(50);
  assert.equal(g.mock.calls.length, 0);
  g.clock.ms += 60_000;
  assert.equal((await g.post('/api/retry')).body.ok, true);
  await win(g);
  await settled(g);
  assert.equal(g.mock.calls.length, 1);
});

test('the loss webhook fires once per loss when turned on', async (t) => {
  const g = await setup(t, { config: { lossWebhook: { enabled: true } } });
  await lose(g);
  await until(() => g.room.game.lossAction === 'ok');
  assert.deepEqual(g.mock.calls.map((c) => c.path), ['/loss']);
});

test('a rejected webhook still shows the win, alerts the host, and is not retried', async (t) => {
  const g = await setup(t, { mode: 'fail' });
  const reply = await win(g);
  assert.equal(reply.state.status, 'won');
  await settled(g);
  assert.equal(g.mock.calls.length, 1);
  assert.equal(g.room.game.solveAction, 'failed');
  assert.match(g.room.hostState().alerts[0].message, /HTTP 500/);
});

test('a hanging webhook times out and is not retried', async (t) => {
  const g = await setup(t, { mode: 'hang' });
  assert.equal((await win(g)).result, 'won');
  await settled(g);
  await pause(50);
  assert.equal(g.mock.calls.length, 1);
  assert.equal(g.room.game.solveAction, 'unknown');
  assert.equal(g.room.hostState().alerts.length, 1);
});

test('it retries when nothing is listening, and logs every try', async (t) => {
  const spare = http.createServer();
  const deadUrl = await listen(spare);
  await new Promise((r) => { spare.close(r); });
  const g = await setup(t, { secrets: { solveUrl: `${deadUrl}/secret-id` } });
  await win(g);
  await settled(g);
  assert.equal(g.room.game.solveAction, 'failed');
  assert.deepEqual(g.room.hostState().log.map((l) => l.outcome), ['not-sent', 'not-sent', 'not-sent']);
  const log = readFileSync(join(g.dir, 'webhook.log'), 'utf8');
  assert.equal(log.match(/"not-sent"/g).length, 3);
  assert.doesNotMatch(log, /secret-id/);
});

test('a restart mid-send does not send again and alerts the host', async (t) => {
  const g = await setup(t, { mode: 'hang', config: { webhook: { timeoutSeconds: 1, maxAttempts: 3, retryWaitSeconds: 0 } } });
  await win(g);
  await until(() => g.mock.calls.length === 1);
  const restarted = g.open();
  assert.equal(restarted.game.solveAction, 'unknown');
  assert.equal(restarted.hostState().alerts.length, 1);
  assert.equal(g.mock.calls.length, 1);
});

test('progress survives a restart, and a damaged save does not stop the game', async (t) => {
  const g = await setup(t);
  await g.guess(A);
  await g.guess(WRONG[3]);
  assert.deepEqual(g.open().playerState(), g.room.playerState());
  writeFileSync(join(g.dir, 'game.json'), '{oops');
  const reopened = g.open();
  assert.equal(reopened.game.status, 'playing');
  assert.equal(reopened.hostState().alerts.length, 1);
});

test('a guess from before a reset does not count', async (t) => {
  const g = await setup(t);
  const { game } = g.room.playerState();
  g.room.reset();
  assert.equal((await g.post('/api/guess', { game, tiles: WRONG[0] })).body.result, 'stale');
  assert.equal(g.room.game.mistakes, 0);
});

test('players never receive answers or secrets', async (t) => {
  const g = await setup(t);
  const pages = ['/', '/app.js', '/style.css', '/theme.css', '/host', '/host.js', '/api/state'];
  const text = (await Promise.all(pages.map(async (p) => (await fetch(g.url + p)).text()))).join('\n');
  assert.doesNotMatch(text, /Secret [ABCD]|secret-id|4821/);
  for (const p of ['/config.js', '/.env', '/../config.js', '/%2e%2e/.env', '/data/game.json', '/src/main.js']) {
    assert.equal((await fetch(g.url + p)).status, 404, p);
  }
});

test('the host page needs the PIN, and locks out guessing', async (t) => {
  const g = await setup(t);
  for (const p of ['reset', 'life', 'trigger', 'test', 'dismiss']) assert.equal((await g.post(`/host/api/${p}`)).status, 401);
  assert.equal((await fetch(`${g.url}/host/api/state`)).status, 401);
  for (let i = 0; i < 5; i++) assert.equal((await g.post('/host/api/login', { pin: '0000' })).status, 401);
  assert.equal((await g.post('/host/api/login', { pin: '4821' })).status, 429);
  assert.equal(g.mock.calls.length, 0);
});

test('host reset, manual trigger and test webhook work', async (t) => {
  const g = await setup(t);
  const { cookie } = await g.post('/host/api/login', { pin: '4821' });
  await win(g);
  await settled(g);
  assert.equal((await g.post('/host/api/reset', {}, cookie)).body.state.status, 'playing');
  assert.equal((await g.post('/host/api/trigger', {}, cookie)).body.outcome, 'ok');
  assert.equal((await g.post('/host/api/test', {}, cookie)).body.outcome, 'ok');
  assert.deepEqual(g.mock.calls.map((c) => c.path), ['/secret-id', '/secret-id', '/test']);
  await win(g); // a new game may fire again
  await settled(g);
  assert.equal(g.mock.calls.length, 4);
});

test('a double-tapped manual trigger sends once', async (t) => {
  const g = await setup(t);
  const { cookie } = await g.post('/host/api/login', { pin: '4821' });
  const replies = await Promise.all([1, 2].map(() => g.post('/host/api/trigger', {}, cookie)));
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
  assert.equal(g.mock.calls.length, 1);
});
