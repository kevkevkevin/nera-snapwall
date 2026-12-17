import { $, api, init, subscribe, applyBrand, deviceId, errorText } from './shared.js';
import { encodePhoto, photoEdgeLimit } from './photo-quality.js';

let stream, facing = 'user', snapshot, uploading = false, preparing = false, paused = false, previewUrl;
let photoMaxEdge = photoEdgeLimit();
const video = $('#video'); const confirmDialog = $('#confirm-dialog');
function stopCamera() { stream?.getTracks().forEach(t => t.stop()); stream = null; video.srcObject = null; }
function showStatus(message) { errorText($('#camera-status'), message); }
function setPreparing(value) {
  preparing = value;
  $('#capture').disabled = paused || !stream || value;
  $('#switch-camera').disabled = !stream || value;
  $('#photo-file').disabled = value;
}
async function startCamera() {
  if (preparing) return;
  stopCamera(); $('#capture').disabled = true; $('#switch-camera').disabled = true;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    showStatus('Live camera needs HTTPS (or localhost). Open the secure event link, or choose a photo below.'); return;
  }
  $('#start-camera').disabled = true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, aspectRatio: { ideal: 16 / 9 }, width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false });
    video.srcObject = stream; await video.play();
    video.classList.toggle('mirrored', facing === 'user');
    $('#camera-resolution').textContent = video.videoWidth && video.videoHeight ? ` · ${video.videoWidth} × ${video.videoHeight}` : '';
    $('#camera-placeholder').hidden = true; $('#camera-live').hidden = false;
    $('#capture').disabled = paused || preparing; $('#switch-camera').disabled = preparing;
    showStatus(paused ? 'The wall is taking a short break. You can still frame your next moment.' : '');
  } catch (error) {
    $('#camera-placeholder').hidden = false;
    showStatus(error.name === 'NotAllowedError' ? 'Camera access is blocked. Allow it in your browser settings, or choose a photo below.' : 'We couldn’t open your camera. Try again, or choose a photo below.');
  } finally { $('#start-camera').disabled = false; }
}
function showSnapshot(blob) {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  snapshot = blob; previewUrl = URL.createObjectURL(blob); $('#captured-image').src = previewUrl;
  $('#upload-state').hidden = true; errorText($('#upload-error'), '');
  $('#confirm-upload').disabled = false; $('#retake').disabled = false; confirmDialog.showModal();
}
async function compress(blob) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(blob.type)) throw new Error('Choose a JPEG, PNG or WebP image.');
  if (blob.size > 20 * 1024 * 1024) throw new Error('Choose a photo smaller than 20 MB.');
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  try {
    if (bitmap.width < 160 || bitmap.height < 160) throw new Error('Choose a photo at least 160 × 160 pixels.');
    return await encodePhoto(bitmap, { maxEdge: photoMaxEdge });
  } finally { bitmap.close(); }
}
$('#start-camera').onclick = startCamera;
$('#switch-camera').onclick = async () => { facing = facing === 'user' ? 'environment' : 'user'; await startCamera(); };
$('#capture').onclick = async () => {
  if (!video.videoWidth || paused || preparing) return;
  setPreparing(true);
  try {
    showStatus('Preparing your photo…');
    const blob = await encodePhoto(video, { maxEdge: photoMaxEdge, mirror: facing === 'user' });
    $('#flash').classList.add('flashing'); setTimeout(() => $('#flash').classList.remove('flashing'), 250);
    showStatus(''); showSnapshot(blob);
  } catch (error) { showStatus(error.message); }
  finally { setPreparing(false); }
};
$('#photo-file').onchange = async (e) => {
  const file = e.target.files[0]; if (!file || preparing) return;
  setPreparing(true);
  try { showStatus('Preparing your photo…'); const blob = await compress(file); showStatus(''); showSnapshot(blob); } catch (error) { showStatus(error.message); }
  finally { e.target.value = ''; setPreparing(false); }
};
$('#retake').onclick = () => { confirmDialog.close(); snapshot = null; if (previewUrl) URL.revokeObjectURL(previewUrl); };
confirmDialog.addEventListener('cancel', e => { if (uploading) e.preventDefault(); });
$('#confirm-upload').onclick = async () => {
  if (!snapshot || uploading) return;
  uploading = true; $('#confirm-upload').disabled = true; $('#retake').disabled = true; $('#upload-state').hidden = false; errorText($('#upload-error'), '');
  try {
    const result = await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest(); xhr.open('POST', '/api/upload'); xhr.timeout = 60000;
      xhr.setRequestHeader('Content-Type', 'image/jpeg'); xhr.setRequestHeader('X-Device-Id', deviceId());
      xhr.upload.onprogress = e => { if (e.lengthComputable) { const percent = Math.round(e.loaded / e.total * 100); $('#upload-progress').style.width = `${percent}%`; $('#upload-label').textContent = percent === 100 ? 'Adding your moment to the wall…' : `Sharing your moment… ${percent}%`; } };
      xhr.onload = () => { let data; try { data = JSON.parse(xhr.responseText); } catch { reject(new Error('Unexpected response. Please try again.')); return; } if (xhr.status >= 200 && xhr.status < 300) resolve(data); else reject(new Error(data.error || 'Upload failed. Try again.')); };
      xhr.onerror = () => reject(new Error('Connection lost. Check your connection and try again.'));
      xhr.ontimeout = () => reject(new Error('This is taking a while. Check the wall before trying again.'));
      $('#upload-progress').style.width = '0%'; xhr.send(snapshot);
    });
    confirmDialog.close(); snapshot = null; URL.revokeObjectURL(previewUrl);
    $('#success-message').textContent = result.status === 'pending' ? 'Your photo is with the event team. Once approved, it’ll have its moment on the big screen.' : 'Eyes up! Your photo is headed to the big screen.';
    $('#success-dialog').showModal(); stopCamera();
  } catch (error) { errorText($('#upload-error'), error.message); }
  finally { uploading = false; $('#confirm-upload').disabled = false; $('#retake').disabled = false; }
};
$('#take-another').onclick = () => { $('#success-dialog').close(); startCamera(); };
async function refresh() {
  try { const { event } = await api('/state'); applyBrand(event); if ($('#camera-event').textContent !== event.name) $('#camera-event').textContent = event.name; paused = event.paused; $('#capture').disabled = paused || !stream || preparing; if (paused) showStatus('The wall is taking a short break. Try sharing again soon.'); else if (stream && !preparing) showStatus(''); }
  catch { showStatus('Connection interrupted. Reconnect before sharing your photo.'); }
}
async function boot() { try { const config = await init(); photoMaxEdge = photoEdgeLimit(config.photoMaxEdge); await refresh(); const unsubscribe = subscribe(refresh); window.addEventListener('pagehide', () => { stopCamera(); unsubscribe(); }); if (config.mode === 'demo') $('.small-tag').textContent = 'LOCAL PREVIEW'; }
catch (error) { showStatus(error.message); $('#start-camera').disabled = true; } }
boot();
document.addEventListener('visibilitychange', () => { if (document.hidden) stopCamera(); else if (!confirmDialog.open && !$('#success-dialog').open) { $('#camera-placeholder').hidden = false; $('#camera-live').hidden = true; $('#capture').disabled = true; $('#switch-camera').disabled = true; } });
