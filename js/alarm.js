// Alarm clock with music. The phone app rings, even when Melody is closed; this page only sets it up.
import { icon } from './icons.js';
import { $, esc, state, hooks, toast, openSheet, closeSheet } from './core.js';
import { app, isNative, saveAlarms, openNative, onNative, snapshot } from './native.js';

const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const when = (a) => (!a.days.length ? 'einmal' : a.days.length === 7 ? 'jeden Tag' : a.days.join() === '1,2,3,4,5' ? 'Montag bis Freitag' : a.days.join() === '6,7' ? 'am Wochenende' : a.days.map((d) => DAYS[d - 1]).join(', '));

// What the alarm can play: radio stations and playlists that stream. Otherwise the ringtone of the phone.
function sources() {
  const s = snapshot();
  return [{ key: 'ring', name: 'Klingelton des Handys', songs: [] },
    ...s.radio.map((r) => ({ key: 'radio:' + r.id, name: r.title, radio: true, songs: [r] })),
    ...s.lists.map((l) => ({ key: 'list:' + l.id, name: l.name, songs: l.songs.slice(0, 50) }))];
}

export function viewAlarm() {
  if (!isNative()) return `<h1>Wecker</h1><div class="empty">${icon('timer')}<b>Der Wecker braucht die Android-App</b><p>Eine Webseite darf dein Handy nicht wecken, wenn sie geschlossen ist. Die Melody-App für Android kann das.</p></div>`;
  const next = app.next ? new Date(app.next) : null;
  return `<h1>Wecker</h1><p class="sub">${next ? `Klingelt ${next.toLocaleDateString('de-DE', { weekday: 'long' })} um ${next.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr.` : 'Kein Wecker gestellt.'}</p>
    ${app.exact ? '' : `<div class="panel warn"><h3>Erlaubnis fehlt</h3><p>Android muss Melody erlauben, dich pünktlich zu wecken. Ohne diese Erlaubnis klingelt es nicht.</p><button class="btn btn-primary" data-action="alarm-allow" data-what="exact">Erlaubnis öffnen</button></div>`}
    ${app.notify ? '' : `<div class="panel warn"><h3>Benachrichtigungen sind aus</h3><p>Darüber stoppst du den Wecker. Bitte schalte sie für Melody ein.</p><button class="btn btn-primary" data-action="alarm-allow" data-what="notify">Einstellungen öffnen</button></div>`}
    ${app.alarms.length ? `<div class="panel alarms">${app.alarms.map((a) => `<div class="alarm${a.on ? '' : ' off'}">
      <button class="alarm-open" data-action="alarm-edit" data-id="${esc(a.id)}" aria-label="Wecker ${esc(a.time)} bearbeiten"><b>${esc(a.time)}</b><span>${esc(when(a))}</span><span class="muted small">${esc(a.name)}</span></button>
      <label class="switch"><input type="checkbox" data-alarm="${esc(a.id)}" aria-label="Wecker ${esc(a.time)}" ${a.on ? 'checked' : ''}><span></span></label></div>`).join('')}</div>`
    : `<div class="empty">${icon('timer')}<b>Mit Musik aufwachen</b><p>Stell einen Wecker und such dir einen Radiosender oder eine Playlist aus.</p></div>`}
    <div class="row"><button class="btn btn-primary" data-action="alarm-edit">${icon('add')}Neuer Wecker</button></div>
    <p class="muted small" style="margin-top:16px">Klappt die Musik nicht, zum Beispiel ohne Internet, klingelt nach wenigen Sekunden der Klingelton deines Handys. Probier den Wecker einmal aus, bevor du dich auf ihn verlässt.</p>`;
}

export const alarmActions = {
  'alarm-edit': (el) => {
    const a = app.alarms.find((x) => x.id === el.dataset.id) || { time: '07:00', days: [1, 2, 3, 4, 5], key: '' };
    const list = sources();
    const key = a.key || (list[1] || list[0]).key;
    openSheet(`<h3>${a.id ? 'Wecker bearbeiten' : 'Neuer Wecker'}</h3><form data-form="alarm" data-id="${esc(a.id || '')}" class="alarm-form">
      <input class="input alarm-time" type="time" name="time" value="${esc(a.time)}" required aria-label="Uhrzeit">
      <fieldset class="alarm-days"><legend>An diesen Tagen</legend>${DAYS.map((d, i) => `<label><input type="checkbox" name="day" value="${i + 1}" aria-label="${LONG[i]}" ${a.days.includes(i + 1) ? 'checked' : ''}><span>${d}</span></label>`).join('')}</fieldset>
      <p class="muted small">Ohne Tag klingelt er nur einmal.</p>
      <label for="alarm-src">Womit?</label><select class="input" id="alarm-src" name="src">${a.key && !list.some((s) => s.key === a.key) ? `<option value="${esc(a.key)}" selected>${esc(a.name)}</option>` : ''}${list.map((s) => `<option value="${esc(s.key)}"${s.key === key ? ' selected' : ''}>${s.radio ? 'Radio: ' : ''}${esc(s.name)}</option>`).join('')}</select>
      ${list.length === 1 ? '<p class="muted small">Speichere einen Radiosender mit dem Herz, dann kannst du ihn hier auswählen.</p>' : ''}
      <div class="row" style="justify-content:flex-end">${a.id ? `<button type="button" class="btn btn-danger" data-action="alarm-delete" data-id="${esc(a.id)}">Löschen</button>` : ''}<button type="button" class="btn" data-action="close-sheet">Abbrechen</button><button class="btn btn-primary">Speichern</button></div></form>`);
  },
  'alarm-delete': (el) => { closeSheet(); saveAlarms(app.alarms.filter((a) => a.id !== el.dataset.id)); hooks.rerender(); },
  'alarm-allow': (el) => openNative(el.dataset.what),
};
export const alarmForms = {
  alarm: (form) => {
    const old = app.alarms.find((x) => x.id === form.dataset.id);
    const src = sources().find((s) => s.key === form.src.value);
    const a = {
      id: old?.id || `w${Date.now().toString(36)}`, time: form.time.value, on: true, days: [...form.querySelectorAll('[name=day]:checked')].map((x) => +x.value),
      ...(src ? { key: src.key, name: src.name, songs: src.songs.map(({ title, url }) => ({ title, url })) } : { key: old.key, name: old.name, songs: old.songs }),
    };
    if (!old && app.alarms.length >= 20) { toast('Mehr als 20 Wecker gehen nicht.'); return; }
    closeSheet();
    saveAlarms(old ? app.alarms.map((x) => (x === old ? a : x)) : [...app.alarms, a].sort((x, y) => (x.time < y.time ? -1 : 1)));
    toast(`Wecker auf ${a.time} Uhr gestellt`);
    hooks.rerender();
  },
};
export function onAlarmChange(el) {
  if (!el.dataset.alarm) return false;
  saveAlarms(app.alarms.map((a) => (a.id === el.dataset.alarm ? { ...a, on: el.checked, at: 0 } : a)));
  hooks.rerender();
  return true;
}
onNative((m) => { if (m.type === 'hello' && state.route.view === 'alarm' && $('#sheet').hidden) hooks.rerender(); });
