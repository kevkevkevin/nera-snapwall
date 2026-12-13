// One-time, loopback-only key entry. The key is never logged or echoed.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const token = randomBytes(24).toString('hex');
const path = new URL('../.env.local', import.meta.url);
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    if (req.url !== `/${token}`) { res.writeHead(404).end(); return; }
    if (req.method === 'GET') {
      res.setHeader('Content-Type','text/html; charset=utf-8');
      res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>SnapWall server configuration</title><style>body{font:16px system-ui;max-width:520px;margin:80px auto;background:#10140f;color:#eef3e8}input,button{box-sizing:border-box;width:100%;padding:14px;margin-top:15px}button{background:#c7eea3;border:0}label{display:block;line-height:1.6}</style><h1>SnapWall server configuration</h1><p>Save the existing Supabase server key to the ignored local environment file. It will not be displayed or logged.</p><form method="post" autocomplete="off"><label>Supabase server key<input name="key" type="password" autocomplete="off" required></label><button>Save server key locally</button></form></html>`);
      return;
    }
    if (req.method !== 'POST' || req.headers.origin !== origin) { res.writeHead(403).end(); return; }
    let data = ''; for await (const chunk of req) { data += chunk; if (data.length > 10000) throw new Error('Request too large'); }
    const key = new URLSearchParams(data).get('key') || '';
    if (!/^sb_secret_[A-Za-z0-9_-]+$/.test(key) && !/^eyJ[A-Za-z0-9_.-]+$/.test(key)) throw new Error('Invalid server key format');
    const env = await readFile(path,'utf8');
    await writeFile(path, env.replace(/^SUPABASE_SERVICE_ROLE_KEY=.*$/m, `SUPABASE_SERVICE_ROLE_KEY=${key}`), { mode: 0o600 });
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.end('<!doctype html><html lang="en"><title>SnapWall configured</title><h1>Server key saved securely.</h1><p>You can close this tab.</p></html>');
    console.log('Server key saved to ignored .env.local (value not logged).');
    server.close();
  } catch { res.writeHead(400).end('Configuration could not be saved. Check the key and try again.'); }
});
server.listen(0,'127.0.0.1',() => console.log(`Temporary configuration URL: http://127.0.0.1:${server.address().port}/${token}`));
const timeout = setTimeout(() => { server.close(); process.exit(0); }, 5 * 60 * 1000);
timeout.unref();
server.on('close',() => clearTimeout(timeout));
