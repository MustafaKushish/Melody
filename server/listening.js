import crypto from 'node:crypto';
import { db, now, tx } from './db.js';
import { HttpError } from './auth.js';
import { notify } from './connect.js';
import { cleanRef } from '../js/library-data.js';

const MAX_MEMBERS = 20;
const MAX_MESSAGES = 100;
const cleanText = (v, max) => String(v || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const code = () => crypto.randomBytes(6).toString('base64url');

function roomFor(user, id) {
  const room = db.prepare('SELECT r.* FROM listening_rooms r JOIN listening_members m ON m.room_id = r.id WHERE r.id = ? AND m.user_id = ?')
    .get(String(id || ''), user.id);
  if (!room) throw new HttpError(404, 'Dieser Hörraum ist nicht verfügbar.');
  return room;
}

function tell(id, kind) {
  const members = db.prepare('SELECT user_id FROM listening_members WHERE room_id = ?').all(id);
  for (const member of members) notify(member.user_id, 'listening', { id, kind });
}

function output(user, room) {
  const members = db.prepare(`SELECT u.id, u.name FROM listening_members m
    JOIN users u ON u.id = m.user_id WHERE m.room_id = ? ORDER BY m.joined_at, u.id`).all(room.id)
    .map((member) => ({ id: member.id, name: member.name, host: member.id === room.host_id, me: member.id === user.id }));
  const messages = db.prepare(`SELECT id, name, text, created_at AS at FROM listening_messages
    WHERE room_id = ? ORDER BY id DESC LIMIT 50`).all(room.id).reverse();
  return {
    id: room.id, code: room.host_id === user.id ? room.code : '', name: room.name,
    hostId: room.host_id, host: room.host_id === user.id, members,
    state: room.state ? JSON.parse(room.state) : null, messages,
  };
}

export function listRooms(user) {
  return { rooms: db.prepare(`SELECT r.* FROM listening_rooms r
    JOIN listening_members m ON m.room_id = r.id WHERE m.user_id = ? ORDER BY r.created_at DESC`)
    .all(user.id).map((room) => output(user, room)) };
}

export function createRoom(user, body) {
  const name = cleanText(body.name, 80);
  if (!name) throw new HttpError(400, 'Bitte gib dem Hörraum einen Namen.');
  const id = crypto.randomUUID();
  const invite = code();
  tx(() => {
    db.prepare('INSERT INTO listening_rooms (id, code, host_id, name, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, invite, user.id, name, now());
    db.prepare('INSERT INTO listening_members (room_id, user_id, joined_at) VALUES (?, ?, ?)')
      .run(id, user.id, now());
  });
  tell(id, 'members');
  return { room: output(user, roomFor(user, id)) };
}

export function joinRoom(user, body) {
  const room = db.prepare('SELECT * FROM listening_rooms WHERE code = ?').get(cleanText(body.code, 40));
  if (!room) throw new HttpError(404, 'Dieser Einladungslink ist ungültig oder abgelaufen.');
  const existing = db.prepare('SELECT 1 FROM listening_members WHERE room_id = ? AND user_id = ?').get(room.id, user.id);
  if (!existing) {
    const n = db.prepare('SELECT COUNT(*) AS n FROM listening_members WHERE room_id = ?').get(room.id).n;
    if (n >= MAX_MEMBERS) throw new HttpError(409, `Höchstens ${MAX_MEMBERS} Personen passen in einen Hörraum.`);
    db.prepare('INSERT INTO listening_members (room_id, user_id, joined_at) VALUES (?, ?, ?)').run(room.id, user.id, now());
    tell(room.id, 'members');
  }
  return { room: output(user, roomFor(user, room.id)) };
}

export function readRoom(user, id) {
  return { room: output(user, roomFor(user, id)) };
}

export function updateRoomState(user, body) {
  const room = roomFor(user, body.id);
  if (room.host_id !== user.id) throw new HttpError(403, 'Nur der Gastgeber kann die Musik steuern.');
  const item = cleanRef(body.state?.item);
  if (body.state?.item && !item) throw new HttpError(400, 'Dieser Titel kann nicht geteilt werden.');
  const position = Number(body.state?.position);
  const duration = Number(body.state?.duration);
  const state = {
    item,
    position: Number.isFinite(position) ? Math.max(0, Math.min(position, 86400)) : 0,
    duration: Number.isFinite(duration) ? Math.max(0, Math.min(duration, 86400)) : 0,
    playing: !!body.state?.playing && !!item,
    updatedAt: now(),
  };
  db.prepare('UPDATE listening_rooms SET state = ? WHERE id = ?').run(JSON.stringify(state), room.id);
  tell(room.id, 'playback');
  return { ok: true, state };
}

export function postRoomMessage(user, body) {
  const room = roomFor(user, body.id);
  const text = cleanText(body.text, 280);
  if (!text) throw new HttpError(400, 'Schreib eine Nachricht oder sende eine Reaktion.');
  db.prepare('INSERT INTO listening_messages (room_id, user_id, name, text, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(room.id, user.id, user.name, text, now());
  db.prepare(`DELETE FROM listening_messages WHERE room_id = ? AND id NOT IN
    (SELECT id FROM listening_messages WHERE room_id = ? ORDER BY id DESC LIMIT ?)`)
    .run(room.id, room.id, MAX_MESSAGES);
  tell(room.id, 'chat');
  return { ok: true };
}

export function leaveRoom(user, body) {
  const room = roomFor(user, body.id);
  const members = db.prepare('SELECT user_id FROM listening_members WHERE room_id = ?').all(room.id).map((x) => x.user_id);
  if (room.host_id === user.id || members.length === 1) {
    db.prepare('DELETE FROM listening_rooms WHERE id = ?').run(room.id);
    for (const id of members) notify(id, 'listening', { id: room.id, kind: 'ended' });
  } else {
    db.prepare('DELETE FROM listening_members WHERE room_id = ? AND user_id = ?').run(room.id, user.id);
    tell(room.id, 'members');
  }
  return { ok: true };
}
