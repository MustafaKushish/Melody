// "Problem melden": what testers noticed, readable on the admin page.
import { db, now } from './db.js';
import { HttpError } from './auth.js';

const clean = (v, n) => String(v || '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, n);

export function addFeedback(user, body) {
  const text = clean(body.text, 3000);
  if (text.length < 5) throw new HttpError(400, 'Bitte beschreibe kurz, was nicht geklappt hat.');
  db.prepare('INSERT INTO feedback (user_id, text, info, created_at) VALUES (?, ?, ?, ?)').run(user.id, text, clean(body.info, 500), now());
  return { ok: true };
}
export const listFeedback = () => db.prepare(`SELECT f.id, f.text, f.info, f.created_at AS createdAt, f.done, u.name, u.email FROM feedback f
  LEFT JOIN users u ON u.id = f.user_id ORDER BY f.done, f.created_at DESC LIMIT 100`).all().map((f) => ({ ...f, done: !!f.done }));
export const openFeedback = () => db.prepare('SELECT COUNT(*) AS n FROM feedback WHERE done = 0').get().n;
export function finishFeedback(body) {
  db.prepare('UPDATE feedback SET done = ? WHERE id = ?').run(body.done === false ? 0 : 1, Number(body.id));
  return { ok: true };
}
