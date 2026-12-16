import sharp from 'sharp';
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

// Prepared artwork inputs are supplied explicitly; no private paths enter the app.
const [background, logo] = process.argv.slice(2);
if (!background || !logo) throw new Error('Usage: node scripts/optimize-event-assets.mjs background.png logo.png');
const output = join(process.cwd(), 'public', 'event');
await mkdir(output, { recursive: true });
for (const [name, width, quality] of [['top-chef-bg.webp', 1280, 82], ['top-chef-bg-mobile.webp', 720, 78]]) {
  await sharp(background).resize({ width, withoutEnlargement: true }).webp({ quality, effort: 6 }).toFile(join(output, name));
}
await sharp(logo).resize({ width: 300, withoutEnlargement: true }).png({ compressionLevel: 9, palette: true, quality: 95 }).toFile(join(output, 'top-chef-logo.png'));
for (const name of ['top-chef-bg.webp', 'top-chef-bg-mobile.webp', 'top-chef-logo.png']) {
  const info = await sharp(join(output, name)).metadata();
  console.log(`${name}: ${info.width}×${info.height}, ${Math.round((await stat(join(output, name))).size / 1024)} KiB, alpha=${!!info.hasAlpha}`);
}
