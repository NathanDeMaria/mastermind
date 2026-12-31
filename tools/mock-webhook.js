// A stand-in for Home Assistant. Prints every call instead of changing lights.
//   npm run mock            replies normally
//   npm run mock -- fail    replies with an error (HTTP 500)
//   npm run mock -- hang    never replies, to test timeouts
import http from 'node:http';
import { pathToFileURL } from 'node:url';

export function createMock({ mode = 'ok', print = () => {} } = {}) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    calls.push({ method: req.method, path: req.url, body: JSON.parse(body || '{}') });
    print(`#${calls.length} ${new Date().toLocaleTimeString()} ${req.method} ${req.url} ${body} -> ${server.mode}`);
    if (server.mode === 'hang') return;
    res.writeHead(server.mode === 'fail' ? 500 : 200).end();
  });
  server.mode = mode;
  server.calls = calls;
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2] ?? 'ok';
  if (!['ok', 'fail', 'hang'].includes(mode)) {
    console.error('Use: npm run mock -- ok | fail | hang');
    process.exit(1);
  }
  const port = Number(process.env.MOCK_PORT ?? 4000);
  const host = process.env.MOCK_HOST ?? '127.0.0.1';
  createMock({ mode, print: console.log }).listen(port, host, () => {
    console.log(`Practice webhook on http://${host}:${port} (mode: ${mode}). Waiting for calls...`);
  });
}
