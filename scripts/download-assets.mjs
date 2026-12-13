import { mkdir, writeFile } from 'node:fs/promises';

// Run once to refresh the bundled, network-independent preview assets.
const sources = {
  friends: 'photo-1528605248644-14dd04022da1',
  celebrate: 'photo-1511795409834-ef04bbd61622',
  dinner: 'photo-1511632765486-a01980e01a18',
  lights: 'photo-1519671482749-fd09be7ccebf',
  together: 'photo-1511988617509-a57c8a288659',
  festival: 'photo-1492684223066-81342ee5ff30',
};
await mkdir('public/samples', { recursive: true });
await mkdir('public/fonts', { recursive: true });
for (const [name, id] of Object.entries(sources)) {
  const response = await fetch(`https://images.unsplash.com/${id}?auto=format&fit=crop&w=640&q=80`);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  await writeFile(`public/samples/${name}.jpg`, Buffer.from(await response.arrayBuffer()));
  console.log(`Downloaded ${name}`);
}
const font = await fetch('https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap', { headers: { 'User-Agent': 'Mozilla/5.0' } });
let css = await font.text(); let i = 0;
for (const url of new Set([...css.matchAll(/url\((https:[^)]+)\)/g)].map(m => m[1]))) {
  const response = await fetch(url); if (!response.ok) throw new Error('Font download failed');
  const file = `manrope-${i++}.${url.includes('.woff2') ? 'woff2' : 'ttf'}`;
  await writeFile(`public/fonts/${file}`, Buffer.from(await response.arrayBuffer())); css = css.replaceAll(url, `/fonts/${file}`);
}
await writeFile('public/fonts/fonts.css', css);
const license = await fetch('https://raw.githubusercontent.com/google/fonts/main/ofl/manrope/OFL.txt');
if (!license.ok) throw new Error('Font license download failed');
await writeFile('public/fonts/OFL.txt', await license.text());
console.log('Downloaded Manrope font');
