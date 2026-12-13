import { createServer as createHttp } from 'node:http';
import { createServer as createHttps } from 'node:https';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import { handleRequest, createRuntime } from '../server/app.mjs';

dotenv.config({ path: '.env.local' });
dotenv.config();
if (!process.env.SUPABASE_URL && !process.env.DEMO_MODE) process.env.DEMO_MODE = 'true';
const runtime = await createRuntime();
const vite = await createViteServer({ server: { middlewareMode: true, hmr: false }, appType: 'mpa' });
const handler = (req, res) => req.url.startsWith('/api/') ? handleRequest(req, res, runtime) : vite.middlewares(req, res);
const tls = process.env.HTTPS_CERT && process.env.HTTPS_KEY;
const server = tls ? createHttps({ cert: await readFile(process.env.HTTPS_CERT), key: await readFile(process.env.HTTPS_KEY) }, handler) : createHttp(handler);
const port = Number(process.env.PORT || 5173);
server.listen(port, '0.0.0.0', () => {
  const protocol = tls ? 'https' : 'http';
  console.log(`\n  SnapWall · ${runtime.demo ? 'LOCAL DEMO (persistent disk storage)' : 'SUPABASE'}\n  Local: ${protocol}://localhost:${port}\n  Camera: ${protocol}://localhost:${port}/camera.html\n  Admin: ${protocol}://localhost:${port}/admin.html`);
  for (const items of Object.values(networkInterfaces())) for (const n of items || []) if (n.family === 'IPv4' && !n.internal) console.log(`  Network: ${protocol}://${n.address}:${port}`);
  if (!tls) console.log('  Phones require a trusted HTTPS origin for live camera access. See README.\n');
});
const close = async () => { for (const res of runtime.listeners) res.end(); server.close(); await vite.close(); process.exit(0); };
process.on('SIGINT', close); process.on('SIGTERM', close);
