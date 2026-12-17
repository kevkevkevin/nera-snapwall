import { syncPhotoImage } from './wall-rendering.js';

export function createPhotoStack(viewport, { gsap, reducedMotion = false }) {
  const cards = new Map(), pending = new Set();
  let destroyed = false;
  const position = depth => ({
    x: [0, -12, 12, -7][depth] || 0, y: depth * 5,
    rotation: [0, -3, 3, -4][depth] || 0, scale: 1 - depth * .025, opacity: 1,
  });
  function measure() {
    if (destroyed) return;
    const { width, height } = viewport.getBoundingClientRect();
    if (width && height) {
      const photoWidth = Math.min(width * .86, height * .86 * 16 / 9, 1200);
      viewport.style.setProperty('--stack-size', `${photoWidth}px`);
      viewport.style.setProperty('--stack-height', `${photoWidth * 9 / 16}px`);
    }
  }
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
  observer?.observe(viewport); window.addEventListener('resize', measure);
  window.addEventListener('orientationchange', measure); window.visualViewport?.addEventListener('resize', measure);

  function finishAnimations() {
    for (const task of [...pending]) task.finish();
    for (const card of cards.values()) {
      gsap.killTweensOf(card); gsap.set(card, position(Number(card.dataset.depth)));
    }
  }
  function enter(card, img, target, animation) {
    gsap.killTweensOf(card); gsap.set(card, { opacity: 0 });
    return new Promise(resolve => {
      const task = {
        card, started: false, cancelled: false, timer: null,
        finish() { task.cancelled = true; clearTimeout(task.timer); pending.delete(task); resolve(); },
      };
      pending.add(task);
      const start = () => {
        if (task.started || task.cancelled || destroyed || !cards.has(card.dataset.id)) return;
        task.started = true; clearTimeout(task.timer);
        const from = reducedMotion ? { opacity: 0 } : animation === 'slide'
          ? { opacity: 0, x: viewport.getBoundingClientRect().width * .25, y: 0, scale: .96, rotation: 5 }
          : animation === 'zoom' ? { opacity: 0, scale: .65, x: 0, y: 0, rotation: 0 }
          : { opacity: 0, scale: .87, y: 42, x: 0, rotation: 5 };
        gsap.fromTo(card, from, { ...target, duration: reducedMotion ? .25 : .85, ease: 'power3.out', onComplete: task.finish });
      };
      // Keep the previous photo visible while the incoming file decodes.
      if (img.complete) start();
      else if (typeof img.decode === 'function') {
        img.decode().then(start, start); task.timer = setTimeout(start, 15000);
      } else {
        img.addEventListener('load', start, { once: true }); img.addEventListener('error', start, { once: true });
        task.timer = setTimeout(start, 15000);
      }
    });
  }
  return {
    update(photos, { animateTop = false, animation = 'float' } = {}) {
      if (destroyed) return Promise.resolve();
      const visible = photos.slice(0, 4), ids = new Set(visible.map(photo => photo.id));
      for (const [id, card] of cards) if (!ids.has(id)) {
        for (const task of [...pending]) if (task.card === card) task.finish();
        gsap.killTweensOf(card); card.remove(); cards.delete(id);
      }
      let transition = Promise.resolve();
      visible.forEach((photo, depth) => {
        let card = cards.get(photo.id); const isNew = !card;
        if (!card) {
          card = document.createElement('figure'); card.className = 'polaroid stack-photo'; card.dataset.id = photo.id;
          const img = document.createElement('img'); img.alt = depth === 0 ? 'Latest guest photo' : 'Previous guest photo'; img.decoding = 'async';
          card.append(img); viewport.append(card); cards.set(photo.id, card);
        }
        const oldDepth = Number(card.dataset.depth);
        card.dataset.depth = depth; card.style.zIndex = String(visible.length - depth);
        card.firstElementChild.alt = depth === 0 ? 'Latest guest photo' : 'Previous guest photo';
        syncPhotoImage(card, photo.url);
        const target = position(depth);
        if (depth > 0) for (const task of [...pending]) if (task.card === card) task.finish();
        if (depth === 0 && animateTop) transition = enter(card, card.firstElementChild, target, animation);
        else if (isNew) gsap.set(card, target);
        else if (oldDepth !== depth) gsap.to(card, { ...target, duration: reducedMotion ? .15 : .55, ease: 'power2.out', overwrite: true });
      });
      viewport.dataset.latestId = visible[0]?.id || '';
      measure(); return transition;
    },
    finishAnimations,
    destroy() {
      if (destroyed) return;
      finishAnimations(); destroyed = true; observer?.disconnect();
      window.removeEventListener('resize', measure); window.removeEventListener('orientationchange', measure);
      window.visualViewport?.removeEventListener('resize', measure);
      for (const card of cards.values()) card.remove(); cards.clear();
    },
  };
}
