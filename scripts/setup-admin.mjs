import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

dotenv.config({ path: '.env.local' });
const email = process.argv[2];
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Usage: node scripts/setup-admin.mjs admin@example.com');
if (!process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Configure the server-only Supabase key first.');
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }, realtime: { transport: WebSocket },
});
let user;
for (let page = 1; ; page++) {
  const result = await db.auth.admin.listUsers({ page, perPage: 1000 });
  if (result.error) throw result.error;
  user = result.data.users.find(u => u.email?.toLowerCase() === email.toLowerCase());
  if (user || result.data.users.length < 1000) break;
}
if (!user) {
  const password = randomBytes(24).toString('base64url');
  await mkdir('.local', { recursive: true });
  const accessFile = resolve(`.local/ADMIN_ACCESS-${email.replace(/[^a-zA-Z0-9@._-]/g, '_')}.txt`);
  const accessText = `SnapWall administrator\n\nEmail: ${email}\nPassword: ${password}\n\nSign in at http://localhost:5173/admin.html after starting npm run dev.\nThis file contains a private credential. Keep it out of source control.\n`;
  await writeFile(accessFile, accessText, { mode: 0o600 });
  // Keep the first account's convenient access file; never overwrite it when
  // provisioning a different administrator later.
  await writeFile(resolve('.local/ADMIN_ACCESS.txt'), accessText, { mode: 0o600, flag: 'wx' }).catch(error => { if (error.code !== 'EEXIST') throw error; });
  const result = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (result.error) throw result.error;
  user = result.data.user;
  console.log(`Created administrator account. Credentials saved privately to ${accessFile}`);
} else console.log('Existing Auth account found; its password was preserved.');
const membership = await db.from('admin_members').upsert({ user_id: user.id }, { onConflict: 'user_id', ignoreDuplicates: true });
if (membership.error) throw membership.error;
const verify = await db.from('admin_members').select('user_id').eq('user_id', user.id).single();
if (verify.error) throw verify.error;
console.log(`Verified admin membership for ${email}. No email was sent.`);
