import gsap from 'gsap';
import { $, api, init, subscribe, applyBrand, toast, icon } from './shared.js';
import { syncCollagePhoto } from './wall-rendering.js';
import { createPhotoCarousel, wallMode } from './photo-carousel.js';

const samples = ['friends', 'celebrate', 'dinner', 'lights', 'together', 'festival']
  .map((name, i) => ({ id: `sample-${i}`, url: `/samples/${name}.jpg` }));
let config, event, photos = [], known = new Set(), queue = [], active = null, timeline, resolveAnimation;
let initialized = false, refreshing = false, dirty = false, generation, connected = false, carousel;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let motionEnabled = true, unsubscribe;

function status(ok) {
  connected = ok; $('#connection-dot').classList.toggle('offline', !ok);
  $('#connection-label').textContent = ok ? event?.paused ? 'Submissions paused' : 'Live. And making memories.' : 'Reconnecting · moments will catch up';
}
function brand() {
  applyBrand(event);
  $('#event-tag').textContent = event.name; $('#event-subtitle').textContent = event.subtitle; $('#event-hashtag').textContent = event.hashtag;
  $('#wall').style.backgroundImage = event.background_url ? `linear-gradient(90deg,rgba(19,20,34,.8),rgba(19,20,34,.65)),url("${event.background_url}")` : '';
  $('#wall').classList.toggle('has-custom-background', !!event.background_url);
  $('#wall-message').textContent = event.paused ? 'Taking a little breather. Be right back.' : 'A moment lasts a second. A memory stays.';
  status(connected);
}
function render() {
  const waiting = new Set(queue.map(p => p.id)); if (active) waiting.add(active.id);
  const eligible = photos.filter(p => !waiting.has(p.id));
  const preview = config.mode === 'demo' && !photos.length;
  const useCarousel = wallMode(eligible.length) === 'carousel';
  const visible = preview ? samples : useCarousel ? [] : eligible.slice(0, 12);
  const collage = $('#collage');
  collage.hidden = useCarousel;
  $('#photo-carousel').hidden = !useCarousel;
  const motionButton = $('#carousel-motion'); motionButton.hidden = !useCarousel;
  motionButton.setAttribute('aria-label', motionEnabled ? 'Pause carousel' : 'Play carousel');
  motionButton.title = motionEnabled ? 'Pause carousel' : 'Play carousel';
  motionButton.innerHTML = icon(motionEnabled ? 'pause' : 'play');
  if (useCarousel) {
    carousel ||= createPhotoCarousel($('#photo-carousel'), { reducedMotion });
    carousel.update(eligible); carousel.setPaused(!!active || !motionEnabled);
  } else { carousel?.destroy(); carousel = null; }
  collage.dataset.count = visible.length;
  const old = new Map([...collage.children].map(el => [el.dataset.id, el]));
  visible.forEach((photo, i) => {
    let el = old.get(photo.id);
    if (!el) {
      el = document.createElement('figure'); el.className = 'polaroid'; el.dataset.id = photo.id;
      const img = document.createElement('img'); img.alt = preview ? 'Event inspiration photo' : 'A moment shared by a guest'; img.decoding = 'async';
      el.append(img);
      if (initialized && !reducedMotion) gsap.fromTo(el, { opacity: 0, y: 24, scale: .9 }, { opacity: 1, y: 0, scale: 1, duration: .7, clearProps: 'transform,opacity' });
    }
    el.style.setProperty('--rotation', `${[-3, 2, -2, 3, -1, 2, -2, 3, -3, 2, -1, 1][i % 12]}deg`);
    el.style.setProperty('--i', i); syncCollagePhoto(collage, el, photo.url, i); old.delete(photo.id);
  });
  for (const el of old.values()) el.remove();
  collage.classList.toggle('dense', visible.length > 6);
  $('#empty-wall').hidden = eligible.length > 0 || preview || !!active;
  $('#preview-label').hidden = !preview;
  $('#photo-count').textContent = `${String(photos.length).padStart(2, '0')} MOMENT${photos.length === 1 ? '' : 'S'}`;
  $('#collage-caption').textContent = queue.length ? `${queue.length} more moment${queue.length === 1 ? '' : 's'} coming up.` : 'A wall full of good energy.';
}
async function playQueue() {
  if (active || !queue.length) return;
  active = queue.shift(); render();
  $('#showcase-image').src = active.url;
  const overlay = $('#showcase'); overlay.hidden = false;
  const polaroid = $('.showcase-polaroid');
  await new Promise(resolve => {
    resolveAnimation = resolve;
    const from = reducedMotion ? { opacity: 0 } : event.animation === 'slide' ? { x: innerWidth, rotation: 12, opacity: 0 } : event.animation === 'zoom' ? { scale: .25, rotation: 0, opacity: 0 } : { y: 160, rotation: -14, scale: .7, opacity: 0 };
    gsap.set(polaroid, { clearProps: 'all' });
    timeline = gsap.timeline({ onComplete: resolve })
      .fromTo(overlay, { opacity: 0 }, { opacity: 1, duration: .35 })
      .fromTo(polaroid, from, { x: 0, y: 0, scale: 1, rotation: -3, opacity: 1, duration: reducedMotion ? .15 : 1, ease: 'back.out(1.25)' }, '<')
      .to(polaroid, { y: reducedMotion ? 0 : -8, rotation: -1, duration: event.showcase_seconds, ease: 'sine.inOut' })
      .to(overlay, { opacity: 0, duration: .45 });
  });
  overlay.hidden = true; active = null; resolveAnimation = null; render(); playQueue();
}
function cancelActive() { timeline?.kill(); resolveAnimation?.(); }
async function refresh() {
  if (refreshing) { dirty = true; return; }
  refreshing = true;
  try {
    const data = await api('/state');
    event = data.event; photos = data.photos;
    const reset = generation !== undefined && generation !== event.generation;
    generation = event.generation;
    const ids = new Set(photos.map(p => p.id));
    queue = queue.filter(p => ids.has(p.id));
    if (reset) { queue = []; known.clear(); cancelActive(); }
    if (active && !ids.has(active.id)) cancelActive();
    if (initialized && !reset) {
      const newPhotos = photos.filter(p => !known.has(p.id)).reverse();
      queue.push(...newPhotos);
    }
    known = new Set([...known, ...ids]);
    if (known.size > 2000) known = ids;
    brand(); render(); initialized = true; status(true); playQueue();
  } catch (error) { status(false); if (!initialized) toast(error.message, true); }
  finally { refreshing = false; if (dirty) { dirty = false; refresh(); } }
}

$('#fullscreen').onclick = async () => {
  try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen(); else await document.exitFullscreen(); }
  catch { toast('Fullscreen is not available in this browser.'); }
};
document.addEventListener('fullscreenchange', () => $('#fullscreen').setAttribute('aria-label', document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen'));
$('#carousel-motion').onclick = () => {
  motionEnabled = !motionEnabled;
  render();
};
function connect() { unsubscribe?.(); unsubscribe = subscribe(refresh, status); }
window.addEventListener('pagehide', () => {
  unsubscribe?.(); unsubscribe = null;
  carousel?.destroy(); carousel = null;
});
// Safari and other browsers can restore this exact document from history.
// Recreate the destroyed row and reconnect live updates on a cached return.
window.addEventListener('pageshow', event => {
  if (event.persisted && config) { refresh(); connect(); }
});
async function boot() { try {
  config = await init(); $('#mode-badge').hidden = config.mode !== 'demo';
  await refresh(); connect();
} catch (error) { status(false); toast(error.message, true); } }
boot();
