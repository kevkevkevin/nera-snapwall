import gsap from 'gsap';
import { $, api, init, subscribe, applyBrand, toast, icon } from './shared.js';
import { createPhotoCarousel } from './photo-carousel.js';
import { createPhotoStack } from './photo-stack.js';
import { createWallState } from './wall-state.js';

const samples = ['friends', 'celebrate', 'dinner', 'lights', 'together', 'festival']
  .map((name, i) => ({ id: `sample-${i}`, url: `/samples/${name}.jpg` }));
const state = createWallState();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let config, event, carousel, stack, active, unsubscribe;
let initialized = false, refreshing = false, dirty = false, connected = false, animationVersion = 0;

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
function render({ animateStack = false } = {}) {
  const preview = config.mode === 'demo' && !state.photos.length;
  const photos = preview ? samples : state.photos;
  const playing = state.mode === 'carousel';
  $('#photo-stack').hidden = playing;
  $('#photo-carousel').hidden = !playing;
  const motionButton = $('#carousel-motion'); motionButton.hidden = !photos.length;
  const label = playing ? 'Pause carousel and show latest photo' : 'Play carousel';
  motionButton.setAttribute('aria-label', label); motionButton.title = label;
  motionButton.innerHTML = icon(playing ? 'pause' : 'play');
  $('#wall').dataset.view = state.mode;
  let transition = Promise.resolve();
  if (playing) {
    carousel ||= createPhotoCarousel($('#photo-carousel'), { reducedMotion });
    carousel.update(photos); carousel.setPaused(false);
  } else {
    carousel?.destroy(); carousel = null;
    stack ||= createPhotoStack($('#photo-stack'), { gsap, reducedMotion });
    transition = stack.update(preview ? samples.slice(0, 4) : state.history, { animateTop: animateStack, animation: event.animation });
  }
  $('#empty-wall').hidden = photos.length > 0;
  $('#preview-label').hidden = !preview;
  $('#photo-count').textContent = `${String(state.photos.length).padStart(2, '0')} MOMENT${state.photos.length === 1 ? '' : 'S'}`;
  $('#collage-caption').textContent = state.pendingCount ? `${state.pendingCount} more moment${state.pendingCount === 1 ? '' : 's'} coming up.` : playing ? 'Photo carousel is playing.' : 'Latest photo on the wall.';
  return transition;
}
async function playQueue() {
  if (active || state.mode !== 'stack') return;
  const next = state.takeNext(); if (!next) return;
  active = next;
  const version = animationVersion;
  await render({ animateStack: true });
  if (version !== animationVersion) return;
  active = null; render(); playQueue();
}
function cancelActive() { animationVersion++; active = null; stack?.finishAnimations(); }
async function refresh() {
  if (refreshing) { dirty = true; return; }
  refreshing = true;
  try {
    const data = await api('/state'); event = data.event;
    const { reset } = state.reconcile(data.photos, event.generation);
    if (reset || (active && !data.photos.some(photo => photo.id === active.id))) cancelActive();
    brand(); render({ animateStack: !initialized || reset }); initialized = true; status(true); playQueue();
  } catch (error) { status(false); if (!initialized) toast(error.message, true); }
  finally { refreshing = false; if (dirty) { dirty = false; refresh(); } }
}

$('#fullscreen').onclick = async () => {
  try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen(); else await document.exitFullscreen(); }
  catch { toast('Fullscreen is not available in this browser.'); }
};
document.addEventListener('fullscreenchange', () => $('#fullscreen').setAttribute('aria-label', document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen'));
$('#carousel-motion').onclick = () => {
  cancelActive(); state.setMode(state.mode === 'carousel' ? 'stack' : 'carousel');
  render({ animateStack: state.mode === 'stack' });
};
function connect() { unsubscribe?.(); unsubscribe = subscribe(refresh, status); }
window.addEventListener('pagehide', () => {
  unsubscribe?.(); unsubscribe = null; cancelActive();
  carousel?.destroy(); carousel = null; stack?.destroy(); stack = null;
});
window.addEventListener('pageshow', page => {
  if (page.persisted && config) { refresh(); connect(); }
});
async function boot() { try {
  config = await init(); $('#mode-badge').hidden = config.mode !== 'demo';
  await refresh(); connect();
} catch (error) { status(false); toast(error.message, true); } }
boot();
