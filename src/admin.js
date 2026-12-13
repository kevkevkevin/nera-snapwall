import { Zip, ZipPassThrough } from 'fflate';
import { $, $$, api, init, supabase, subscribe, applyBrand, toast, errorText, icon, hydrateIcons } from './shared.js';

let config, event, photos = [], filter = 'all', unsubscribe, refreshing = false, dirty = false, formInitialized = false;
const form = $('#settings-form');
async function loggedIn() {
  await api('/admin/session'); $('#login-panel').hidden = true; $('#dashboard').hidden = false; $('#logout').hidden = false;
  $('#admin-mode').textContent = config.mode === 'demo' ? 'Local preview · saved on this device' : 'Connected to Supabase';
  await refresh(); unsubscribe?.(); unsubscribe = subscribe(refresh);
}
function fillForm() {
  for (const key of ['name', 'subtitle', 'hashtag', 'accent', 'animation', 'showcase_seconds']) form.elements[key].value = event[key];
  form.elements.moderation.checked = event.moderation; formInitialized = true;
}
function updateStats() {
  const pending = photos.filter(p => p.status === 'pending').length;
  $('#stat-total').textContent = photos.length; $('#stat-approved').textContent = photos.length - pending; $('#stat-pending').textContent = pending;
  $('#pending-badge').textContent = pending; $('#sidebar-count').textContent = photos.length;
  $('#pause-label').textContent = event.paused ? 'Resume submissions' : 'Pause submissions';
  $('#pause-wall [data-icon]').innerHTML = icon(event.paused ? 'play' : 'pause');
  $('#admin-wall-status').textContent = event.paused ? 'Submissions paused' : 'Wall is live';
  $('.stat-live .live-dot').classList.toggle('offline', event.paused);
  $('#logo-status').textContent = event.logo_url ? 'Custom logo active' : 'No custom logo';
  $('#background-status').textContent = event.background_url ? 'Custom background active' : 'Cinematic default';
}
function renderPhotos() {
  const visible = photos.filter(p => filter === 'all' || p.status === filter);
  const grid = $('#admin-photos'); grid.replaceChildren();
  $('#library-empty').hidden = visible.length > 0;
  if (!visible.length) {
    $('#library-empty h2').textContent = filter === 'pending' ? 'All caught up. Looking good.' : 'A blank canvas for good times.';
    $('#library-empty p').textContent = filter === 'pending' ? 'New photos that need your approval will appear here.' : 'Guest photos will appear here as they’re shared.';
  }
  for (const photo of visible) {
    const card = document.createElement('article'); card.className = 'admin-photo';
    const image = document.createElement('img'); image.src = photo.url; image.alt = 'Guest photo'; image.loading = 'lazy';
    const meta = document.createElement('div'); meta.className = 'admin-photo-meta';
    const status = document.createElement('span'); status.className = `photo-status ${photo.status}`; status.textContent = photo.status === 'pending' ? 'Needs approval' : 'On the wall';
    const date = document.createElement('time'); date.dateTime = photo.created_at; date.textContent = new Date(photo.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    meta.append(status, date);
    const actions = document.createElement('div'); actions.className = 'photo-actions';
    if (photo.status === 'pending') {
      const approve = document.createElement('button'); approve.className = 'approve-button'; approve.innerHTML = `${icon('check')} Approve`;
      approve.onclick = () => operation(approve, async () => { await api(`/admin/photos/${photo.id}`, { method: 'PATCH' }); await refresh(); toast('A new moment is on the wall.'); });
      actions.append(approve);
    }
    const remove = document.createElement('button'); remove.className = 'delete-button'; remove.innerHTML = icon('trash'); remove.setAttribute('aria-label', 'Delete guest photo');
    remove.onclick = async () => { if (await confirmAction(false)) operation(remove, async () => { await api(`/admin/photos/${photo.id}`, { method: 'DELETE' }); await refresh(); toast('Photo removed.'); }); };
    actions.append(remove); card.append(image, meta, actions); grid.append(card);
  }
}
async function refresh() {
  if (refreshing) { dirty = true; return; }
  refreshing = true;
  try {
    const [state, library] = await Promise.all([api('/state'), api('/admin/photos')]);
    event = state.event; photos = library.photos; applyBrand(event); updateStats(); renderPhotos(); if (!formInitialized) fillForm();
  } catch (error) {
    if (error.status === 401) { unsubscribe?.(); $('#dashboard').hidden = true; $('#login-panel').hidden = false; $('#logout').hidden = true; }
    toast(error.message, true);
  } finally { refreshing = false; if (dirty) { dirty = false; refresh(); } }
}
async function operation(button, work) {
  button.disabled = true;
  try { await work(); } catch (error) { toast(error.message, true); } finally { button.disabled = false; }
}
function confirmAction(reset) {
  const dialog = $('#action-dialog'); const input = $('#reset-confirm');
  $('#action-title').textContent = reset ? 'Start a new chapter?' : 'Delete this moment?';
  $('#action-description').textContent = reset ? 'All guest photos will be permanently removed from the wall and storage. This cannot be undone.' : 'This photo will be removed from the live wall and storage.';
  $('#action-confirm').textContent = reset ? 'Reset photo wall' : 'Delete photo';
  input.hidden = !reset; input.value = ''; input.required = reset; input.setCustomValidity('');
  dialog.returnValue = ''; dialog.showModal();
  dialog.querySelector('form').onsubmit = e => {
    if (e.submitter?.value === 'confirm' && reset && input.value !== 'RESET') { e.preventDefault(); input.setCustomValidity('Type RESET to confirm.'); input.reportValidity(); }
  };
  input.oninput = () => input.setCustomValidity('');
  return new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true }));
}
$('#login-form').onsubmit = async e => {
  e.preventDefault(); const button = e.target.querySelector('button'); button.disabled = true; errorText($('#login-error'), '');
  try {
    const data = new FormData(e.target);
    if (config.mode === 'demo') await api('/demo/login', { method: 'POST', body: { password: data.get('password') } });
    else {
      const { error } = await supabase.auth.signInWithPassword({ email: data.get('email'), password: data.get('password') });
      if (error) throw error;
    }
    await loggedIn(); e.target.elements.password.value = '';
  } catch (error) { errorText($('#login-error'), error.message); }
  finally { button.disabled = false; }
};
$('#logout').onclick = () => operation($('#logout'), async () => {
  unsubscribe?.();
  if (config.mode === 'demo') await api('/demo/logout', { method: 'POST' }); else await supabase.auth.signOut();
  formInitialized = false; $('#dashboard').hidden = true; $('#login-panel').hidden = false; $('#logout').hidden = true;
});
$$('[data-tab]').forEach(button => button.onclick = () => {
  $$('[data-tab]').forEach(b => b.classList.toggle('active', b === button));
  const settings = button.dataset.tab === 'settings'; $('#photos-tab').hidden = settings; $('#settings-tab').hidden = !settings;
  $('#admin-title').textContent = settings ? 'A wall with your personality.' : 'The moment collection.';
  $('#admin-description').textContent = settings ? 'Your event. Your look. Your rhythm.' : 'A little curation. A lot of good memories.';
});
$$('[data-filter]').forEach(button => button.onclick = () => { filter = button.dataset.filter; $$('[data-filter]').forEach(b => b.classList.toggle('active', b === button)); renderPhotos(); });
$('#pause-wall').onclick = () => operation($('#pause-wall'), async () => { const result = await api('/admin/settings', { method: 'PATCH', body: { paused: !event.paused } }); event = result.event; updateStats(); toast(event.paused ? 'Submissions paused.' : 'Let the moments roll. Submissions resumed.'); });
form.onsubmit = async e => {
  e.preventDefault(); const button = $('#save-settings'); button.disabled = true; errorText($('#settings-error'), '');
  try {
    const values = Object.fromEntries(new FormData(form)); values.moderation = form.elements.moderation.checked; values.showcase_seconds = Number(values.showcase_seconds);
    const result = await api('/admin/settings', { method: 'PATCH', body: values }); event = result.event; applyBrand(event); updateStats(); toast('Your wall, refreshed.');
  } catch (error) { errorText($('#settings-error'), error.message); }
  finally { button.disabled = false; }
};
for (const kind of ['logo', 'background']) {
  $(`#${kind}-file`).onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    if (file.size > 4 * 1024 * 1024) { toast('Choose an image smaller than 4 MB.', true); e.target.value = ''; return; }
    e.target.disabled = true;
    try { const result = await api(`/admin/asset?kind=${kind}`, { method: 'POST', headers: { 'Content-Type': file.type }, body: file }); event = result.event; updateStats(); toast('Branding updated on the wall.'); }
    catch (error) { toast(error.message, true); } finally { e.target.disabled = false; e.target.value = ''; }
  };
}
$$('.clear-asset').forEach(button => button.onclick = () => operation(button, async () => { const result = await api('/admin/settings', { method: 'PATCH', body: { [button.dataset.kind]: '' } }); event = result.event; updateStats(); toast('Branding image removed.'); }));
$('#reset-wall').onclick = async () => {
  if (!event.paused) { toast('Pause submissions before resetting the wall.', true); return; }
  if (await confirmAction(true)) operation($('#reset-wall'), async () => { await api('/admin/reset', { method: 'POST', body: { confirm: 'RESET' } }); await refresh(); toast('A fresh wall, ready for new memories.'); });
};
$('#download-all').onclick = () => operation($('#download-all'), async () => {
  if (!photos.length) { toast('There are no photos to download yet.'); return; }
  const label = $('#download-all span:last-child'); const chunks = [];
  let zipError;
  const zip = new Zip((error, data) => { if (error) zipError = error; else chunks.push(data); });
  try {
    // Fetch a fresh complete list so downloads do not use expired signed URLs.
    const library = await api('/admin/photos');
    for (let i = 0; i < library.photos.length; i++) {
      const photo = library.photos[i]; label.textContent = `Preparing ${i + 1} / ${library.photos.length}`;
      const response = await fetch(photo.url, { credentials: 'same-origin' }); if (!response.ok) throw new Error('A photo could not be downloaded. Please try again.');
      const entry = new ZipPassThrough(`${photo.created_at.replace(/[:.]/g, '-')}_${photo.id}.jpg`); zip.add(entry); entry.push(new Uint8Array(await response.arrayBuffer()), true);
      if (zipError) throw zipError;
    }
    zip.end(); if (zipError) throw zipError;
    const url = URL.createObjectURL(new Blob(chunks, { type: 'application/zip' })); const link = document.createElement('a'); link.href = url; link.download = `snapwall-${new Date().toISOString().slice(0, 10)}.zip`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); toast('All your moments, saved.');
  } finally { label.textContent = 'Download all'; }
});
async function boot() { try {
  config = await init();
  if (config.mode === 'demo') { $('#demo-notice').hidden = false; $('#email-label').hidden = true; $('#login-form').elements.email.required = false; }
  try { await loggedIn(); } catch { /* Sign-in form is the initial state. */ }
  window.addEventListener('pagehide', () => unsubscribe?.());
} catch (error) { errorText($('#login-error'), error.message); $('#login-form button').disabled = true; } }
boot();
