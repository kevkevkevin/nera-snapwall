import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { validateImage, MAX_BODY } from '../server/image.mjs';
import { photoEdgeLimit } from '../src/photo-quality.js';

test('resolution configuration stays compatible by default and accepts the prepared 4K limit', () => {
  for (const value of [undefined, '', 'oops', 0, 100, 3841, Infinity]) assert.equal(photoEdgeLimit(value), 1600);
  assert.equal(photoEdgeLimit('3840'), 3840);
});

test('high-resolution photos retain native detail and full chroma while metadata is stripped', async () => {
  const original = await sharp({ create: { width: 3200, height: 1800, channels: 3, background: '#df293b' } })
    .withMetadata({ orientation: 6 }).jpeg({ quality: 98 }).toBuffer();
  const photo = await validateImage(original, 'image/jpeg', { maxEdge: 3840 });
  const meta = await sharp(photo.data).metadata();
  assert.equal(photo.width, 1800); assert.equal(photo.height, 3200);
  assert.equal(meta.chromaSubsampling, '4:4:4'); assert.equal(meta.isProgressive, true);
  assert.equal(meta.exif, undefined); assert.equal(meta.orientation, undefined);
  assert.ok(photo.data.length <= MAX_BODY);
});

test('current production limit remains safe and small photos are never enlarged', async () => {
  const original = await sharp({ create: { width: 3200, height: 1800, channels: 3, background: '#ecae21' } }).jpeg().toBuffer();
  const limited = await validateImage(original, 'image/jpeg');
  assert.deepEqual([limited.width, limited.height], [1600, 900]);
  const small = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#78b9da' } }).jpeg().toBuffer();
  const preserved = await validateImage(small, 'image/jpeg', { maxEdge: 3840 });
  assert.deepEqual([preserved.width, preserved.height], [640, 480]);
});

test('detailed inputs cannot grow beyond the storage limit when reencoded at higher quality', async () => {
  const width = 2800, height = 2000, pixels = Buffer.alloc(width * height * 3);
  let seed = 12345;
  for (let i = 0; i < pixels.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; pixels[i] = seed >>> 24; }
  const original = await sharp(pixels, { raw: { width, height, channels: 3 } }).jpeg({ quality: 45 }).toBuffer();
  assert.ok(original.length < MAX_BODY);
  const unrestricted = await sharp(original).jpeg({ quality: 95, chromaSubsampling: '4:4:4', mozjpeg: true }).toBuffer();
  assert.ok(unrestricted.length > MAX_BODY, 'fixture must exercise the output budget fallback');
  const photo = await validateImage(original, 'image/jpeg', { maxEdge: 3840 });
  assert.ok(photo.data.length <= MAX_BODY);
  assert.ok(photo.width >= 160 && photo.width <= width && photo.height >= 160 && photo.height <= height);
  assert.equal((await sharp(photo.data).metadata()).chromaSubsampling, '4:4:4');
});
