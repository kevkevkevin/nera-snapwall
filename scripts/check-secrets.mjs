// Run after staging and before committing. Never print credential values.
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import dotenv from 'dotenv';

const env = dotenv.parse(await readFile('.env.local'));
const secrets = [env.SUPABASE_SERVICE_ROLE_KEY, env.RATE_LIMIT_SALT].filter(Boolean);
try {
  const access = await readFile('.local/ADMIN_ACCESS.txt','utf8');
  const password = /^Password: (.+)$/m.exec(access)?.[1]; if (password) secrets.push(password);
} catch (error) { if (error.code !== 'ENOENT') throw error; }
const files = execFileSync('git',['diff','--cached','--name-only','--diff-filter=ACMR','-z'],{encoding:'utf8'}).split('\0').filter(Boolean);
for (const file of files) {
  if (/^(?:\.local\/|\.cert\/|\.vercel\/|node_modules\/|dist\/|\.env$|\.env\.(?!example$))/.test(file)) throw new Error(`Private file staged: ${file}`);
  const content = execFileSync('git',['show',`:${file}`],{maxBuffer:20*1024*1024});
  if (secrets.some(secret => content.includes(Buffer.from(secret)))) throw new Error(`Credential detected in staged file: ${file}`);
}
console.log(`PASS: ${files.length} staged files checked; private files and credentials excluded.`);
