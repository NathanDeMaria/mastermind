import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_EXTRA_LIVES, addLife, guess, newGame, playerView, retry, retryInMs, shuffleTiles } from '../src/game.js';
import { A, B, C, D, WRONG, testConfig } from './helpers.js';

const config = testConfig();
const start = () => newGame(config, 0);
const play = (game, tiles, now = 0) => guess(game, config, tiles, now);

test('starts with all 16 tiles', () => {
  assert.deepEqual([...start().order].sort(), [...A, ...B, ...C, ...D].sort());
});

test('a correct guess locks the group and costs nothing', () => {
  const game = start();
  assert.equal(play(game, ['A3', 'A1', 'A4', 'A2']).result, 'correct');
  const view = playerView(game, config, 0);
  assert.equal(view.solved[0].category, 'Secret A');
  assert.equal(view.solved[0].color, '#336699');
  assert.equal(view.tiles.length, 12);
  assert.equal(view.mistakesLeft, 4);
});

test('solving all four groups wins', () => {
  const game = start();
  assert.deepEqual([A, B, C, D].map((g) => play(game, g).result), ['correct', 'correct', 'correct', 'won']);
});

test('3 of 4 is one away and costs a mistake', () => {
  const game = start();
  assert.deepEqual(play(game, ['A1', 'A2', 'A3', 'B1']), { result: 'wrong', oneAway: true });
  assert.equal(game.mistakes, 1);
});

test('2+2, 2+1+1 and 1+1+1+1 are not one away', () => {
  for (const tiles of [['A1', 'A2', 'B1', 'B2'], ['A1', 'A2', 'B1', 'C1'], ['A1', 'B1', 'C1', 'D1']]) {
    assert.deepEqual(play(start(), tiles), { result: 'wrong', oneAway: false });
  }
});

test('repeating a wrong guess, in any order, is free', () => {
  const game = start();
  play(game, ['A1', 'A2', 'A3', 'B1']);
  assert.equal(play(game, ['B1', 'A3', 'A2', 'A1']).result, 'already');
  assert.equal(game.mistakes, 1);
});

test('the 4th mistake locks the board without revealing answers', () => {
  const game = start();
  assert.deepEqual(WRONG.map((g) => play(game, g).result), ['wrong', 'wrong', 'wrong', 'lost']);
  assert.equal(play(game, A).result, 'locked');
  const view = playerView(game, config, 0);
  assert.equal(view.mistakesLeft, 0);
  assert.equal(view.messages.endTitle, config.messages.lossTitle);
  assert.doesNotMatch(JSON.stringify(view), /Secret/);
});

test('bad guesses are refused and cost nothing', () => {
  const game = start();
  for (const bad of [undefined, 'A1', [], ['A1', 'A2', 'A3'], [...A, 'B1'], ['A1', 'A1', 'A2', 'A3'], ['A1', 'A2', 'A3', 'nope'], [1, 2, 3, 4]]) {
    assert.equal(play(game, bad).result, 'invalid');
  }
  assert.equal(game.mistakes, 0);
});

test('retry opens only after the delay, with a fresh board', () => {
  const game = start();
  play(game, D);
  WRONG.filter((g) => !g.includes('D1')).concat([['A1', 'B1', 'C1', 'C2']]).forEach((g) => play(game, g, 5000));
  assert.equal(game.status, 'lost');
  assert.equal(retryInMs(game, config, 5000), 60_000);
  assert.equal(retry(game, config, 64_999), false);
  assert.equal(retry(game, config, 65_000), true);
  assert.equal(game.status, 'playing');
  assert.equal(game.mistakes, 0);
  assert.equal(game.order.length, 16);
  assert.equal(play(game, WRONG[0]).result, 'wrong'); // old guesses are forgotten
});

test('retry reshuffles, and does nothing mid-game', () => {
  const game = start();
  assert.equal(retry(game, config, 1e9), false);
  const before = game.order.join();
  WRONG.forEach((g) => play(game, g));
  retry(game, config, 60_000);
  assert.notEqual(game.order.join(), before); // 1 in 16! chance of a false alarm
});

test('an extra life allows one more mistake', () => {
  const game = start();
  assert.equal(addLife(game), true);
  assert.equal(playerView(game, config, 0).mistakesLeft, 5);
  assert.deepEqual(WRONG.map((g) => play(game, g).result), ['wrong', 'wrong', 'wrong', 'wrong']);
  assert.equal(play(game, ['A1', 'B1', 'C1', 'D1']).result, 'lost');
});

test('an extra life after a loss reopens the same board', () => {
  const game = start();
  play(game, ['C1', 'C2', 'C3', 'C4']);
  [['A1', 'A2', 'B1', 'B2'], ['A1', 'A2', 'D1', 'D2'], ['A1', 'B1', 'B2', 'D1'], ['A1', 'A2', 'B1', 'D1']].forEach((g) => play(game, g));
  assert.equal(game.status, 'lost');
  addLife(game);
  const view = playerView(game, config, 0);
  assert.deepEqual([view.status, view.mistakesLeft, view.solved.length, view.retryInMs], ['playing', 1, 1, 0]);
  assert.equal(play(game, ['A1', 'A2', 'B1', 'B2']).result, 'already');
});

test('extra lives are capped, end with a retry, and are refused after a win', () => {
  const game = start();
  for (let i = 0; i < MAX_EXTRA_LIVES; i++) assert.equal(addLife(game), true);
  assert.equal(addLife(game), false);
  game.status = 'lost';
  game.endedAt = 0;
  retry(game, config, 60_000);
  assert.equal(playerView(game, config, 0).mistakesLeft, 4);
  [A, B, C, D].forEach((g) => play(game, g));
  assert.equal(addLife(game), false);
});

test('shuffle keeps the same tiles', () => {
  const game = start();
  const before = [...game.order].sort();
  shuffleTiles(game);
  assert.deepEqual([...game.order].sort(), before);
});

test('the mistake limit is configurable', () => {
  const strict = testConfig({ mistakeLimit: 1 });
  assert.equal(guess(newGame(strict, 0), strict, WRONG[0], 0).result, 'lost');
});

test('the win message stays secret until the win', () => {
  assert.doesNotMatch(JSON.stringify(playerView(start(), config, 0)), new RegExp(config.messages.winBody));
});
