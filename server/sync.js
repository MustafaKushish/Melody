// Library sync: playlists, favourites, radio stations and podcast subscriptions of one account as a single document.
// The devices merge; the server only stores the latest version and refuses writes based on an older one.
import crypto from 'node:crypto';
import { db, now } from './db.js';
import { HttpError } from './auth.js';

const MAX_BYTES = 1024 * 1024;

const row = (userId) => db.prepare('SELECT lineage, rev, json, updated_at AS updatedAt FROM user_sync WHERE user_id = ?').get(userId);

export function readSync(user) {
  const r = row(user.id);
  return r ? { rev: r.rev, lineage: r.lineage, updatedAt: r.updatedAt, data: JSON.parse(r.json) } : { rev: 0, lineage: '', data: null };
}

export function writeSync(user, { rev, lineage, data }) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.v !== 1) throw new HttpError(400, 'Unbekanntes Format.');
  const json = JSON.stringify(data);
  if (Buffer.byteLength(json) > MAX_BYTES) throw new HttpError(413, 'Deine Playlists sind zu groß für den Abgleich.');
  const cur = row(user.id);
  // The lineage changes when the document is created anew (server lost its data, sync was deleted):
  // a device must then never take "nothing there" for "everything was deleted".
  if (cur ? cur.rev !== rev || cur.lineage !== lineage : rev !== 0) throw new HttpError(409, 'Ein anderes Gerät war schneller.');
  const next = { rev: rev + 1, lineage: cur?.lineage || crypto.randomUUID() };
  db.prepare('INSERT OR REPLACE INTO user_sync (user_id, lineage, rev, json, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run(user.id, next.lineage, next.rev, json, now());
  return next;
}

// Leaves an empty document behind, so the other devices notice and don't simply upload their copy again.
export function deleteSync(user) {
  db.prepare("UPDATE user_sync SET json = 'null', rev = rev + 1, lineage = ?, updated_at = ? WHERE user_id = ?").run(crypto.randomUUID(), now(), user.id);
  const r = row(user.id);
  return { rev: r?.rev || 0, lineage: r?.lineage || '' };
}
