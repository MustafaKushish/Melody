// Shared playlists: several people fill one playlist. Everybody who has the invitation link may join.
// Each change is one small step (add, remove, move …), so nobody overwrites what somebody else just did.
import crypto from 'node:crypto';
import { db, now, tx } from './db.js';
import { HttpError } from './auth.js';
import { notify } from './connect.js';
import { cleanRef } from '../js/library-data.js';

const MAX_LISTS = 30, MAX_MEMBERS = 20, MAX_ITEMS = 500;
const code = () => crypto.randomBytes(16).toString('base64url');
const cleanName = (v) => {
  const n = String(v || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 100);
  if (!n) throw new HttpError(400, 'Bitte gib der Playlist einen Namen.');
  return n;
};
const count = (sql, ...a) => db.prepare(sql).get(...a).n;

function mine(user, id) {
  const l = db.prepare('SELECT l.* FROM shared_lists l JOIN shared_members m ON m.list_id = l.id WHERE l.id = ? AND m.user_id = ?').get(String(id || ''), user.id);
  if (!l) throw new HttpError(404, 'Diese gemeinsame Playlist gibt es nicht mehr, oder du bist nicht mehr dabei.');
  return l;
}
const memberIds = (id) => db.prepare('SELECT user_id AS id FROM shared_members WHERE list_id = ?').all(id).map((m) => m.id);
const tell = (ids, id) => { for (const u of ids) notify(u, 'together', { id }); };
function changed(id) {
  db.prepare('UPDATE shared_lists SET rev = rev + 1 WHERE id = ?').run(id);
  tell(memberIds(id), id);
}

function out(user, l) {
  const members = db.prepare('SELECT u.id, u.name FROM shared_members m JOIN users u ON u.id = m.user_id WHERE m.list_id = ? ORDER BY m.joined_at, u.id').all(l.id)
    .map((m) => ({ id: m.id, name: m.name, me: m.id === user.id, owner: m.id === l.owner_id }));
  const names = new Map(members.map((m) => [m.id, m.name]));
  const items = db.prepare('SELECT json, added_by AS by FROM shared_items WHERE list_id = ? ORDER BY pos').all(l.id)
    .map((i) => ({ ...JSON.parse(i.json), by: names.get(i.by) || '', mine: i.by === user.id }));
  return { id: l.id, name: l.name, rev: db.prepare('SELECT rev FROM shared_lists WHERE id = ?').get(l.id).rev, owner: l.owner_id === user.id, members, items };
}

export const listTogether = (user) => db.prepare('SELECT l.* FROM shared_lists l JOIN shared_members m ON m.list_id = l.id WHERE m.user_id = ? ORDER BY l.created_at').all(user.id).map((l) => out(user, l));

function join(user, id) {
  if (count('SELECT COUNT(*) AS n FROM shared_members WHERE user_id = ?', user.id) >= MAX_LISTS) throw new HttpError(409, `Du kannst bei höchstens ${MAX_LISTS} gemeinsamen Playlists dabei sein.`);
  db.prepare('INSERT INTO shared_members (list_id, user_id, joined_at) VALUES (?, ?, ?)').run(id, user.id, now());
}

function insert(user, id, items) {
  const refs = (Array.isArray(items) ? items.slice(0, MAX_ITEMS) : []).map(cleanRef).filter(Boolean);
  let n = count('SELECT COUNT(*) AS n FROM shared_items WHERE list_id = ?', id);
  let pos = db.prepare('SELECT COALESCE(MAX(pos), 0) AS n FROM shared_items WHERE list_id = ?').get(id).n;
  let added = 0;
  for (const r of refs) {
    if (db.prepare('SELECT 1 FROM shared_items WHERE list_id = ? AND key = ?').get(id, r.k)) continue;
    if (n >= MAX_ITEMS) throw new HttpError(409, `Höchstens ${MAX_ITEMS} Titel passen in eine gemeinsame Playlist.`);
    db.prepare('INSERT INTO shared_items (list_id, key, json, added_by, pos, added_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, r.k, JSON.stringify(r), user.id, ++pos, now());
    n++; added++;
  }
  return added;
}

export function createTogether(user, body) {
  const id = crypto.randomUUID();
  tx(() => {
    db.prepare('INSERT INTO shared_lists (id, owner_id, name, invite, created_at, rev) VALUES (?, ?, ?, ?, ?, 1)').run(id, user.id, cleanName(body.name), code(), now());
    join(user, id);
    insert(user, id, body.items);
  });
  tell([user.id], id);
  return { list: out(user, mine(user, id)) };
}

export function addItems(user, body) {
  const l = mine(user, body.id);
  const added = tx(() => insert(user, l.id, body.items));
  if (added) changed(l.id);
  return { added, list: out(user, l) };
}
export function removeItem(user, body) {
  const l = mine(user, body.id);
  if (db.prepare('DELETE FROM shared_items WHERE list_id = ? AND key = ?').run(l.id, String(body.key || '')).changes) changed(l.id);
  return { list: out(user, l) };
}
// Puts a song in front of another one (`before`), or at the end.
export function moveItem(user, body) {
  const l = mine(user, body.id);
  tx(() => {
    const keys = db.prepare('SELECT key FROM shared_items WHERE list_id = ? ORDER BY pos').all(l.id).map((x) => x.key);
    const from = keys.indexOf(String(body.key || ''));
    if (from < 0 || body.key === body.before) return;
    const [k] = keys.splice(from, 1);
    const at = keys.indexOf(String(body.before ?? ''));
    keys.splice(at < 0 ? keys.length : at, 0, k);
    const set = db.prepare('UPDATE shared_items SET pos = ? WHERE list_id = ? AND key = ?');
    keys.forEach((key, i) => set.run(i + 1, l.id, key));
  });
  changed(l.id);
  return { list: out(user, l) };
}
export function renameTogether(user, body) {
  const l = mine(user, body.id);
  db.prepare('UPDATE shared_lists SET name = ? WHERE id = ?').run(cleanName(body.name), l.id);
  changed(l.id);
  return { list: out(user, mine(user, l.id)) };
}

// ---------- People ----------
export const inviteCode = (user, body) => ({ code: mine(user, body.id).invite });
const byCode = (c) => {
  const l = db.prepare('SELECT * FROM shared_lists WHERE invite = ?').get(String(c || ''));
  if (!l) throw new HttpError(404, 'Diese Einladung gilt nicht mehr. Bitte lass dir einen neuen Link schicken.');
  return l;
};
export function peek(user, c) {
  const l = byCode(c);
  return {
    id: l.id, name: l.name, from: db.prepare('SELECT name FROM users WHERE id = ?').get(l.owner_id)?.name || '',
    songs: count('SELECT COUNT(*) AS n FROM shared_items WHERE list_id = ?', l.id), member: memberIds(l.id).includes(user.id),
  };
}
export function joinTogether(user, body) {
  const l = byCode(body.code);
  const members = memberIds(l.id);
  if (!members.includes(user.id)) {
    if (members.length >= MAX_MEMBERS) throw new HttpError(409, `Hier sind schon ${MAX_MEMBERS} Personen dabei.`);
    join(user, l.id);
    changed(l.id);
  }
  return { list: out(user, l) };
}
// Whoever started the playlist may leave as well: the next person takes over. The last one takes the list along.
function drop(userId, l) {
  db.prepare('DELETE FROM shared_members WHERE list_id = ? AND user_id = ?').run(l.id, userId);
  const next = db.prepare('SELECT user_id AS id FROM shared_members WHERE list_id = ? ORDER BY joined_at, user_id').get(l.id);
  if (!next) db.prepare('DELETE FROM shared_lists WHERE id = ?').run(l.id);
  else if (l.owner_id === userId) db.prepare('UPDATE shared_lists SET owner_id = ? WHERE id = ?').run(next.id, l.id);
}
export function leaveTogether(user, body) {
  const l = mine(user, body.id);
  tx(() => drop(user.id, l));
  changed(l.id);
  tell([user.id], l.id);
  return { ok: true };
}
export function kick(user, body) {
  const l = mine(user, body.id);
  const who = Number(body.member);
  if (l.owner_id !== user.id || who === user.id) throw new HttpError(403, 'Nur wer die Playlist gestartet hat, kann andere entfernen.');
  tx(() => {
    drop(who, l);
    db.prepare('UPDATE shared_lists SET invite = ? WHERE id = ?').run(code(), l.id); // the old link must not lead back in
  });
  changed(l.id);
  tell([who], l.id);
  return { list: out(user, l) };
}
// Called before an account is deleted, so the others keep their playlist.
export function leaveAll(userId) {
  const lists = db.prepare('SELECT l.* FROM shared_lists l JOIN shared_members m ON m.list_id = l.id WHERE m.user_id = ?').all(userId);
  tx(() => { for (const l of lists) drop(userId, l); });
  for (const l of lists) changed(l.id);
}
