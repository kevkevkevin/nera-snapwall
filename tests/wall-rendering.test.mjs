import test from 'node:test';
import assert from 'node:assert/strict';
import { syncCollagePhoto, syncPhotoImage } from '../src/wall-rendering.js';
import { wallMode, carouselGeometry, advanceCarousel, adjacentCarouselPhoto } from '../src/photo-carousel.js';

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

test('carousel begins strictly above nine approved photos and returns below the threshold', () => {
  for (const count of [0, 1, 8, 9]) assert.equal(wallMode(count), 'collage');
  for (const count of [10, 11, 500]) assert.equal(wallMode(count), 'carousel');
  assert.equal(wallMode(9), 'collage');
});

test('carousel fills wide and phone screens with a bounded pool and square tiles that fit the stage', () => {
  for (const [width, height] of [[1280, 580], [1920, 900], [390, 740], [320, 500], [1920, 180]]) {
    const geometry = carouselGeometry(width, height);
    assert.ok(geometry.size > 0 && geometry.size <= height);
    assert.ok((geometry.slots - 3) * geometry.step >= width);
    assert.ok(geometry.slots <= 18);
  }
});

test('carousel travels right continuously across a recycled tile boundary', () => {
  const step = 300, speed = 36, start = 299;
  const first = advanceCarousel(start, .05, step, speed);
  assert.equal(first.wraps, 1);
  // The former first tile moves from start-step to the next slot at offset.
  assert.ok(Math.abs((first.offset - (start - step)) - speed * .05) < .00001);
  const next = advanceCarousel(first.offset, .05, step, speed);
  assert.ok(next.offset > first.offset);
  assert.equal(next.wraps, 0);
});

test('resuming a background tab does not jump an entire carousel loop', () => {
  const next = advanceCarousel(10, 60, 300, 36);
  assert.equal(next.wraps, 0);
  assert.ok(next.offset <= 14);
});

test('recycling a tile changes its image while routine signed URL renewal leaves it loaded', () => {
  const photo = card('/first');
  syncPhotoImage(photo, '/first?renewed');
  assert.equal(photo.firstElementChild.requests.length, 0);
  syncPhotoImage(photo, '/second', true);
  assert.deepEqual(photo.firstElementChild.requests, ['/second']);
});

test('left-hand arrivals cycle through every photo without duplicates after pool resizing', () => {
  const photos = Array.from({ length: 10 }, (_, i) => ({ id: String(i) }));
  let tiles = photos.slice(0, 7);
  const seen = new Set();
  for (let turn = 0; turn < 30; turn++) {
    const incoming = adjacentCarouselPhoto(photos, tiles[0].id, -1);
    tiles.pop(); tiles.unshift(incoming); seen.add(incoming.id);
    if (turn === 5) tiles = tiles.slice(0, 5);
    if (turn === 15) while (tiles.length < 7) tiles.push(adjacentCarouselPhoto(photos, tiles.at(-1).id, 1));
    assert.equal(new Set(tiles.map(photo => photo.id)).size, tiles.length);
  }
  assert.equal(seen.size, photos.length);
});
