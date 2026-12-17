export const MAX_PHOTO_EDGE = 3840;
export const LEGACY_PHOTO_EDGE = 1600;
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const PHOTO_UPLOAD_TARGET = Math.floor(3.8 * 1024 * 1024);

// Existing databases remain compatible until the resolution upgrade is applied.
export function photoEdgeLimit(value) {
  const edge = Number(value);
  return Number.isInteger(edge) && edge >= LEGACY_PHOTO_EDGE && edge <= MAX_PHOTO_EDGE ? edge : LEGACY_PHOTO_EDGE;
}

export async function encodePhoto(source, { maxEdge = LEGACY_PHOTO_EDGE, mirror = false } = {}) {
  const sourceWidth = source.videoWidth || source.width, sourceHeight = source.videoHeight || source.height;
  if (!sourceWidth || !sourceHeight) throw new Error('The camera is still starting. Try once more.');
  const scale = Math.min(1, photoEdgeLimit(maxEdge) / Math.max(sourceWidth, sourceHeight));
  let width = Math.round(sourceWidth * scale), height = Math.round(sourceHeight * scale);
  const canvas = document.createElement('canvas');
  for (let attempt = 0; attempt < 5; attempt++) {
    if (Math.min(width, height) < 160) throw new Error('Choose a photo with a less extreme aspect ratio.');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, width, height);
    if (mirror) { ctx.translate(width, 0); ctx.scale(-1, 1); }
    ctx.drawImage(source, 0, 0, width, height);
    let result;
    for (const quality of [.96, .93, .9]) {
      result = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (!result) throw new Error('Couldn’t prepare that photo. Try once more.');
      if (result.size <= PHOTO_UPLOAD_TARGET) return result;
    }
    // Redraw from the source, rather than repeatedly resampling an encoded JPEG.
    const shrink = Math.min(.9, Math.sqrt(PHOTO_UPLOAD_TARGET / result.size) * .95);
    width = Math.floor(width * shrink); height = Math.floor(height * shrink);
  }
  throw new Error('This photo is too large. Please try another.');
}
