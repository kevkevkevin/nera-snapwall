// Photo IDs refer to immutable uploads. A renewed signed URL is not a new image.
export function syncPhotoImage(card, url, changedPhoto = false) {
  const img = card.firstElementChild;
  img.onload = () => card.classList.remove('image-unavailable');
  img.onerror = () => card.classList.add('image-unavailable');

  // Keep decoded photos and in-flight requests intact during reconciliation.
  // Expiring a signed URL does not remove an image already loaded in the page.
  // Failed loads can retry with the fresh URL from the next state response.
  if (changedPhoto || !img.getAttribute('src') || (img.complete && img.naturalWidth === 0)) img.src = url;
}

export function syncCollagePhoto(collage, card, url, index) {
  syncPhotoImage(card, url);

  // Moving an unchanged node can restart its CSS animation and repaint images.
  const current = collage.children[index];
  if (current !== card) collage.insertBefore(card, current || null);
}
