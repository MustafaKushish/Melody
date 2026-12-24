// ─────────────────────────────────────────────────────────────
//  Melody – Preise & Einstellungen (zentral, eine Stelle für alles)
// ─────────────────────────────────────────────────────────────
// Alle Preise in Cent, inklusive 19 % MwSt.
// Kalkulation (siehe README → "Preiskalkulation"):
//   Schüler 2,49 € → netto 2,09 € → nach Zahlungsgebühren ≈ 1,80 € (bewusst knapp kalkuliert)
//   Monatlich 4,99 € → netto 4,19 € → nach Zahlungsgebühren ≈ 3,87 €
//   Jährlich 49,99 € → netto 42,01 € → nach Gebühren ≈ 41,01 € (≈ 3,42 €/Monat)
//   Laufende Kosten pro Kunde (Server, KI, Lyrics, Support) ≈ 0,40–0,90 €/Monat
//   → gesunde Marge, trotzdem weniger als die Hälfte von Spotify/Apple Music.

export const CURRENCY = 'eur';

export const PLANS = {
  monthly: {
    id: 'monthly',
    name: 'Melody Premium – Monatlich',
    priceCents: 499,
    interval: 'month',
    months: 1,
    note: 'Monatlich kündbar',
  },
  yearly: {
    id: 'yearly',
    name: 'Melody Premium – Jährlich',
    priceCents: 4999,
    interval: 'year',
    months: 12,
    note: '2 Monate geschenkt',
    badge: 'Beliebteste Wahl',
  },
  // Schüler, Azubis & Studierende: halber Preis. Nur mit bestätigtem Status buchbar.
  student_monthly: {
    id: 'student_monthly',
    name: 'Melody Schüler & Studenten – Monatlich',
    priceCents: 249,
    interval: 'month',
    months: 1,
    note: 'Halber Preis für Schule, Ausbildung & Studium',
    student: true,
  },
  student_yearly: {
    id: 'student_yearly',
    name: 'Melody Schüler & Studenten – Jährlich',
    priceCents: 2499,
    interval: 'year',
    months: 12,
    note: '2 Monate geschenkt',
    student: true,
  },
};

// Schüler-Nachweis: Selbstauskunft wird sofort bestätigt (1 = an) und gilt bis zum angegebenen
// Datum, höchstens 12 Monate. Mit 0 prüft ein Admin jede Anfrage (POST /api/admin/students/decide).
export const STUDENT_AUTO_APPROVE = process.env.MELODY_STUDENT_AUTO_APPROVE !== '0';
export const ADMIN_TOKEN = process.env.MELODY_ADMIN_TOKEN || '';
// Admin-Konto: wird bei jedem Start angelegt bzw. auf dieses Passwort gesetzt. Nur als geheime Umgebungsvariable
// setzen, nie in den Code schreiben. Ohne Passwort gibt es kein Admin-Konto.
export const ADMIN_EMAIL = (process.env.MELODY_ADMIN_EMAIL || '').trim().toLowerCase();
export const ADMIN_PASSWORD = process.env.MELODY_ADMIN_PASSWORD || '';

// Gutscheine: einmalige Zahlung, kein Abo. Code kann verschenkt werden.
export const VOUCHERS = {
  v1: { id: 'v1', months: 1, priceCents: 499, name: 'Melody Gutschein – 1 Monat' },
  v3: { id: 'v3', months: 3, priceCents: 1449, name: 'Melody Gutschein – 3 Monate' },
  v6: { id: 'v6', months: 6, priceCents: 2799, name: 'Melody Gutschein – 6 Monate' },
  v12: { id: 'v12', months: 12, priceCents: 4999, name: 'Melody Gutschein – 12 Monate' },
};

// Kostenlose Testphase nach der Registrierung (0 = keine).
export const TRIAL_DAYS = 7;

// KI-Empfehlungen: Modell und Tageslimit pro Kunde (schützt die Marge).
export const AI_MODEL = process.env.MELODY_AI_MODEL || 'claude-opus-5-5';
export const AI_DAILY_LIMIT = Number(process.env.MELODY_AI_DAILY_LIMIT || 5);

export const PORT = Number(process.env.PORT || 8080);
// On Render the public address is provided automatically (RENDER_EXTERNAL_URL).
export const PUBLIC_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
export const DB_PATH = process.env.MELODY_DB || new URL('./data/melody.db', import.meta.url).pathname;

export const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || '';
export const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || '';
// Testmodus ohne echte Zahlungen: nur wenn Stripe fehlt UND nicht in Produktion
// (oder ausdrücklich erlaubt). In Produktion ohne Stripe ist Bezahlen deaktiviert.
export const DEMO_PAYMENTS = !STRIPE_SECRET_KEY &&
  (process.env.NODE_ENV !== 'production' || process.env.MELODY_DEMO_PAYMENTS === '1');

export const SESSION_DAYS = 60;

// Weltweite Song-Erkennung (wie Shazam) über https://audd.io – ohne Token erkennt Melody nur den eigenen Katalog.
export const AUDD_API_TOKEN = process.env.AUDD_API_TOKEN || '';
export const AUDD_URL = process.env.AUDD_URL || 'https://api.audd.io/';

// E-Mails (Passwort vergessen, Adresse bestätigen) über https://resend.com – ohne Schlüssel gibt es keinen Versand.
export const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
export const MAIL_FROM = process.env.MAIL_FROM || '';
export const MAIL_URL = process.env.MAIL_URL || 'https://api.resend.com/emails';

// Set to 1 when running behind exactly one reverse proxy (e.g. nginx) that appends to X-Forwarded-For.
export const TRUST_PROXY = process.env.TRUST_PROXY === '1';
// With several proxies in front: the header in which the outermost one reports the visitor's address
// (Cloudflare/Render: cf-connecting-ip). Only used together with TRUST_PROXY=1, and only safe if the proxy overwrites it.
export const CLIENT_IP_HEADER = (process.env.CLIENT_IP_HEADER || '').toLowerCase();
