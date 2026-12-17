import test from 'node:test';
import assert from 'node:assert/strict';
import { createPhotoCarousel } from '../src/photo-carousel.js';

// A minimal DOM surface exercises the actual controller with older-browser
// capabilities missing, without adding a second browser library to the app.
class Signals {
  handlers = new Map();
  addEventListener(name, fn) { if (!this.handlers.has(name)) this.handlers.set(name, new Set()); this.handlers.get(name).add(fn); }
  removeEventListener(name, fn) { this.handlers.get(name)?.delete(fn); }
  emit(name) { for (const fn of this.handlers.get(name) || []) fn(); }
  get listenerCount() { return [...this.handlers.values()].reduce((sum, set) => sum + set.size, 0); }
}
class Element {
  children = []; dataset = {}; attributes = new Map(); parent = null; src = null;
  complete = true; naturalWidth = 640;
  style = { setProperty(name, value) { this[name] = value; } };
  classes = new Set();
  classList = {
    add: value => this.classes.add(value), remove: value => this.classes.delete(value),
    toggle: (value, on) => on ? this.classes.add(value) : this.classes.delete(value),
    contains: value => this.classes.has(value),
  };
  get firstChild() { return this.children[0] || null; }
  get firstElementChild() { return this.firstChild; }
  append(node) { this.insertBefore(node, null); }
  insertBefore(node, reference) {
    node.parent?.removeChild(node);
    const index = reference ? this.children.indexOf(reference) : this.children.length;
    this.children.splice(index, 0, node); node.parent = this;
  }
  removeChild(node) { this.children.splice(this.children.indexOf(node), 1); node.parent = null; }
  remove() { this.parent?.removeChild(this); }
  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return name === 'src' ? this.src : this.attributes.get(name); }
  getBoundingClientRect() { return this.bounds || { width: 1280, height: 580 }; }
}
function browserFixture(t) {
  const names = ['window', 'document', 'ResizeObserver', 'requestAnimationFrame', 'cancelAnimationFrame'];
  const originals = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const browserWindow = new Signals(); browserWindow.visualViewport = new Signals();
  const document = new Signals(); document.createElement = () => new Element(); document.hidden = false;
  const frames = new Map(); let frameId = 0;
  Object.assign(globalThis, {
    window: browserWindow, document, ResizeObserver: undefined,
    requestAnimationFrame: fn => { frames.set(++frameId, fn); return frameId; },
    cancelAnimationFrame: id => frames.delete(id),
  });
  t.after(() => { for (const [name, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; } });
  const viewport = new Element(), track = new Element(); viewport.append(track);
  const photos = Array.from({ length: 10 }, (_, index) => ({ id: `photo-${index}`, url: `/photo/${index}` }));
  return {
    viewport, track, photos, browserWindow, document, frames,
    frame(time) { const callbacks = [...frames.values()]; frames.clear(); for (const fn of callbacks) fn(time); },
  };
}

test('carousel starts and moves without ResizeObserver, Array.at or replaceChildren', t => {
  const fixture = browserFixture(t);
  const originalAt = Array.prototype.at;
  let carousel;
  try {
    Array.prototype.at = undefined;
    carousel = createPhotoCarousel(fixture.viewport); carousel.update(fixture.photos);
    fixture.frame(0); fixture.frame(16);
  } finally { Array.prototype.at = originalAt; }
  assert.ok(fixture.track.children.length > 0);
  assert.match(fixture.track.style.transform, /translate3d\(0\.[1-9]/);
  carousel.destroy(); carousel.destroy();
  assert.equal(fixture.track.children.length, 0);
  assert.equal(fixture.frames.size, 0);
  assert.equal(fixture.browserWindow.listenerCount, 0);
  assert.equal(fixture.browserWindow.visualViewport.listenerCount, 0);
  assert.equal(fixture.document.listenerCount, 0);
});

test('resize fallback and foreground resume keep a live 16:9 row', t => {
  const fixture = browserFixture(t), carousel = createPhotoCarousel(fixture.viewport);
  carousel.update(fixture.photos);
  const desktopSize = parseFloat(fixture.viewport.style['--carousel-size']);
  fixture.viewport.bounds = { width: 390, height: 740 }; fixture.browserWindow.emit('resize');
  assert.ok(parseFloat(fixture.viewport.style['--carousel-size']) < desktopSize);
  assert.ok(Math.abs(parseFloat(fixture.viewport.style['--carousel-size']) / parseFloat(fixture.viewport.style['--carousel-height']) - 16 / 9) < .000001);
  assert.equal(fixture.track.children.length, 5);
  fixture.frame(0); fixture.frame(16);
  const before = fixture.track.style.transform;
  fixture.document.hidden = true; fixture.frame(20000);
  assert.equal(fixture.track.style.transform, before);
  fixture.document.hidden = false; fixture.document.emit('visibilitychange');
  fixture.frame(40000); fixture.frame(40016);
  assert.notEqual(fixture.track.style.transform, before);
  carousel.destroy();
});

test('reduced-motion display still autoplays; explicit pause and play preserve the same photos', t => {
  const fixture = browserFixture(t);
  const autoplay = createPhotoCarousel(fixture.viewport, { reducedMotion: true }); autoplay.update(fixture.photos);
  assert.equal(fixture.frames.size, 1);
  assert.ok(fixture.track.children.length < fixture.photos.length);
  fixture.frame(0); fixture.frame(16);
  assert.equal(fixture.viewport.classList.contains('manual-carousel'), false);
  const moving = fixture.track.style.transform;
  assert.match(moving, /translate3d\(0\.[1-9]/);
  const cards = [...fixture.track.children];
  autoplay.setPaused(true); fixture.frame(32); fixture.frame(48);
  assert.equal(fixture.track.style.transform, moving);
  autoplay.setPaused(false); fixture.frame(64); fixture.frame(80);
  assert.notEqual(fixture.track.style.transform, moving);
  assert.deepEqual(fixture.track.children, cards);
  autoplay.destroy();
});
