const $ = (id) => document.getElementById(id);
const time = (ms) => new Date(ms).toLocaleTimeString();
let state = null;
let latest = 0;

const STATUS = { playing: 'Playing', won: 'Solved', lost: 'Locked after a loss' };
const ACTION = {
  idle: 'Not sent yet', started: 'Sending…', ok: 'Sent and accepted', off: 'Turned off',
  failed: 'FAILED', unknown: 'UNCERTAIN: no reply, check the room',
};
const OUTCOME = { ok: 'Accepted', failed: 'Rejected', 'not-sent': 'Could not connect', unknown: 'No reply (may have run)' };
const KIND = { solve: 'Solve', loss: 'Loss', manual: 'Manual', test: 'Test' };

async function call(path, body) {
  const id = ++latest;
  const res = await fetch(`/host/api/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body && JSON.stringify(body),
  });
  const reply = await res.json();
  $('offline').hidden = true;
  if (res.status === 401 && path !== 'login') showLogin();
  if (!res.ok) throw Object.assign(new Error(reply.error), { answered: true });
  if (reply.state && id === latest) { state = reply.state; render(); }
  return reply;
}

function showLogin() {
  state = null;
  document.title = 'Host';
  $('panel').hidden = true;
  if ($('login').hidden) { $('login').hidden = false; $('pin').focus(); }
}

function items(list, build) {
  return list.map((entry) => {
    const li = document.createElement('li');
    li.append(...build(entry));
    return li;
  });
}
const muted = (text) => Object.assign(document.createElement('span'), { textContent: text });

function render() {
  $('login').hidden = true;
  $('panel').hidden = false;
  const alerts = state.alerts.map((a) => `${time(a.at)}: ${a.message}`);
  if (state.saveFailed) alerts.push('The game can’t save to disk. Progress will be lost if the server restarts.');
  document.title = alerts.length ? '⚠ ALERT - Host' : 'Host';
  $('alerts').hidden = !alerts.length;
  $('alert-list').replaceChildren(...items(alerts, (a) => [a]));

  $('status').textContent = STATUS[state.status];
  const facts = {
    Attempt: state.attempt,
    'Groups solved': `${state.solved.length} of 4${state.solved.length ? ` (${state.solved.join(', ')})` : ''}`,
    Mistakes: `${state.mistakes} of ${state.mistakeLimit}`,
    'Solve action': ACTION[state.solveAction],
    'Loss action': ACTION[state.lossAction],
    'Game created': time(state.startedAt),
    'Webhook goes to': state.solveTarget,
  };
  if (state.endedAt) facts.Ended = time(state.endedAt);
  if (state.status === 'lost') facts['Retry opens in'] = `${Math.ceil(state.retryInMs / 1000)}s`;
  $('facts').replaceChildren(...Object.entries(facts).flatMap(([k, v]) => [
    Object.assign(document.createElement('dt'), { textContent: k }),
    Object.assign(document.createElement('dd'), { textContent: v }),
  ]));

  $('guesses').replaceChildren(...items(state.guesses, (g) =>
    [`${g.tiles.join(', ')} `, muted(g.correct ? 'correct' : g.oneAway ? 'one away' : 'wrong')]));
  $('log').replaceChildren(...items(state.log, (l) =>
    [`${KIND[l.kind]}, try ${l.attempt}: ${OUTCOME[l.outcome]} `, muted(`${l.detail}, ${l.ms}ms, ${time(l.at)}`)]));
}

function confirmFirst(text, yes) {
  $('confirm-text').textContent = text;
  $('confirm-yes').textContent = yes;
  $('confirm').returnValue = 'no';
  $('confirm').showModal();
  return new Promise((resolve) => {
    $('confirm').addEventListener('close', () => resolve($('confirm').returnValue === 'yes'), { once: true });
  });
}

const buttons = [$('reset'), $('life'), $('trigger'), $('test')];
async function run(path, waiting, done) {
  buttons.forEach((b) => { b.disabled = true; });
  $('result').textContent = waiting;
  try {
    const reply = await call(path, {});
    $('result').textContent = done ?? `${OUTCOME[reply.outcome]} (${reply.detail})`;
  } catch (err) {
    $('result').textContent = err.answered ? err.message : 'Can’t reach the game server.';
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
  }
}

$('reset').addEventListener('click', async () => {
  if (await confirmFirst('Start a new game? Players lose their progress. This does not undo the lights or plugs.', 'Reset Game')) {
    run('reset', 'Resetting…', 'New game ready.');
  }
});
$('life').addEventListener('click', () => run('life', 'Adding…', 'Extra life added for everyone.'));
$('trigger').addEventListener('click', async () => {
  if (await confirmFirst('Run the real solve action in the room now?', 'Trigger it')) run('trigger', 'Sending…');
});
$('test').addEventListener('click', async () => {
  if (state.testTarget || await confirmFirst('No TEST_WEBHOOK_URL is set, so this test runs the REAL solve action. Continue?', 'Run it')) {
    run('test', 'Sending…');
  }
});
$('dismiss').addEventListener('click', () => call('dismiss', {}).catch(() => {}));
$('logout').addEventListener('click', () => call('logout', {}).then(showLogin).catch(() => {}));
$('login').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('login-error').textContent = '';
  try {
    await call('login', { pin: $('pin').value });
    await call('state');
  } catch (err) {
    $('login-error').textContent = err.answered ? err.message : 'Can’t reach the game server.';
  }
  $('pin').value = '';
});

async function poll() {
  // Only ask while logged in (or on first load, to see if we already are).
  if ($('login').hidden) await call('state').catch((err) => { if (!err.answered) $('offline').hidden = false; });
  setTimeout(poll, 2000);
}
poll();
