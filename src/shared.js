import { createClient } from '@supabase/supabase-js';

export const $ = (selector) => document.querySelector(selector);
export const $$ = (selector) => [...document.querySelectorAll(selector)];
const icons = {
  sliders: '<path d="M4 7h16M4 17h16M8 4v6m8 4v6"/>',
  expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  camera: '<path d="m8 5 2-2h4l2 2h4v15H4V5z"/><circle cx="12" cy="12" r="4"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M10 18h4"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 4-6 5 7"/>',
  switch: '<path d="M3 10a9 9 0 0 1 15-6l3 3m0-5v5h-5M21 14A9 9 0 0 1 6 20l-3-3m0 5v-5h5"/>',
  sparkles: '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/>',
  external: '<path d="M14 3h7v7m0-7-11 11M10 3H3v18h18v-7"/>',
  logout: '<path d="M9 3H3v18h6m5-14 5 5-5 5m-6-5h13"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="m7 4 13 8-13 8z"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
};
export function icon(name) { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.image}</svg>`; }
export function hydrateIcons(root = document) { root.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); }); }
hydrateIcons();

let config;
export let supabase;
export async function init() {
  config ||= await api('/config');
  if (config.mode === 'supabase' && !supabase) supabase = createClient(config.supabaseUrl, config.publishableKey);
  return config;
}
export async function api(path, options = {}) {
  const headers = { ...options.headers };
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    if (data.session) headers.Authorization = `Bearer ${data.session.access_token}`;
  }
  if (options.body && typeof options.body !== 'string' && !(options.body instanceof Blob)) {
    options = { ...options, body: JSON.stringify(options.body) }; headers['Content-Type'] = 'application/json';
  }
  const response = await fetch(`/api${path}`, { ...options, headers, credentials: 'same-origin' });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || 'Please try again.'), { status: response.status });
  return data;
}
export function toast(message, error = false) {
  const el = $('#toast'); el.textContent = message; el.classList.toggle('error', error); el.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { el.hidden = true; }, 4500);
}
export function subscribe(onChange, onStatus = () => {}) {
  let source, channel;
  if (config.mode === 'demo') {
    source = new EventSource('/api/events');
    source.onmessage = onChange;
    source.onopen = () => onStatus(true);
    source.onerror = () => onStatus(false);
  } else {
    channel = supabase.channel('snapwall-updates')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'photos' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events' }, onChange)
      .subscribe(status => { onStatus(status === 'SUBSCRIBED'); if (status === 'SUBSCRIBED') onChange(); });
  }
  // Reconcile missed events, deletes and expiring signed image URLs.
  const poll = setInterval(onChange, 10000);
  const online = () => onChange(); window.addEventListener('online', online);
  return () => { source?.close(); if (channel) supabase.removeChannel(channel); clearInterval(poll); window.removeEventListener('online', online); };
}
export function applyBrand(event) {
  document.documentElement.style.setProperty('--accent', event.accent);
  document.querySelectorAll('[data-brand-logo]').forEach(img => {
    const src = event.logo_url || '/nera-logo.png';
    if (img.getAttribute('src') !== src) img.src = src;
  });
}
export function errorText(el, message) { el.textContent = message; el.hidden = !message; }
export function deviceId() {
  let id;
  try { id = localStorage.getItem('snapwall-device'); } catch { /* private browsing */ }
  if (!id) { id = crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(24)), n => n.toString(16).padStart(2, '0')).join(''); try { localStorage.setItem('snapwall-device', id); } catch { /* private browsing */ } }
  return id;
}
