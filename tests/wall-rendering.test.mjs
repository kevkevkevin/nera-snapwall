import test from 'node:test';
import assert from 'node:assert/strict';
import { syncCollagePhoto } from '../src/wall-rendering.js';

function card(source, complete = true, naturalWidth = 640) {
  let src = source;
  const classes = new Set();
  const img = {
    complete, naturalWidth, requests: [],
    getAttribute: () => src,
    set src(value) { src = value; this.complete = false; this.naturalWidth = 0; this.requests.push(value); },
  };
  return { firstElementChild: img, classList: {
    add: value => classes.add(value), remove: value => classes.delete(value), has: value => classes.has(value),
  } };
}
function wall(children = []) {
  return {
    children: [...children], moves: 0,
    insertBefore(node, reference) {
      const oldIndex = this.children.indexOf(node);
      if (oldIndex >= 0) this.children.splice(oldIndex, 1);
      const newIndex = reference ? this.children.indexOf(reference) : this.children.length;
      assert.ok(newIndex >= 0);
      this.children.splice(newIndex, 0, node); this.moves++;
    },
  };
}

test('periodic signed URL renewal keeps decoded images and their DOM positions intact', () => {
  const first = card('/photo/one?token=initial'), second = card('/photo/two?token=initial');
  const collage = wall([first, second]);
  for (let refresh = 0; refresh < 6; refresh++) {
    syncCollagePhoto(collage, first, `/photo/one?token=${refresh}`, 0);
    syncCollagePhoto(collage, second, `/photo/two?token=${refresh}`, 1);
  }
  assert.deepEqual(first.firstElementChild.requests, []);
  assert.deepEqual(second.firstElementChild.requests, []);
  assert.equal(collage.moves, 0);
  assert.equal(first.firstElementChild.naturalWidth, 640);
});

test('a slow image request is not interrupted by another state refresh', () => {
  const photo = card(null), collage = wall();
  syncCollagePhoto(collage, photo, '/photo?token=initial', 0);
  syncCollagePhoto(collage, photo, '/photo?token=renewed', 0);
  assert.deepEqual(photo.firstElementChild.requests, ['/photo?token=initial']);
  assert.equal(collage.moves, 1);
});

test('failed images retry with the latest URL and recover normal visibility on load', () => {
  const photo = card('/photo?token=expired', true, 0), collage = wall([photo]);
  syncCollagePhoto(collage, photo, '/photo?token=renewed', 0);
  assert.deepEqual(photo.firstElementChild.requests, ['/photo?token=renewed']);
  photo.firstElementChild.onerror();
  assert.ok(photo.classList.has('image-unavailable'));
  photo.firstElementChild.onload();
  assert.ok(!photo.classList.has('image-unavailable'));
});

test('new photos insert in order and later refreshes preserve the existing nodes', () => {
  const existing = card('/existing'), incoming = card(null), collage = wall([existing]);
  syncCollagePhoto(collage, incoming, '/incoming', 0);
  syncCollagePhoto(collage, existing, '/existing?renewed', 1);
  assert.deepEqual(collage.children, [incoming, existing]);
  assert.equal(collage.moves, 1);
  syncCollagePhoto(collage, existing, '/existing?renewed-again', 0);
  syncCollagePhoto(collage, incoming, '/incoming?renewed', 1);
  assert.deepEqual(collage.children, [existing, incoming]);
  assert.equal(collage.moves, 2);
});
