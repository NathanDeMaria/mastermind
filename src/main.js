import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanConfig, configProblems, loadConfigFile, readSecrets, secretProblems } from './config.js';
import { Room } from './room.js';
import { createServer } from './server.js';
import { Store } from './store.js';
import { redactUrl } from './webhook.js';

const root = fileURLToPath(new URL('..', import.meta.url));

function stop(title, lines) {
  console.error(`\n${title}\n${lines.map((l) => `  - ${l}`).join('\n')}\n`);
  process.exit(1);
}

try {
  process.loadEnvFile(join(root, '.env'));
} catch (err) {
  if (err.code !== 'ENOENT') stop('Could not read .env:', [err.message]);
  if (process.env.HOST_PIN === undefined) stop('There is no .env file yet.', ['Copy .env.example to .env, then set HOST_PIN in it.']);
}

const { file, config: raw } = await loadConfigFile(root)
  .catch((err) => stop('Could not read the config file. Look for a missing comma or quote:', [err.message]));
const secrets = readSecrets(process.env);
const problems = [...configProblems(raw).map((p) => `${file}: ${p}`), ...secretProblems(secrets, raw)];
if (problems.length) stop('Fix these before the game can start:', problems);

const room = new Room({ config: cleanConfig(raw), secrets, store: new Store(join(root, 'data')) });
const server = createServer(room);
server.on('error', (err) => stop('Could not start the server:', [
  err.code === 'EADDRINUSE' ? `Port ${secrets.port} is in use. Is the game already running? If not, change PORT in .env.` : err.message,
]));
server.listen(Number(secrets.port), () => {
  // A container can't see the address that phones use.
  const inDocker = Boolean(process.env.IN_DOCKER);
  const port = process.env.PUBLIC_PORT || secrets.port;
  const addresses = inDocker ? ['<this server\'s IP address>'] : Object.values(networkInterfaces()).flat()
    .filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address);
  console.log(`\nMastermind is running (puzzle from ${file}).`);
  for (const a of addresses.length ? addresses : ['localhost']) {
    console.log(`  Players: http://${a}:${port}\n  Admin:   http://${a}:${port}/admin`);
  }
  console.log(`  Solve webhook goes to ${redactUrl(secrets.solveUrl)}\n`);
});
