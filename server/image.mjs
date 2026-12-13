import sharp from 'sharp';

export const MAX_BODY = 4 * 1024 * 1024;
export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

export async function validateImage(buffer, contentType) {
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
    const { data, info } = await input.rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 85, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    if (info.width < 160 || info.height < 160) fail(422, 'Choose a photo with a less extreme aspect ratio.');
    return { data, width: info.width, height: info.height };
  } catch (error) {
    if (error.status) throw error;
    fail(422, 'This image could not be decoded. Please choose another photo.');
  }
}
