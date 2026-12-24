// Keeps playlists, favourites, radio stations and podcasts the same on all devices of an account.
// Switched on per device by the listener. Every device works on its own copy; differences are merged.
import { api, DEMO } from './api.js';
import { db } from './db.js';
import { state, hooks, toast, esc } from './core.js';
import { icon } from './icons.js';
import { EMPTY, cleanDoc, merge, fingerprint } from './library-data.js';
import { readLibrary, writeLibrary } from './library.js';

const ON_KEY = 'melody.sync';   // the account this device syncs with
const BASE = '__sync-base';     // what both sides had last time; stored next to the library so both can only vanish together
const S = { ready: false, running: false, again: false, timer: 0, at: 0, last: 0, error: '', rev: -1, base: null };

const me = () => String(state.account?.email || '').toLowerCase();
export const syncOn = () => { try { return !DEMO && !!me() && localStorage.getItem(ON_KEY) === me(); } catch { return false; } };

async function once() {
  S.base ||= (await db.get('files', BASE)) || {};
  for (let i = 0; i < 6; i++) {
    const remote = await api('/sync');
    if (!syncOn()) return;
    if (!remote.data && remote.rev && !S.fresh) { // deleted from the server on another device
      await turnOff();
      toast('Der Abgleich wurde auf einem anderen Gerät beendet.');
      return;
    }
    // Another lineage means the server started from scratch: "not there" is then no deletion.
    const known = S.base.lineage && S.base.lineage === remote.lineage && S.base.email === me() ? cleanDoc(S.base.doc) : null;
    const theirs = remote.data ? cleanDoc(remote.data) : EMPTY;
    if (!theirs) throw new Error('Unbekanntes Format');
    const mine = cleanDoc(await readLibrary());
    const both = merge(known || EMPTY, mine, theirs);
    if (fingerprint(both) !== fingerprint(mine)) {
      if (!(await writeLibrary(both, mine))) continue; // changed while we were busy
      if (!document.activeElement?.closest?.('#main input, #main textarea, #main select')) hooks.rerender(); // never pull away what somebody is typing
    }
    let { rev, lineage } = remote;
    if (fingerprint(both) !== fingerprint(theirs) || !remote.data) {
      try {
        ({ rev, lineage } = await api('/sync', { method: 'POST', body: { rev, lineage, data: both } }));
      } catch (e) {
        if (e.status === 409) continue; // another device was faster: read again and merge
        throw e;
      }
    }
    if (!syncOn()) return;
    S.base = { email: me(), lineage, rev, doc: both };
    S.rev = rev;
    S.fresh = false;
    await db.put('files', S.base, BASE);
    return;
  }
  throw new Error('Zu viele gleichzeitige Änderungen');
}

export async function syncNow() {
  if (!S.ready || !syncOn()) return;
  if (S.running) { S.again = true; return; }
  clearTimeout(S.timer);
  S.running = true;
  S.last = Date.now();
  try {
    await once();
    S.at = Date.now();
    S.error = '';
  } catch (e) {
    S.error = e.status === 0 || !navigator.onLine ? 'Keine Verbindung. Der Abgleich läuft weiter, sobald du online bist.' : e.status ? e.message : 'Der Abgleich hat nicht geklappt. Melody versucht es später noch einmal.';
    if (!e.status) console.warn('Abgleich', e);
  } finally {
    S.running = false;
    paint();
    if (S.again) { S.again = false; later(); }
  }
}
const later = (ms = 1500) => { clearTimeout(S.timer); S.timer = setTimeout(syncNow, ms); };

// Only call this once the library is really loaded: an unread library must not look like an empty one.
export function startSync() { S.ready = true; return syncNow(); }

window.addEventListener('melody-library', async () => {
  if (!S.ready || !syncOn()) return;
  if (S.running) { S.again = true; return; }
  // Play counts and the like also change songs: only real differences go out.
  if (S.base?.doc && fingerprint(cleanDoc(await readLibrary())) === fingerprint(S.base.doc)) return;
  later();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - S.last > 30000) syncNow(); });
window.addEventListener('online', () => later(500));
export const remoteChanged = ({ rev, lineage }) => { if (rev !== S.rev || lineage !== S.base?.lineage) later(300); };

async function turnOn() {
  localStorage.setItem(ON_KEY, me());
  S.base = {}; // start by adding both sides together, never by deleting
  S.fresh = true; // switching it on again also revives a sync that was deleted from the server
  await syncNow();
}
export async function turnOff() {
  try { localStorage.removeItem(ON_KEY); } catch { /* ignore */ }
  clearTimeout(S.timer);
  Object.assign(S, { base: {}, rev: -1, at: 0, error: '' });
  await db.del('files', BASE);
  paint();
}

// ---------- Panel on the account page ----------
const ago = (ms) => { const m = Math.floor((Date.now() - ms) / 60000); return m < 1 ? 'gerade eben' : m < 60 ? `vor ${m} Min.` : `um ${new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`; };
const status = () => (!syncOn() ? '' : S.error ? esc(S.error) : S.running || !S.at ? 'Wird abgeglichen …' : `Abgeglichen ${ago(S.at)}`);
function paint() { const el = document.querySelector('#sync-status'); if (el) el.textContent = syncOn() ? S.error || status() : ''; }

export function syncPanel() {
  if (DEMO) {
    return `<div class="panel"><h3>${icon('devices')} Auf allen Geräten gleich</h3>
      <p>Diese Melody-Version läuft ohne Server: Konto und Playlists liegen nur auf diesem Gerät. Mit einer Sicherung nimmst du deine Playlists auf ein anderes Gerät mit.</p>
      <button class="btn" data-action="nav" data-view="settings" data-param="sicherung">${icon('download')}Zur Sicherung</button></div>`;
  }
  const on = syncOn();
  return `<div class="panel"><h3>${icon('devices')} Auf allen Geräten gleich</h3>
    <div class="setting"><div><div id="sync-label">Playlists abgleichen</div><div class="muted" style="font-size:13px">Auch Lieblingssongs, Radiosender und Podcasts. Deine Musikdateien bleiben auf dem Gerät.</div></div>
      <label class="switch"><input type="checkbox" data-setting="sync" aria-labelledby="sync-label" ${on ? 'checked' : ''}><span></span></label></div>
    ${on ? `<p class="muted small" id="sync-status" role="status">${status()}</p>
      <div class="row"><button class="btn" data-action="sync-now">${icon('repeat')}Jetzt abgleichen</button>
      <button class="btn" data-action="sync-delete">${icon('delete')}Vom Server löschen</button></div>`
    : '<p class="muted small">Schalte das auf jedem Gerät ein, auf dem du mit diesem Konto angemeldet bist.</p>'}</div>`;
}

export async function onSyncChange(el) {
  if (el.checked) await turnOn();
  else { await turnOff(); toast('Dieses Gerät gleicht nicht mehr ab. Deine Playlists bleiben hier.'); }
  hooks.rerender();
  if (el.checked && S.error) toast(S.error);
}

export const syncActions = {
  'sync-now': async () => { await syncNow(); toast(S.error || 'Alles ist auf dem neuesten Stand'); },
  'sync-delete': async () => {
    if (!(await hooks.confirm('Abgleich beenden und Playlists vom Server löschen? Auf deinen Geräten bleiben sie erhalten.', 'Vom Server löschen'))) return;
    try {
      await api('/sync/delete', { method: 'POST', body: {} });
      await turnOff();
      toast('Vom Server gelöscht. Deine Geräte gleichen nicht mehr ab.');
    } catch (e) { toast(e.message); }
    hooks.rerender();
  },
};
