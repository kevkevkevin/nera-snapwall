import sharp from 'sharp';
import { MAX_UPLOAD_BYTES, photoEdgeLimit } from '../src/photo-quality.js';

export const MAX_BODY = MAX_UPLOAD_BYTES;
export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

export async function validateImage(buffer, contentType, { maxEdge } = {}) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
    fail(415, 'Use a JPEG, PNG or WebP image.');
  }
  if (!buffer.length || buffer.length > MAX_BODY) fail(413, 'Images must be smaller than 4 MB.');
  const signature = buffer.subarray(0, 12);
  const recognized = signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff
    || signature.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    || signature.subarray(0, 4).toString() === 'RIFF' && signature.subarray(8, 12).toString() === 'WEBP';
  if (!recognized) fail(422, 'This is not a valid JPEG, PNG or WebP image.');
  try {
    const input = sharp(buffer, { limitInputPixels: 24_000_000, animated: false });
    const meta = await input.metadata();
    if (!['jpeg', 'png', 'webp'].includes(meta.format) || meta.pages > 1) fail(415, 'Use a still JPEG, PNG or WebP image.');
    if (meta.width < 160 || meta.height < 160) fail(422, 'Choose a photo at least 160 × 160 pixels.');
    let edge = photoEdgeLimit(maxEdge);
    for (let attempt = 0; attempt < 5; attempt++) {
      let output;
      for (const quality of [95, 92, 89]) {
        output = await input.clone().rotate().resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
          .flatten({ background: '#ffffff' }).toColourspace('srgb')
          .jpeg({ quality, chromaSubsampling: '4:4:4', progressive: true, mozjpeg: true }).toBuffer({ resolveWithObject: true });
        if (output.info.width < 160 || output.info.height < 160) fail(422, 'Choose a photo with a less extreme aspect ratio.');
        if (output.data.length <= MAX_BODY) return { data: output.data, width: output.info.width, height: output.info.height };
      }
      const shrink = Math.min(.9, Math.sqrt(MAX_BODY / output.data.length) * .95);
      edge = Math.floor(Math.max(output.info.width, output.info.height) * shrink);
    }
    fail(413, 'This photo could not fit the upload limit. Please choose another.');
  } catch (error) {
    if (error.status) throw error;
    fail(422, 'This image could not be decoded. Please choose another photo.');
  }
}
