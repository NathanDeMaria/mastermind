// The rules of the game. No network, no disk: every function takes the saved
// game and changes it in place, which keeps the rules easy to test.
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { normalize } from './config.js';

export function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Changes whenever the puzzle does, so an old saved game is never mixed with a new puzzle. */
export const puzzleFingerprint = (config) =>
  createHash('sha256').update(JSON.stringify(config.groups.map((g) => [g.category, g.items]))).digest('hex');

/** Most lives a host can add in one attempt. */
export const MAX_EXTRA_LIVES = 6;
export const mistakeLimit = (game, config) => config.mistakeLimit + game.extraLives;

const allTiles = (config) => config.groups.flatMap((g) => g.items);
const freshAttempt = (config) => ({
  status: 'playing', // playing | won | lost
  order: shuffled(allTiles(config)),
  solved: [], // group numbers, in the order they were found
  mistakes: 0,
  extraLives: 0,
  guesses: [],
  endedAt: null,
  lossAction: 'idle',
});

export function newGame(config, now) {
  return {
    id: randomUUID(),
    puzzle: puzzleFingerprint(config),
    attempt: 1,
    startedAt: now,
    // idle | started | ok | failed | unknown. Leaves "idle" once per game, ever.
    solveAction: 'idle',
    ...freshAttempt(config),
  };
}

/** Returns { result, oneAway? }. Results that cost a mistake: "wrong" and "lost". */
export function guess(game, config, tiles, now) {
  if (game.status !== 'playing') return { result: 'locked' };
  if (!Array.isArray(tiles) || tiles.length !== 4 || !tiles.every((t) => typeof t === 'string')) {
    return { result: 'invalid' };
  }
  const keys = tiles.map(normalize);
  if (new Set(keys).size !== 4) return { result: 'invalid' };

  const groupOf = keys.map((key) => config.groups.findIndex((g) => g.items.some((i) => normalize(i) === key)));
  if (groupOf.includes(-1)) return { result: 'invalid' };
  // A double-tapped correct guess lands here the second time.
  if (groupOf.some((g) => game.solved.includes(g))) return { result: 'stale' };

  const key = [...keys].sort().join('|');
  if (game.guesses.some((g) => g.key === key)) return { result: 'already' };

  const best = Math.max(...groupOf.map((g) => groupOf.filter((x) => x === g).length));
  const record = { key, tiles: [...tiles], at: now, correct: best === 4, oneAway: best === 3 };
  game.guesses.push(record);

  if (record.correct) {
    const group = groupOf[0];
    game.solved.push(group);
    game.order = game.order.filter((t) => !config.groups[group].items.includes(t));
    if (game.solved.length < 4) return { result: 'correct' };
    game.status = 'won';
    game.endedAt = now;
    return { result: 'won' };
  }

  game.mistakes += 1;
  if (game.mistakes < mistakeLimit(game, config)) return { result: 'wrong', oneAway: record.oneAway };
  game.status = 'lost';
  game.endedAt = now;
  return { result: 'lost', oneAway: record.oneAway };
}

export function shuffleTiles(game) {
  if (game.status === 'playing') game.order = shuffled(game.order);
}

export function retryInMs(game, config, now) {
  if (game.status !== 'lost') return 0;
  const total = config.retryDelaySeconds * 1000;
  // Clamped so a computer clock that jumps backwards can't lock players out.
  return Math.min(total, Math.max(0, game.endedAt + total - now));
}

/** Starts another attempt at the same game. Returns false if it's too soon. */
export function retry(game, config, now) {
  if (game.status !== 'lost' || retryInMs(game, config, now) > 0) return false;
  Object.assign(game, freshAttempt(config), { attempt: game.attempt + 1 });
  return true;
}

/** Adds one life. If the board is locked, it reopens where players left off. */
export function addLife(game) {
  if (game.status === 'won' || game.extraLives >= MAX_EXTRA_LIVES) return false;
  game.extraLives += 1;
  if (game.status === 'lost') Object.assign(game, { status: 'playing', endedAt: null, lossAction: 'idle' });
  return true;
}

/** What the players' browser may see. Unsolved categories must never appear here. */
export function playerView(game, config, now) {
  const m = config.messages;
  const { winTitle, winBody, lossTitle, lossBody, ...messages } = m;
  if (game.status === 'won') Object.assign(messages, { endTitle: winTitle, endBody: winBody });
  if (game.status === 'lost') Object.assign(messages, { endTitle: lossTitle, endBody: lossBody });
  return {
    game: `${game.id}:${game.attempt}`,
    status: game.status,
    tiles: game.order,
    solved: game.solved.map((i) => ({
      category: config.groups[i].category,
      color: config.groups[i].color,
      items: config.groups[i].items,
    })),
    mistakeLimit: mistakeLimit(game, config),
    mistakesLeft: Math.max(0, mistakeLimit(game, config) - game.mistakes),
    retryInMs: retryInMs(game, config, now),
    messages,
  };
}
