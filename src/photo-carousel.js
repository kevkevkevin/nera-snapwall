import { syncCollagePhoto, syncPhotoImage } from './wall-rendering.js';

export const wallMode = count => count > 9 ? 'carousel' : 'collage';

export function adjacentCarouselPhoto(photos, anchorId, offset) {
  const anchor = Math.max(0, photos.findIndex(photo => photo.id === anchorId));
  return photos[((anchor + offset) % photos.length + photos.length) % photos.length];
}

export function carouselGeometry(width, height) {
  const size = Math.max(1, Math.min(width <= 700 ? 280 : 340, width * (width <= 700 ? .72 : .26), height * .78));
  const gap = Math.max(12, Math.min(28, width * .018));
  const step = size + gap;
  return { size, gap, step, slots: Math.ceil(width / step) + 3, speed: width <= 700 ? 24 : 36 };
}

// Keep the track inside one tile's travel. Recycling happens off-screen, so the
// same visible photos have continuous positions on either side of a wrap.
export function advanceCarousel(offset, elapsed, step, speed) {
  const distance = offset + Math.min(Math.max(elapsed, 0), .1) * speed;
  return { offset: distance % step, wraps: Math.floor(distance / step) };
}

export function createPhotoCarousel(viewport, { reducedMotion = false } = {}) {
  const track = viewport.firstElementChild;
  let photos = [], tiles = [], geometry, offset = 0, frame, previousTime;
  let paused = false, destroyed = false;
  viewport.classList.toggle('manual-carousel', reducedMotion);
  viewport.tabIndex = reducedMotion ? 0 : -1;

  function makeCard() {
    const card = document.createElement('figure'); card.className = 'polaroid carousel-photo';
    const img = document.createElement('img'); img.alt = 'A moment shared by a guest'; img.decoding = 'async';
    if (reducedMotion) img.loading = 'lazy';
    card.append(img); return card;
  }
  function setPhoto(card, photo) {
    const changed = card.dataset.id !== photo.id;
    card.dataset.id = photo.id; syncPhotoImage(card, photo.url, changed);
  }
  function positionTiles() {
    // Two buffered tiles at the left give incoming images time to load.
    tiles.forEach((card, index) => { card.style.left = `${(index - 2) * geometry.step}px`; });
  }
  function fillTiles() {
    if (!geometry || !photos.length) return;
    while (tiles.length < geometry.slots) {
      const card = makeCard();
      const photo = tiles.length ? adjacentCarouselPhoto(photos, tiles.at(-1).dataset.id, 1) : photos[0];
      setPhoto(card, photo); tiles.push(card); track.append(card);
    }
    while (tiles.length > geometry.slots) tiles.pop().remove();
    positionTiles();
  }
  function measure() {
    if (destroyed) return;
    const { width, height } = viewport.getBoundingClientRect();
    if (!width || !height) return;
    const oldStep = geometry?.step;
    geometry = carouselGeometry(width, height);
    if (oldStep) offset = offset / oldStep * geometry.step;
    viewport.style.setProperty('--carousel-size', `${geometry.size}px`);
    viewport.style.setProperty('--carousel-gap', `${geometry.gap}px`);
    if (!reducedMotion) fillTiles();
  }
  function tick(time) {
    if (destroyed) return;
    const elapsed = previousTime === undefined ? 0 : (time - previousTime) / 1000;
    previousTime = time;
    if (!paused && !document.hidden && geometry && photos.length) {
      const next = advanceCarousel(offset, elapsed, geometry.step, geometry.speed);
      offset = next.offset;
      for (let i = 0; i < next.wraps; i++) {
        const photo = adjacentCarouselPhoto(photos, tiles[0].dataset.id, -1);
        const card = tiles.pop(); tiles.unshift(card); setPhoto(card, photo); positionTiles();
      }
      track.style.transform = `translate3d(${offset}px, 0, 0)`;
    }
    frame = requestAnimationFrame(tick);
  }
  const observer = new ResizeObserver(measure); observer.observe(viewport);
  if (!reducedMotion) frame = requestAnimationFrame(tick);

  return {
    update(nextPhotos) {
      if (destroyed) return;
      photos = nextPhotos;
      if (!photos.length) { tiles = []; track.replaceChildren(); return; }
      if (reducedMotion) {
        const old = new Map([...track.children].map(card => [card.dataset.id, card]));
        photos.forEach((photo, index) => {
          const card = old.get(photo.id) || makeCard();
          card.dataset.id = photo.id; syncCollagePhoto(track, card, photo.url, index); old.delete(photo.id);
        });
        for (const card of old.values()) card.remove();
      } else {
        const ids = new Set(photos.map(photo => photo.id));
        const anchorSlot = tiles.findIndex(card => ids.has(card.dataset.id));
        const anchorId = tiles[anchorSlot]?.dataset.id || photos[0].id;
        tiles.forEach((card, index) => setPhoto(card, adjacentCarouselPhoto(photos, anchorId, index - Math.max(0, anchorSlot))));
      }
      measure();
    },
    setPaused(value) { paused = value; previousTime = undefined; },
    destroy() { destroyed = true; cancelAnimationFrame(frame); observer.disconnect(); track.replaceChildren(); },
  };
}
