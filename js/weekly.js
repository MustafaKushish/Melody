// "Dein Wochenmix": every Monday a new mix of own favourites and free songs that match the listener's taste.
// It is made on the device; what somebody listens to never leaves it.
import { icon, hydrateIcons } from './icons.js';
import { $, state, hooks, getTrack, plural, toast, groupCover } from './core.js';
import { player } from './player.js';
import { mondayOf, seeded, taste, buildWeek } from './weekly-data.js';
import { listeningDays } from './recap.js';
import { keyOf, refOf, cleanRef } from './library-data.js';
import { openRef } from './library.js';
import { trending } from './audius.js';

const KEY = 'melody.weekly';
const W = { week: '', tracks: [], partial: false, busy: null };
const who = () => String(state.account?.id ?? '');
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };

// Genre names in file tags → the names Audius uses
const AUDIUS = [[/hip.?hop|rap|trap/, 'Hip-Hop/Rap'], [/r.?&.?b|soul|funk/, 'R&B/Soul'], [/lo.?fi|chill/, 'Lo-Fi'], [/techno|trance/, 'Techno'], [/house/, 'House'], [/drum/, 'Drum & Bass'],
  [/dance|electr|edm|synth/, 'Electronic'], [/reggae|dancehall/, 'Dancehall'], [/latin|salsa/, 'Latin'], [/jazz|blues/, 'Jazz'], [/ambient/, 'Ambient'], [/classi|klassi/, 'Classical'],
  [/metal|rock|punk/, 'Rock'], [/indie|altern/, 'Alternative'], [/acoust|folk|singer|country/, 'Acoustic'], [/world|welt|arab|orient|turk|türk/, 'World'], [/pop|schlager/, 'Pop']];

async function freshSongs(genres) {
  const names = [...new Set(genres.map((g) => AUDIUS.find(([re]) => re.test(g))?.[1]).filter(Boolean))];
  const lists = await Promise.all([...names, ''].map((g) => trending(g, 'week', g ? 25 : 15).catch(() => null)));
  return lists.every((l) => !l) ? null : [...new Map(lists.flatMap((l) => l || []).map((t) => [t.id, t])).values()];
}

const findKnown = (ref) => state.tracks.find((t) => keyOf(t) === ref.k);
async function make() {
  const week = mondayOf();
  const saved = read();
  if (saved?.week === week && saved.who === who() && (!saved.partial || !navigator.onLine)) {
    const list = await Promise.all((saved.items || []).map(cleanRef).filter(Boolean).map((r) => findKnown(r) || (r.k.startsWith('own:') ? null : openRef(r).catch(() => null))));
    return Object.assign(W, { week, tracks: list.filter(Boolean), partial: saved.partial });
  }
  const days = listeningDays();
  const fresh = navigator.onLine ? await freshSongs(taste(state.tracks, days).topGenres) : null;
  const tracks = buildWeek({ tracks: state.tracks, days, fresh: fresh || [], rnd: seeded(week + who()) });
  Object.assign(W, { week, tracks: tracks.length < 5 ? [] : tracks, partial: !fresh });
  try { localStorage.setItem(KEY, JSON.stringify({ week, who: who(), partial: W.partial, items: W.tracks.map(refOf).filter(Boolean) })); } catch { /* storage full */ }
  return W;
}
const load = () => (W.busy ||= make().catch((e) => console.warn('Wochenmix', e)).finally(() => { W.busy = null; }));
const current = () => W.week === mondayOf() && !(W.partial && navigator.onLine);

const title = () => `Wochenmix vom ${new Date(W.week + 'T12:00').toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}`;
const newOnes = () => W.tracks.filter((t) => t.temp).length;
const about = () => {
  const n = newOnes();
  return n === W.tracks.length ? 'Beliebte freie Songs. Je mehr du hörst, desto besser trifft der Mix deinen Geschmack.' : n ? `Deine Lieblinge und ${plural(n, 'neuer Song', 'neue Songs')}, passend zu dem, was du hörst.` : 'Songs aus deiner Bibliothek, passend zu dem, was du hörst.';
};

export const weeklyHome = () => '<section id="home-weekly"></section>';
export async function fillWeekly() {
  if (!$('#home-weekly')) return;
  if (!current()) await load();
  const el = $('#home-weekly');
  if (!el || !W.tracks.length) return;
  el.innerHTML = `<div class="weekly">${groupCover(W.tracks, 'md', W.week, 'sparkle')}<div><h2>Dein Wochenmix</h2><p>${about()} Jeden Montag neu.</p>
    <div class="row"><button class="btn btn-primary" data-action="weekly-play">${icon('play')}Abspielen</button><button class="btn" data-action="nav" data-view="weekly">Ansehen</button></div></div></div>`;
  hydrateIcons(el);
}

export function viewWeekly() {
  if (!current()) load().then(() => { if (state.route.view === 'weekly' && current()) hooks.rerender(); });
  if (!W.tracks.length) return `<h1>Dein Wochenmix</h1><div class="empty">${icon('sparkle')}<b>Noch kein Mix da</b><p>Füge ein paar Songs hinzu oder geh online. Dann stellt Melody dir jede Woche einen Mix zusammen.</p>
    <button class="btn" data-action="nav" data-view="audius">Freie Musik öffnen</button></div>`;
  return `<div class="hero">${groupCover(W.tracks, 'lg', W.week, 'sparkle')}<div><h1>${title()}</h1><p class="muted">${about()} Am Montag kommt ein neuer.</p>
      <div class="hero-actions"><button class="btn btn-primary" data-action="weekly-play">${icon('play')}Abspielen</button><button class="btn" data-action="weekly-save">${icon('add')}Als Playlist behalten</button></div></div></div>
    ${hooks.trackRows(W.tracks)}`;
}

export const weeklyActions = {
  'weekly-play': () => { player.setShuffle(false); hooks.play(W.tracks.map((t) => t.id).filter(getTrack), 0); },
  'weekly-save': async () => {
    const p = await hooks.createPlaylist(title(), W.tracks.map((t) => t.id).filter(getTrack));
    toast(`„${p.name}“ gespeichert`);
    hooks.go('playlist', p.id);
  },
};
