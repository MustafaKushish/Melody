// "Problem melden": testers write down what went wrong. With a server the admin reads it there; without one the text can be shared.
import { api, DEMO } from './api.js';
import { esc, state, toast, openSheet, closeSheet } from './core.js';
import { icon } from './icons.js';
import { player } from './player.js';
import { isNative } from './native.js';

const DRAFT = 'melody.report';
let version = '';
export const setVersion = (v) => { version = v; };
// Only what helps to find the mistake: no songs, no names.
function info() {
  const installed = isNative() ? 'Android-App' : matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 'installiert' : 'im Browser';
  return [`Melody ${version}`, installed, `Seite ${state.from || state.route.view}`, `Wiedergabe ${player.mode}${player.playing ? ' läuft' : ' steht'}`, navigator.onLine ? 'online' : 'offline', `${innerWidth}×${innerHeight}`, navigator.userAgent].join(' | ').slice(0, 500);
}

export const feedbackPanel = () => `<div class="panel"><h3>Etwas klappt nicht?</h3><p>Schreib kurz auf, was passiert ist. So lässt es sich beheben.</p>
  <button class="btn" data-action="report">${icon('mail')}Problem melden</button></div>`;

export const feedbackActions = {
  report: () => {
    openSheet(`<h3>Problem melden</h3><form data-form="report" class="report">
      <label for="rp-text">Was hast du gemacht, und was ist passiert?</label>
      <textarea class="input" id="rp-text" name="text" rows="6" maxlength="3000" required minlength="5">${esc(localStorage.getItem(DRAFT) || '')}</textarea>
      <details><summary>Das wird mitgeschickt</summary><p class="muted small">${DEMO ? '' : 'Dein Name, deine E-Mail und: '}${esc(info())}</p></details>
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-action="close-sheet">Abbrechen</button><button class="btn btn-primary">${DEMO ? (navigator.share ? 'Teilen' : 'Text kopieren') : 'Absenden'}</button></div></form>`);
  },
};
export const feedbackForms = {
  report: async (form) => {
    const text = form.text.value.trim();
    if (DEMO) {
      const all = `Problem in Melody:\n${text}\n\n${info()}`;
      try {
        if (navigator.share) await navigator.share({ title: 'Problem in Melody', text: all });
        else { await navigator.clipboard.writeText(all); toast('Text kopiert. Schick ihn der Person, von der du Melody hast.'); }
      } catch (e) { if (e.name !== 'AbortError') toast('Das hat nicht geklappt. Markiere den Text und kopiere ihn selbst.'); return; }
    } else {
      const b = form.querySelector('.btn-primary');
      b.disabled = true;
      try { await api('/feedback', { method: 'POST', body: { text, info: info() } }); } catch (e) { b.disabled = false; toast(e.message); return; }
      toast('Danke, die Meldung ist angekommen.');
    }
    localStorage.removeItem(DRAFT);
    closeSheet();
  },
};
export function onFeedbackInput(el) {
  if (el.id !== 'rp-text') return false;
  try { localStorage.setItem(DRAFT, el.value); } catch { /* storage full */ }
  return true;
}
