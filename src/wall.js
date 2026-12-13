import gsap from 'gsap';
import QRCode from 'qrcode';
import { $, api, init, subscribe, applyBrand, toast } from './shared.js';

const samples = [
  ['friends', 'the best kind of company'], ['celebrate', 'a night to remember'],
  ['dinner', 'one more for the memories'], ['lights', 'good energy only'],
  ['together', 'this is our kind of night'], ['festival', 'wish you were here'],
].map(([name, caption], i) => ({ id: `sample-${i}`, url: `/samples/${name}.jpg`, caption }));
let config, event, photos = [], known = new Set(), queue = [], active = null, timeline, resolveAnimation;
let initialized = false, refreshing = false, dirty = false, generation, connected = false;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function status(ok) {
  connected = ok; $('#connection-dot').classList.toggle('offline', !ok);
  $('#connection-label').textContent = ok ? event?.paused ? 'Submissions paused' : 'Live. And making memories.' : 'Reconnecting · moments will catch up';
}
function brand() {
  applyBrand(event);
  $('#event-tag').textContent = event.name; $('#event-subtitle').textContent = event.subtitle; $('#event-hashtag').textContent = event.hashtag;
  $('#event-logo').hidden = !event.logo_url;
  if (event.logo_url) $('#event-logo').src = event.logo_url;
  $('#wall').style.backgroundImage = event.background_url ? `linear-gradient(90deg,rgba(12,18,12,.92),rgba(12,18,12,.75)),url("${event.background_url}")` : '';
  $('#wall-message').textContent = event.paused ? 'Taking a little breather. Be right back.' : 'A moment lasts a second. A memory stays.';
  status(connected);
}
function render() {
  const waiting = new Set(queue.map(p => p.id)); if (active) waiting.add(active.id);
  const eligible = photos.filter(p => !waiting.has(p.id)).slice(0, 12);
  const preview = config.mode === 'demo' && !photos.length;
  const visible = preview ? samples : eligible;
  const collage = $('#collage');
  collage.dataset.count = visible.length;
  const old = new Map([...collage.children].map(el => [el.dataset.id, el]));
  visible.forEach((photo, i) => {
    let el = old.get(photo.id);
    if (!el) {
      el = document.createElement('figure'); el.className = 'polaroid'; el.dataset.id = photo.id;
      const img = document.createElement('img'); img.alt = preview ? 'Event inspiration photo' : 'A moment shared by a guest'; img.decoding = 'async';
      img.onerror = () => el.classList.add('image-unavailable');
      const caption = document.createElement('figcaption'); caption.textContent = photo.caption || ['a moment, forever', 'glad we were here', 'our kind of happy', 'good times, together'][i % 4];
      const heart = document.createElement('span'); heart.textContent = '♡'; caption.append(heart); el.append(img, caption);
      if (initialized && !reducedMotion) gsap.fromTo(el, { opacity: 0, y: 24, scale: .9 }, { opacity: 1, y: 0, scale: 1, duration: .7, clearProps: 'transform,opacity' });
    }
    if (el.firstElementChild.getAttribute('src') !== photo.url) el.firstElementChild.src = photo.url;
    el.style.setProperty('--rotation', `${[-8, 5, -4, 7, -6, 3, -3, 6, -5, 4, -7, 2][i % 12]}deg`);
    el.style.setProperty('--i', i); collage.append(el); old.delete(photo.id);
  });
  for (const el of old.values()) el.remove();
  collage.classList.toggle('dense', visible.length > 6);
  $('#empty-wall').hidden = visible.length > 0 || !!active;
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
async function boot() { try {
  config = await init(); $('#mode-badge').hidden = config.mode !== 'demo';
  const cameraUrl = new URL('camera.html', config.publicUrl || location.origin + '/').href;
  $('#camera-link').href = cameraUrl;
  await QRCode.toCanvas($('#qr'), cameraUrl, { width: 256, margin: 2, errorCorrectionLevel: 'H', color: { dark: '#142014', light: '#ffffff' } });
  await refresh(); const unsubscribe = subscribe(refresh, status); window.addEventListener('pagehide', unsubscribe);
} catch (error) { status(false); toast(error.message, true); } }
boot();
