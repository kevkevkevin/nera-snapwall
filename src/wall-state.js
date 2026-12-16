// The display defaults to the latest-photo stack. Play is an explicit view switch.
export function createWallState({ historyLimit = 4 } = {}) {
  let mode = 'stack', photos = [], history = [], queue = [], known = new Set();
  let initialized = false, generation;
  return {
    get mode() { return mode; },
    get photos() { return photos; },
    get history() { return history; },
    get pendingCount() { return queue.length; },
    reconcile(nextPhotos, nextGeneration) {
      const reset = initialized && generation !== nextGeneration;
      generation = nextGeneration; photos = nextPhotos;
      const latest = new Map(photos.map(photo => [photo.id, photo]));
      if (!initialized || reset || mode === 'carousel') {
        history = photos.slice(0, historyLimit); queue = [];
        if (reset) known.clear();
      } else {
        history = history.filter(photo => latest.has(photo.id)).map(photo => latest.get(photo.id));
        queue = queue.filter(photo => latest.has(photo.id)).map(photo => latest.get(photo.id));
        queue.push(...photos.filter(photo => !known.has(photo.id)).reverse());
        if (!history.length) {
          const waiting = new Set(queue.map(photo => photo.id));
          history = photos.filter(photo => !waiting.has(photo.id)).slice(0, historyLimit);
        }
      }
      known = new Set([...known, ...latest.keys()]);
      if (known.size > 2000) known = new Set(latest.keys());
      initialized = true;
      return { reset };
    },
    setMode(nextMode) {
      if (!['stack', 'carousel'].includes(nextMode)) throw new Error('Unknown wall view');
      mode = nextMode; queue = []; history = photos.slice(0, historyLimit);
    },
    takeNext() {
      if (mode !== 'stack' || !queue.length) return null;
      const photo = queue.shift();
      history = [photo, ...history.filter(previous => previous.id !== photo.id)].slice(0, historyLimit);
      return photo;
    },
  };
}
