// E-mails (password reset, address confirmation) through the HTTP interface of resend.com.
// Without RESEND_API_KEY and MAIL_FROM Melody works as before; an admin can then hand out reset links.
import { RESEND_API_KEY, MAIL_FROM, MAIL_URL } from './config.js';

export const mailEnabled = () => !!(RESEND_API_KEY && MAIL_FROM);

export async function sendMail(to, subject, text) {
  if (!mailEnabled()) return false;
  try {
    const r = await fetch(MAIL_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: MAIL_FROM, to: [to], subject, text }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) console.error(`E-Mail nicht gesendet (HTTP ${r.status}). Absender-Domain und Schlüssel prüfen.`);
    return r.ok;
  } catch (e) {
    console.error('E-Mail nicht gesendet:', e.message);
    return false;
  }
}
