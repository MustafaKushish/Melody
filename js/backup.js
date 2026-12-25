// Backup file: playlists, favourites, stations, podcasts, histories and settings. Not the music files themselves.
import { saveFile } from './native.js';
import { state, toast, hooks, openSheet, closeSheet, plural, esc, fmtDate } from './core.js';
import { icon } from './icons.js';
import { player } from './player.js';
import { EMPTY, cleanDoc, merge, harmless, mergeHistory } from './library-data.js';
import { readLibrary, writeLibrary } from './library.js';

const SETTINGS = ['melody.ui', 'melody.a11y', 'melody.settings', 'melody.fit.prefs'];
const HISTORY = ['melody.stats', 'melody.workouts', 'melody.trainer', 'melody.trainer.log', 'melody.podprogress', 'melody.recognized'];
const LAST_KEY = 'melody.lastBackup';
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
let pending = null;

const summary = (d) => [plural(d.playlists.length, 'Playlist', 'Playlists'), plural(d.favs.length, 'Lieblingssong', 'Lieblingssongs'),
  plural(d.radio.length, 'Radiosender', 'Radiosender'), plural(d.pods.length, 'Podcast', 'Podcasts')].join(' · ');

export function backupPanel() {
  const last = read(LAST_KEY);
  return `<div class="panel" id="sicherung"><h3>${icon('downloadDone')} Sicherung</h3>
    <p>Speichert Playlists, Lieblingssongs, Radiosender, Podcasts, Trainings, Rückblick und Einstellungen in eine Datei. So ziehst du auch auf ein anderes Gerät um. Deine Musikdateien sind nicht enthalten: Importiere sie dort neu, dann finden sie ihren Platz in den Playlists.</p>
    <p class="muted small">${typeof last === 'number' ? `Letzte Sicherung: ${fmtDate(last)}` : 'Noch keine Sicherung erstellt.'}</p>
    <div class="row"><button class="btn" data-action="backup-save">${icon('download')}Sicherung speichern</button>
      <button class="btn" data-action="backup-pick">${icon('upload')}Sicherung laden</button></div>
    <input type="file" id="backup-input" accept=".json,application/json" hidden></div>`;
}

async function save() {
  const library = cleanDoc(await readLibrary());
  const extra = Object.fromEntries([...SETTINGS, ...HISTORY].map((k) => [k, read(k)]).filter(([, v]) => v != null));
  const day = new Date();
  const name = `Melody-Sicherung-${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}.json`;
  const file = new File([JSON.stringify({ app: 'melody', v: 1, at: Date.now(), library, extra })], name, { type: 'application/json' });
  // An installed app on the iPhone can't download files, but it can hand them to "Save to Files".
  if (/iPhone|iPad/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent))) {
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; toast('Die Sicherung konnte nicht gespeichert werden.'); return; }
      return done();
    }
  }
  if (await saveFile(file, name)) return done();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  done();
}
function done() {
  try { localStorage.setItem(LAST_KEY, String(Date.now())); } catch { /* storage full */ }
  toast('Sicherung gespeichert');
  hooks.rerender();
}

async function open(file) {
  if (!file) return;
  let d = null;
  try { if (file.size < 30e6) d = JSON.parse(await file.text()); } catch { /* not JSON */ }
  const library = d?.app === 'melody' && d.v === 1 ? cleanDoc(d.library) : null;
  if (!library) { toast('Das ist keine Melody-Sicherung.'); return; }
  pending = { library, extra: d.extra && typeof d.extra === 'object' ? d.extra : {} };
  openSheet(`<h3>Sicherung laden?</h3><div style="padding:0 10px 10px"><p>${typeof d.at === 'number' ? `Vom ${esc(fmtDate(d.at))}: ` : ''}${summary(library)}</p>
    <p class="muted small">Die Sicherung wird zu dem hinzugefügt, was auf diesem Gerät ist. Es wird nichts gelöscht. Einstellungen wie Design und Klang werden übernommen, danach startet Melody neu.</p>
    <div class="row" style="justify-content:flex-end"><button class="btn" data-action="close-sheet">Abbrechen</button>
    <button class="btn btn-primary" data-action="backup-restore">Laden</button></div></div>`);
}

async function restore() {
  if (!pending) return;
  const { library, extra } = pending;
  pending = null;
  closeSheet();
  toast('Sicherung wird geladen …', true);
  try {
    let ok = false;
    for (let i = 0; i < 5 && !ok; i++) { const mine = cleanDoc(await readLibrary()); ok = await writeLibrary(merge(EMPTY, mine, library), mine); }
    if (!ok) throw new Error('Bibliothek wird gerade geändert');
    player.pause();
    const plain = (v) => v && typeof v === 'object';
    for (const k of SETTINGS) if (plain(extra[k]) && !Array.isArray(extra[k])) localStorage.setItem(k, JSON.stringify({ ...read(k), ...harmless(extra[k]) }));
    for (const k of HISTORY) if (plain(extra[k])) {
      const own = read(k);
      const saved = harmless(extra[k]);
      if (own && Array.isArray(own) !== Array.isArray(saved)) continue;
      localStorage.setItem(k, JSON.stringify(k === 'melody.stats' ? { days: mergeHistory(own?.days || {}, saved.days || {}) } : mergeHistory(own, saved)));
    }
    // The running app still holds the old values and would write them back while the page closes.
    Storage.prototype.setItem = () => {};
    location.reload();
  } catch (e) {
    console.error(e);
    toast(e.name === 'QuotaExceededError' ? 'Der Speicher ist voll. Playlists wurden geladen, Verläufe nicht.' : 'Die Sicherung konnte nicht geladen werden.');
    hooks.render();
  }
}

export function onBackupChange(el) {
  if (el.id !== 'backup-input') return false;
  open(el.files[0]).finally(() => { el.value = ''; });
  return true;
}
export const backupActions = {
  'backup-save': () => save().catch((e) => { console.error(e); toast('Die Sicherung konnte nicht gespeichert werden.'); }),
  'backup-pick': () => document.querySelector('#backup-input').click(),
  'backup-restore': () => restore(),
};
