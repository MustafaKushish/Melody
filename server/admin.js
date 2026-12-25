// What the admin page of the app shows and does.
import fs from 'node:fs';
import { db, now, tx } from './db.js';
import { HttpError, getUser, publicAccount, extendPremium, isAdmin, createLink } from './auth.js';
import { createVoucher } from './billing.js';
import { openFeedback } from './feedback.js';
import { mailEnabled } from './mail.js';
import { aiEnabled } from './ai.js';
import { recognitionEnabled } from './recognize.js';
import { STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, PUBLIC_URL } from './config.js';

const count = (sql, ...args) => db.prepare(sql).get(...args).n;
const LEGAL = ['impressum', 'datenschutz', 'agb', 'widerruf'];
const legalReady = () => LEGAL.every((f) => {
  try { return !/<b>Vorlage:<\/b>|\[[^\]<]*(?:Name|Straße|PLZ|Anschrift|E-Mail)[^\]<]*\]/.test(fs.readFileSync(new URL(`../legal/${f}.html`, import.meta.url), 'utf8')); } catch { return false; }
});

export function overview() {
  const t = now();
  return {
    users: count('SELECT COUNT(*) AS n FROM users'),
    premium: count(`SELECT COUNT(*) AS n FROM users WHERE premium_until > ? OR sub_status IN ('active', 'trialing', 'past_due')`, t),
    week: count('SELECT COUNT(*) AS n FROM users WHERE created_at > ?', t - 7 * 86400000),
    vouchersOpen: count('SELECT COUNT(*) AS n FROM vouchers WHERE redeemed_at IS NULL'),
    reports: openFeedback(),
    // What still has to be set up before selling subscriptions.
    checks: [
      { id: 'https', ok: PUBLIC_URL.startsWith('https://'), label: 'Sichere Adresse (https)' },
      { id: 'disk', ok: !!process.env.MELODY_DB, label: 'Dauerhafter Speicher', hint: 'MELODY_DB auf ein dauerhaftes Laufwerk legen. Im kostenlosen Render-Plan gehen Konten beim Einschlafen verloren.' },
      { id: 'mail', ok: mailEnabled(), label: 'E-Mail-Versand', hint: 'RESEND_API_KEY und MAIL_FROM eintragen. Bis dahin erstellst du Passwort-Links hier selbst.' },
      { id: 'stripe', ok: /^sk_live_|^rk_live_/.test(STRIPE_SECRET_KEY) && !!STRIPE_WEBHOOK_SECRET, label: 'Echte Zahlungen (Stripe)', hint: STRIPE_SECRET_KEY ? 'Stripe ist im Testmodus oder STRIPE_WEBHOOK_SECRET fehlt.' : 'STRIPE_SECRET_KEY und STRIPE_WEBHOOK_SECRET eintragen.' },
      { id: 'legal', ok: legalReady(), label: 'Rechtstexte', hint: 'Impressum, Datenschutz, AGB und Widerruf sind noch Vorlagen mit Platzhaltern.' },
      { id: 'ai', ok: aiEnabled(), optional: true, label: 'KI-Mix', hint: 'Freiwillig: ANTHROPIC_API_KEY. Ohne Schlüssel stellt die App die Mixe selbst zusammen.' },
      { id: 'audd', ok: recognitionEnabled(), optional: true, label: 'Weltweite Song-Erkennung', hint: 'Freiwillig: AUDD_API_TOKEN. Ohne Schlüssel erkennt Melody nur den eigenen Katalog.' },
    ],
  };
}

export function listUsers(q) {
  const like = `%${String(q || '').trim().slice(0, 100).replace(/[\\%_]/g, '\\$&')}%`;
  return db.prepare(`SELECT * FROM users WHERE email LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\' ORDER BY created_at DESC LIMIT 50`).all(like, like)
    .map((u) => {
      const a = publicAccount(u);
      return { id: a.id, name: a.name, email: a.email, createdAt: a.createdAt, admin: a.admin, status: a.status, trialEnds: a.trialEnds, premiumUntil: a.premiumUntil, emailVerified: a.emailVerified };
    });
}

const target = (id) => {
  const u = getUser(Number(id));
  if (!u) throw new HttpError(404, 'Dieses Konto gibt es nicht.');
  return u;
};
const months = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 24) throw new HttpError(400, 'Bitte 1 bis 24 Monate wählen.');
  return n;
};

export function grant(body) {
  const u = target(body.userId);
  extendPremium(u.id, months(body.months));
  return { premiumUntil: getUser(u.id).premium_until };
}

// For people who write to the admin because they forgot their password.
export function resetLink(body) {
  const u = target(body.userId);
  if (isAdmin(u)) throw new HttpError(409, 'Das Admin-Passwort änderst du beim Server unter MELODY_ADMIN_PASSWORD.');
  return { url: createLink(u.id, 'reset-admin', 24), hours: 24 };
}

export function newVouchers(admin, body) {
  const n = Number(body.count);
  if (!Number.isInteger(n) || n < 1 || n > 50) throw new HttpError(400, 'Bitte 1 bis 50 Gutscheine wählen.');
  const m = months(body.months);
  return { months: m, codes: tx(() => Array.from({ length: n }, () => createVoucher(m, admin?.id ?? null))) };
}

export const listVouchers = () => db.prepare('SELECT code, months, created_at AS createdAt, redeemed_at AS redeemedAt FROM vouchers ORDER BY created_at DESC LIMIT 100').all();
