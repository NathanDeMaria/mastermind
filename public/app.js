// The players' page. It only knows what the server tells it: the tile words
// and the groups already solved. Every guess is checked on the server.
const $ = (id) => document.getElementById(id);
const selected = new Set();
let state = null;
let busy = false;
let requestCount = 0;
let retryAt = 0;
let drawn = '';

async function call(path, body) {
  const id = ++requestCount;
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const reply = await res.json();
  $('offline').hidden = true;
  // Ignore a reply that a newer request has overtaken.
  if (id === requestCount) accept(reply.state);
  return reply;
}

function accept(next) {
  // A reset or retry: old selections and messages no longer apply.
  if (state && state.game !== next.game) selected.clear();
  if (state && (state.game !== next.game || state.status !== next.status)) say('');
  state = next;
  retryAt = performance.now() + next.retryInMs;
  for (const tile of selected) if (!next.tiles.includes(tile)) selected.delete(tile);
  render();
}

async function act(path, body) {
  if (busy) return null; // stops a double tap
  busy = true;
  render();
  try {
    return await call(path, body);
  } catch {
    // Safe to send again: the server never charges twice for the same guess.
    $('offline').hidden = false;
    return null;
  } finally {
    busy = false;
    render();
  }
}

const say = (text) => { $('message').textContent = text; };

// Black or white text, whichever is easier to read on a color.
function inkFor(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#14120e' : '#ffffff';
}

function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function drawBoard() {
  const key = JSON.stringify([state.game, state.solved.length, state.tiles]);
  if (key === drawn) return;
  const isNewGroup = drawn !== '' && state.solved.length > document.querySelectorAll('.group').length;
  drawn = key;
  const groups = state.solved.map((group, i) => {
    const el = make('div', `group${isNewGroup && i === state.solved.length - 1 ? ' new' : ''}`);
    if (group.items.join(', ').length > 45) el.classList.add('long');
    el.style.background = group.color;
    el.style.color = inkFor(group.color);
    el.append(make('h2', '', group.category), make('p', '', group.items.join(', ')));
    return el;
  });
  const tiles = state.tiles.map((word) => {
    const el = make('button', 'tile');
    el.type = 'button';
    el.dataset.word = word;
    const label = make('span', '', word);
    label.style.setProperty('--chars', Math.max(4, word.length / 2.3, ...word.split(' ').map((w) => w.length)));
    el.append(label);
    el.addEventListener('click', () => toggle(word));
    return el;
  });
  $('board').replaceChildren(...groups, ...tiles);
}

function toggle(word) {
  if (busy || state.status !== 'playing') return;
  if (selected.has(word)) selected.delete(word);
  else if (selected.size < 4) selected.add(word);
  else return;
  say('');
  render();
}

function render() {
  if (!state) return;
  const { messages: m, status } = state;
  const playing = status === 'playing';
  $('app').hidden = false;
  $('app').className = status;
  document.title = m.title;
  $('title').textContent = playing ? m.title : m.endTitle;
  $('intro').textContent = playing ? m.intro : m.endBody;

  drawBoard();
  for (const tile of document.querySelectorAll('.tile')) {
    tile.setAttribute('aria-pressed', selected.has(tile.dataset.word));
    tile.disabled = !playing;
  }

  $('play').hidden = !playing;
  $('mistakes-label').textContent = m.mistakes;
  if ($('pegs').children.length !== state.mistakeLimit) {
    $('pegs').replaceChildren(...Array.from({ length: state.mistakeLimit }, () => make('span', 'peg')));
  }
  [...$('pegs').children].forEach((peg, i) => peg.classList.toggle('used', i >= state.mistakesLeft));
  $('pegs').setAttribute('aria-label', `${state.mistakesLeft}`);

  $('submit').disabled = busy || selected.size !== 4;
  $('shuffle').disabled = busy;
  $('deselect').disabled = busy || selected.size === 0;
  drawRetry();
}

function drawRetry() {
  if (!state) return;
  const seconds = Math.ceil((retryAt - performance.now()) / 1000);
  $('retry').hidden = state.status !== 'lost';
  $('retry').disabled = busy || seconds > 0;
  $('retry').textContent = seconds > 0 ? state.messages.retryWait.replace('{seconds}', seconds) : state.messages.retryButton;
}

$('submit').addEventListener('click', async () => {
  if (selected.size !== 4) return;
  const reply = await act('/api/guess', { game: state.game, tiles: [...selected] });
  if (!reply) return;
  const m = state.messages;
  if (reply.result === 'correct') say(m.correct);
  else if (reply.result === 'already') say(m.alreadyGuessed);
  else if (reply.result === 'wrong' || reply.result === 'lost') {
    say(reply.oneAway ? m.oneAway : reply.result === 'wrong' ? m.wrong : '');
    for (const tile of document.querySelectorAll('.tile[aria-pressed=true]')) {
      tile.classList.add('shake');
      tile.addEventListener('animationend', () => tile.classList.remove('shake'), { once: true });
    }
  } else if (reply.result === 'stale' && state.status === 'playing') say(m.boardChanged); // a teammate got there first
  else say('');
});
$('shuffle').addEventListener('click', () => act('/api/shuffle', {}));
$('deselect').addEventListener('click', () => { selected.clear(); say(''); render(); });
$('retry').addEventListener('click', () => act('/api/retry', {}));

// Picks up host resets, and progress made on another device.
let timer;
async function poll() {
  clearTimeout(timer);
  if (!busy && !document.hidden) await call('/api/state').catch(() => { $('offline').hidden = false; });
  clearTimeout(timer);
  timer = setTimeout(poll, 2000);
}
// Catch up at once when a phone is unlocked.
document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
setInterval(drawRetry, 250);
poll();
