// Ties the rules to saving and the smart home. Both pages talk to this.
import { randomUUID } from 'node:crypto';
import * as rules from './game.js';
import { redactUrl, sendWebhook } from './webhook.js';

const LABEL = { solve: 'Solve action', loss: 'Loss action', manual: 'Manual trigger', test: 'Webhook test' };

export class Room {
  constructor({ config, secrets, store, now = Date.now, print = console.log }) {
    Object.assign(this, { config, secrets, store, now, print });
    this.hostBusy = false;
    this.saveFailed = false;

    const { saved, damaged } = store.load();
    this.data = saved ?? { game: null, alerts: [], log: [] };
    if (damaged) this.alert('The saved game was damaged, so a new game was started.');

    const game = this.data.game;
    if (game?.puzzle !== rules.puzzleFingerprint(config)) {
      if (game) this.print('The puzzle changed since the last run: starting a new game.');
      this.data.game = rules.newGame(config, now());
    }
    // The server stopped while a webhook was in flight. It may have run, so don't resend it.
    for (const [kind, field] of [['solve', 'solveAction'], ['loss', 'lossAction']]) {
      if (this.game[field] === 'started') {
        this.game[field] = 'unknown';
        this.alert(`${LABEL[kind]}: the server stopped while sending it. Check the room.`);
      }
    }
    this.save();
  }

  get game() { return this.data.game; }

  save() {
    try {
      this.store.save(this.data);
      this.saveFailed = false;
    } catch (err) {
      // Keep the game playable; the host page shows the problem.
      this.saveFailed = true;
      this.print(`Could not save the game: ${err.message}`);
    }
  }

  alert(message) {
    this.data.alerts = [...this.data.alerts, { id: randomUUID(), at: this.now(), message }].slice(-10);
    this.print(`ALERT: ${message}`);
  }

  // ---- Players ----

  playerState() { return rules.playerView(this.game, this.config, this.now()); }

  isCurrent(token) { return token === `${this.game.id}:${this.game.attempt}`; }

  guess(tiles) {
    const outcome = rules.guess(this.game, this.config, tiles, this.now());
    const fireSolve = outcome.result === 'won' && this.game.solveAction === 'idle';
    const fireLoss = outcome.result === 'lost' && this.config.lossWebhook.enabled;
    // Mark it started and save BEFORE sending, so nothing can send it again:
    // not a double tap, a refresh, or a restart.
    if (fireSolve) this.game.solveAction = 'started';
    if (fireLoss) this.game.lossAction = 'started';
    this.save();
    if (fireSolve) this.fireForGame('solve', this.secrets.solveUrl, 'solveAction');
    if (fireLoss) this.fireForGame('loss', this.secrets.lossUrl, 'lossAction');
    return outcome;
  }

  shuffle() { rules.shuffleTiles(this.game); this.save(); }

  retry() {
    const ok = rules.retry(this.game, this.config, this.now());
    if (ok) this.save();
    return ok;
  }

  // ---- Webhooks ----

  async fireForGame(kind, url, field) {
    const { game } = this;
    const { attempt } = game;
    const isSame = () => this.game === game && game.attempt === attempt;
    const result = await this.send(kind, url, () => !isSame());
    if (result.outcome === 'cancelled') return;
    if (isSame()) game[field] = result.outcome === 'not-sent' ? 'failed' : result.outcome;
    this.save();
  }

  async send(kind, url, cancelled) {
    const event = { solve: 'solved', manual: 'solved', loss: 'lost', test: 'test' }[kind];
    const result = await sendWebhook({
      url,
      body: { source: 'mastermind', event, manual: kind === 'manual' },
      options: this.config.webhook,
      cancelled,
      onAttempt: (entry) => this.logAttempt({ at: this.now(), kind, ...entry }),
    });
    if (['failed', 'not-sent', 'unknown'].includes(result.outcome)) {
      const advice = result.outcome === 'unknown'
        ? 'It may or may not have run. Check the room before triggering it again.'
        : 'It did not go through.';
      this.alert(`${LABEL[kind]}: ${result.detail}. ${advice}`);
    }
    this.save();
    return result;
  }

  logAttempt(entry) {
    this.print(`[webhook] ${entry.kind} try ${entry.attempt}: ${entry.outcome} ${entry.detail}`.trim());
    if (entry.outcome !== 'sending') this.data.log = [...this.data.log, entry].slice(-30);
    try { this.store.log(entry); } catch (err) { this.print(`Could not write webhook.log: ${err.message}`); }
  }

  // ---- Host ----

  hostState() {
    const { game, config, secrets } = this;
    return {
      status: game.status,
      attempt: game.attempt,
      startedAt: game.startedAt,
      endedAt: game.endedAt,
      solved: game.solved.map((i) => config.groups[i].category),
      mistakes: game.mistakes,
      mistakeLimit: rules.mistakeLimit(game, config),
      retryInMs: rules.retryInMs(game, config, this.now()),
      guesses: game.guesses.map(({ tiles, at, correct, oneAway }) => ({ tiles, at, correct, oneAway })),
      solveAction: game.solveAction,
      lossAction: config.lossWebhook.enabled ? game.lossAction : 'off',
      solveTarget: redactUrl(secrets.solveUrl),
      testTarget: redactUrl(secrets.testUrl),
      alerts: this.data.alerts,
      saveFailed: this.saveFailed,
      log: [...this.data.log].reverse(),
    };
  }

  reset() {
    this.data.game = rules.newGame(this.config, this.now());
    this.save();
  }

  addLife() {
    const ok = rules.addLife(this.game);
    if (ok) this.save();
    return ok;
  }

  dismissAlerts() { this.data.alerts = []; this.save(); }

  /** kind: "manual" or "test". Returns null if something is already being sent. */
  async hostSend(kind) {
    if (this.hostBusy || this.game.solveAction === 'started') return null;
    this.hostBusy = true;
    try {
      return await this.send(kind, kind === 'test' ? this.secrets.testUrl || this.secrets.solveUrl : this.secrets.solveUrl);
    } finally {
      this.hostBusy = false;
    }
  }
}
