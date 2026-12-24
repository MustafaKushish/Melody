import crypto from 'node:crypto';
import { db, now } from './db.js';
import { TRIAL_DAYS, SESSION_DAYS, PLANS, ADMIN_EMAIL, ADMIN_PASSWORD, PUBLIC_URL } from './config.js';
import { mailEnabled, sendMail } from './mail.js';

const DAY = 86400000;
const COOKIE = 'melody_session';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- Passwords (scrypt) ----------
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(pw, stored) {
  const [alg, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = crypto.scryptSync(pw, Buffer.from(salt, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(actual, expected);
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---------- Sessions ----------
export function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)')
    .run(sha(token), userId, now() + SESSION_DAYS * DAY);
  return token;
}

export function sessionCookie(token, secure) {
  const maxAge = token ? SESSION_DAYS * 86400 : 0;
  return `${COOKIE}=${token || ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

export function userFromRequest(req) {
  const cookies = Object.fromEntries(
    (req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter(([k]) => k).map(([k, ...v]) => [k, v.join('=')]),
  );
  const token = cookies[COOKIE];
  if (!token) return null;
  const row = db.prepare(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
                          WHERE s.token_hash = ? AND s.expires > ?`).get(sha(token), now());
  if (row) row._token = token;
  return row || null;
}

export function destroySession(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
}

// ---------- Users ----------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function register({ name, email, password, acceptTerms }) {
  name = String(name || '').trim().slice(0, 60);
  email = String(email || '').trim().toLowerCase();
  password = String(password || '');
  if (!name) throw new HttpError(400, 'Bitte gib deinen Namen ein.');
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Bitte gib eine gültige E-Mail-Adresse ein.');
  if (password.length < 8) throw new HttpError(400, 'Das Passwort muss mindestens 8 Zeichen lang sein.');
  if (!acceptTerms) throw new HttpError(400, 'Bitte stimme den AGB und der Datenschutzerklärung zu.');
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) {
    throw new HttpError(409, 'Für diese E-Mail gibt es bereits ein Konto.');
  }
  const t = now();
  const r = db.prepare(`INSERT INTO users (email, name, pass_hash, created_at, trial_ends)
                        VALUES (?, ?, ?, ?, ?)`).run(email, name, hashPassword(password), t, t + TRIAL_DAYS * DAY);
  return Number(r.lastInsertRowid);
}

export function login({ email, password }) {
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim().toLowerCase());
  // Always run scrypt so response time doesn't reveal whether the email exists.
  const ok = verifyPassword(String(password || ''), u?.pass_hash || 'scrypt$AAAA$AAAA');
  if (!u || !ok) throw new HttpError(401, 'E-Mail oder Passwort ist falsch.');
  return u.id;
}

// ---------- One-time links (forgotten password, address confirmation) ----------
// The token sits behind the "#", so it never shows up in server logs or referrers.
export function createLink(userId, kind, hours) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM user_tokens WHERE expires < ? OR (user_id = ? AND kind = ?)').run(now(), userId, kind);
  db.prepare('INSERT INTO user_tokens (token_hash, user_id, kind, expires) VALUES (?, ?, ?, ?)').run(sha(token), userId, kind, now() + hours * 3600000);
  return `${PUBLIC_URL}/#/${kind === 'verify' ? 'verify' : 'reset'}/${token}`;
}

function findToken(token, kinds) {
  const t = db.prepare('SELECT * FROM user_tokens WHERE token_hash = ? AND expires > ?').get(sha(String(token || '')), now());
  if (!t || !kinds.includes(t.kind)) throw new HttpError(400, 'Dieser Link ist abgelaufen oder wurde schon benutzt. Bitte fordere einen neuen an.');
  return t;
}

export function sendVerification(u) {
  if (!mailEnabled() || isAdmin(u) || u.email_verified) return Promise.resolve(false);
  return sendMail(u.email, 'Bitte bestätige deine E-Mail-Adresse', `Hallo ${u.name},

willkommen bei Melody! Bitte bestätige mit diesem Link deine E-Mail-Adresse:

${createLink(u.id, 'verify', 72)}

Der Link gilt 3 Tage. Hast du kein Konto bei Melody erstellt, kannst du diese E-Mail ignorieren.
`);
}

// Never tells whether the address is known: the answer is the same, and the e-mail is sent in the background.
export function forgotPassword(email) {
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim().toLowerCase());
  if (!u || isAdmin(u)) return;
  sendMail(u.email, 'Neues Passwort für Melody', `Hallo ${u.name},

mit diesem Link legst du ein neues Passwort fest:

${createLink(u.id, 'reset', 1)}

Der Link gilt eine Stunde. Hast du das nicht angefordert, kannst du diese E-Mail ignorieren. Dein Passwort bleibt dann unverändert.
`);
}

export function verifyEmail(token) {
  const t = findToken(token, ['verify']);
  db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(t.user_id);
  db.prepare("DELETE FROM user_tokens WHERE user_id = ? AND kind = 'verify'").run(t.user_id);
}

export function resetPassword(token, password) {
  const t = findToken(token, ['reset', 'reset-admin']);
  password = String(password || '');
  if (password.length < 8) throw new HttpError(400, 'Das Passwort muss mindestens 8 Zeichen lang sein.');
  // A link that arrived by e-mail also proves the address; one handed out by the admin does not.
  db.prepare('UPDATE users SET pass_hash = ?, email_verified = MAX(email_verified, ?) WHERE id = ?').run(hashPassword(password), t.kind === 'reset' ? 1 : 0, t.user_id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(t.user_id);
  db.prepare("DELETE FROM user_tokens WHERE user_id = ? AND kind != 'verify'").run(t.user_id);
  return t.user_id;
}

export function getUser(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

// Both settings are required: with the address alone, whoever registers it first would become admin.
const adminConfigured = EMAIL_RE.test(ADMIN_EMAIL) && ADMIN_PASSWORD.length >= 8;
export const isAdmin = (u) => adminConfigured && u.email.toLowerCase() === ADMIN_EMAIL;

// Runs at every start, so the admin can log in even if the database was lost (free hosting plans).
export function ensureAdmin() {
  if (!adminConfigured) {
    if (ADMIN_EMAIL || ADMIN_PASSWORD) console.warn('⚠  Admin-Konto nicht angelegt: gültige MELODY_ADMIN_EMAIL und MELODY_ADMIN_PASSWORD (mind. 8 Zeichen) nötig.');
    return;
  }
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(ADMIN_EMAIL);
  if (!u) {
    register({ name: 'Admin', email: ADMIN_EMAIL, password: ADMIN_PASSWORD, acceptTerms: true });
  } else if (!verifyPassword(ADMIN_PASSWORD, u.pass_hash)) {
    // New password, or someone else registered the address before: end every old session.
    db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(ADMIN_PASSWORD), u.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  }
}

// What the client is allowed to see about the account and its access.
export function publicAccount(u) {
  const t = now();
  const subActive = ['active', 'trialing', 'past_due'].includes(u.sub_status);
  const admin = isAdmin(u);
  const premium = admin || u.premium_until > t || subActive;
  const trial = !premium && u.trial_ends > t;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    createdAt: u.created_at,
    admin,
    emailVerified: admin || !!u.email_verified,
    access: premium || trial,
    status: premium ? 'premium' : trial ? 'trial' : 'expired',
    trialEnds: u.trial_ends,
    premiumUntil: u.premium_until,
    plan: u.plan && PLANS[u.plan] ? { id: u.plan, name: PLANS[u.plan].name } : null,
    subscription: u.stripe_sub ? { status: u.sub_status, cancelAtPeriodEnd: !!u.cancel_at_period_end } : null,
    student: {
      status: u.student_status === 'approved' && u.student_valid_until < t ? 'expired' : u.student_status,
      type: u.student_type,
      school: u.student_school,
      validUntil: u.student_valid_until,
    },
  };
}

export const isStudentVerified = (u) => u.student_status === 'approved' && u.student_valid_until > now();

const STUDENT_TYPES = { schule: 'Schule', ausbildung: 'Ausbildung', studium: 'Studium' };

export function applyStudent(u, body, autoApprove) {
  const type = STUDENT_TYPES[body.type] ? body.type : null;
  const school = String(body.school || '').trim().slice(0, 120);
  if (!type) throw new HttpError(400, 'Bitte wähle Schule, Ausbildung oder Studium.');
  if (school.length < 3) throw new HttpError(400, 'Bitte gib den Namen deiner Schule, Uni oder deines Ausbildungsbetriebs an.');
  if (!body.confirm) throw new HttpError(400, 'Bitte bestätige, dass deine Angaben stimmen.');
  if (!body.guardian) throw new HttpError(400, 'Bitte bestätige: mindestens 16 Jahre oder Einverständnis der Eltern.');
  const m = String(body.validUntil || '').match(/^(\d{4})-(\d{2})$/);
  const max = new Date(); max.setFullYear(max.getFullYear() + 1);
  let until = m ? new Date(Number(m[1]), Number(m[2]), 0, 23, 59).getTime() : max.getTime();
  if (until < now()) throw new HttpError(400, 'Das Datum liegt in der Vergangenheit.');
  until = Math.min(until, max.getTime());
  db.prepare(`UPDATE users SET student_status = ?, student_type = ?, student_school = ?, student_valid_until = ?, student_requested_at = ?
              WHERE id = ?`).run(autoApprove ? 'approved' : 'pending', type, school, until, now(), u.id);
}

export function decideStudent(userId, approve) {
  const r = db.prepare("UPDATE users SET student_status = ? WHERE id = ? AND student_status IN ('pending', 'approved', 'rejected')")
    .run(approve ? 'approved' : 'rejected', userId);
  if (!r.changes) throw new HttpError(404, 'Keine Schüler-Anfrage für dieses Konto.');
}

export function pendingStudents() {
  return db.prepare(`SELECT id, name, email, student_type AS type, student_school AS school, student_valid_until AS validUntil,
                     student_requested_at AS requestedAt, student_status AS status FROM users
                     WHERE student_status = 'pending' ORDER BY student_requested_at`).all();
}

// Adds months of premium on top of whatever remains.
export function extendPremium(userId, months) {
  const u = getUser(userId);
  const base = new Date(Math.max(u.premium_until, now()));
  base.setMonth(base.getMonth() + months);
  db.prepare('UPDATE users SET premium_until = ? WHERE id = ?').run(base.getTime(), userId);
}

export function deleteAccount(userId) {
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
}

// ---------- Simple in-memory rate limit ----------
const hits = new Map();
export function rateLimit(key, max, windowMs) {
  const t = now();
  const arr = (hits.get(key) || []).filter((x) => x > t - windowMs);
  if (arr.length >= max) throw new HttpError(429, 'Zu viele Versuche. Bitte warte kurz.');
  arr.push(t);
  // Re-insert so the map stays ordered by last use, then drop the oldest entry instead of forgetting every limit.
  hits.delete(key);
  hits.set(key, arr);
  if (hits.size > 10000) hits.delete(hits.keys().next().value);
}
