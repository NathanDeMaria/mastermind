import http from 'node:http';
import https from 'node:https';
import { setTimeout as sleep } from 'node:timers/promises';

const PLAIN = {
  ECONNREFUSED: 'Nothing is listening at that address and port',
  ENOTFOUND: 'That address could not be found',
  EAI_AGAIN: 'That address could not be looked up',
  EHOSTUNREACH: 'That device is not reachable on the network',
  ENETUNREACH: 'The network is not reachable',
  ECONNRESET: 'The connection was cut off',
};

/** Safe to show or log: keeps the server address, hides the secret path. */
export function redactUrl(url) {
  if (!url) return null;
  const u = new URL(url);
  return `${u.protocol}//${u.host}/…`;
}

/**
 * One POST. Outcomes:
 *   ok        - got a 2xx reply
 *   failed    - got any other reply
 *   not-sent  - never connected, so the action can't have run. Safe to retry.
 *   unknown   - connected, but no reply. The action may have run. Never retry.
 */
export function postOnce(url, body, timeoutMs) {
  return new Promise((resolve) => {
    const secure = url.startsWith('https:');
    const payload = JSON.stringify(body);
    let connected = false;
    let finished = false;
    const finish = (outcome, detail) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      req.destroy();
      resolve({ outcome, detail });
    };
    const lost = (why) => finish(connected ? 'unknown' : 'not-sent', why);

    // agent: false = a new connection each time, so "connected" is reliable.
    const req = (secure ? https : http).request(url, {
      method: 'POST',
      agent: false,
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) },
    });
    // Covers the whole call, including DNS lookup and connecting.
    const timer = setTimeout(() => lost(`No reply within ${timeoutMs / 1000}s`), timeoutMs);
    req.on('socket', (s) => s.once(secure ? 'secureConnect' : 'connect', () => { connected = true; }));
    req.on('response', (res) => {
      const ok = res.statusCode >= 200 && res.statusCode < 300;
      finish(ok ? 'ok' : 'failed', `HTTP ${res.statusCode}`);
    });
    req.on('error', (err) => lost(PLAIN[err.code] ?? err.code ?? 'Connection error'));
    req.end(payload);
  });
}

/** Sends a webhook, retrying only when nothing was sent. Returns the last result. */
export async function sendWebhook({ url, body, options, onAttempt, cancelled = () => false }) {
  for (let attempt = 1; ; attempt++) {
    onAttempt({ attempt, outcome: 'sending', detail: '' });
    const started = Date.now();
    const result = await postOnce(url, body, options.timeoutSeconds * 1000);
    onAttempt({ attempt, ...result, ms: Date.now() - started });
    if (result.outcome !== 'not-sent' || attempt >= options.maxAttempts) return result;
    await sleep(options.retryWaitSeconds * 1000);
    if (cancelled()) return { outcome: 'cancelled', detail: 'The game was reset before the retry' };
  }
}
