'use strict';
/* PUR Portal – Kalender (Arbeitsplaner + Ämtli + Rampe), Ämtli, Rampensitzung, Verwaltung.
   Daten: Supabase (Ämtli/Rampe/Benutzer/Bilder) + verschlüsselte Planerdaten aus dem GitHub-Repo.
   Ohne Supabase-Konfiguration läuft ein Demo-Modus mit Daten im Browser (localStorage). */

const CFG = window.PUR_CONFIG || {};
const DEMO = !CFG.supabaseUrl || new URLSearchParams(location.search).has('demo');
const LOGIN_DOMAIN = '@benutzer.pur-schreinerei.ch';
const POLL_MS = 60000;

/* =====================================================================================
   Hilfsfunktionen
   ===================================================================================== */
const pad = n => String(n).padStart(2, '0');
function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
function btn(cls, text, onClick, type = 'button') { const b = el('button', cls, text); b.type = type; if (onClick) b.addEventListener('click', onClick); return b; }
const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64e = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2));

const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pd = s => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const mondayOf = d => { const x = startOfDay(d); return addDays(x, -((x.getDay() + 6) % 7)); };
const today = () => startOfDay(new Date());
function isoWeek(d) { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const n = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - n); return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7); }
const fmtDate = d => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
const fmtTime = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const fmtStamp = iso => { const d = new Date(iso); return `${fmtDate(d)} ${fmtTime(d)}`; };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const dayFmt = new Intl.DateTimeFormat('de-CH', { weekday: 'long', day: 'numeric', month: 'long' });
const dayShort = new Intl.DateTimeFormat('de-CH', { weekday: 'short', day: 'numeric', month: 'short' });
const monthFmt = new Intl.DateTimeFormat('de-CH', { month: 'long', year: 'numeric' });
const wdFmt = new Intl.DateTimeFormat('de-CH', { weekday: 'long' });
function relDay(d) {
  const diff = Math.round((d - today()) / 864e5);
  if (diff === 0) return 'Heute'; if (diff === 1) return 'Morgen'; if (diff === -1) return 'Gestern';
  return cap(dayShort.format(d));
}
const wdShort = new Intl.DateTimeFormat('de-CH', { weekday: 'short' });
/** Fälligkeit auf der Ämtli-Karte, z.B. „📅 Fällig Fr. 11.12.2026“ bzw. „📅 Fällig Morgen, Do. 10.12.2026“ */
function faelligText(d) {
  const r = relDay(d), datum = cap(wdShort.format(d)) + ' ' + fmtDate(d);
  return '📅 Fällig ' + (/^(Heute|Morgen|Gestern)$/.test(r) ? r + ', ' + datum : datum);
}
function store(key, val) { try { if (val === undefined) return JSON.parse(localStorage.getItem(key) || 'null'); if (val === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(val)); } catch (e) { return null; } }

let toastTimer;
function toast(msg, bad) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = el('div', 'toast' + (bad ? ' bad' : ''), msg); t.setAttribute('role', 'status'); document.body.append(t);
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.remove(), bad ? 5000 : 2500);
}
async function run(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(okMsg); return r; }
  catch (e) { console.error(e); toast(e.message || String(e), true); throw e; }
}

const ICONS = {
  cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="16" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/></svg>',
  aemtli: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6h11M9 12h11M9 18h11"/><path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/></svg>',
  rampe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16M6 20V10l6-5 6 5v10"/><path d="M10 20v-5h4v5"/></svg>',
  admin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M17 7h4M19 5v4"/></svg>'
};

/* =====================================================================================
   Datenzugriff – Supabase
   ===================================================================================== */
function supabaseApi() {
  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'pur-portal-auth' }
  });
  const ok = ({ data, error }) => { if (error) throw new Error(translate(error.message)); return data; };
  function translate(m) {
    if (/invalid login credentials/i.test(m)) return 'Benutzername oder Passwort falsch.';
    if (/banned/i.test(m)) return 'Dieser Benutzer ist deaktiviert.';
    if (/failed to fetch|network/i.test(m)) return 'Keine Verbindung zum Server.';
    if (/row-level security/i.test(m)) return 'Keine Berechtigung.';
    return m;
  }
  const bucket = () => sb.storage.from('bilder');
  const api = {
    async profile(id) {
      const p = ok(await sb.from('profil').select('*').eq('id', id).maybeSingle());
      if (!p || !p.aktiv) { await sb.auth.signOut(); throw new Error('Dieser Benutzer ist deaktiviert.'); }
      return p;
    },
    async currentUser() {
      const { data } = await sb.auth.getSession();
      return data.session ? api.profile(data.session.user.id) : null;
    },
    async login(user, pass) {
      const res = await sb.auth.signInWithPassword({ email: user.trim().toLowerCase() + LOGIN_DOMAIN, password: pass });
      const data = ok(res);
      return api.profile(data.user.id);
    },
    async logout() { await sb.auth.signOut(); },
    async loadAll() {
      const since = ymd(addDays(today(), -150));
      const [profil, aemtli, erledigt, rampe, bild, einst] = await Promise.all([
        sb.from('profil').select('*').order('name'),
        sb.from('aemtli').select('*'),
        sb.from('aemtli_erledigt').select('*').gte('datum', since),
        sb.from('rampe').select('*'),
        sb.from('bild').select('*').order('erstellt_am'),
        sb.from('einstellung').select('*')
      ]).then(rs => rs.map(ok));
      return { profil, aemtli, erledigt, rampe, bild, einstellung: Object.fromEntries(einst.map(e => [e.schluessel, e.wert])) };
    },
    async saveAemtli(a) {
      const liste = a.wer_liste || [];
      const row = { wer_liste: liste, wer: liste[0] || null, was: a.was, wie: a.wie, wo: a.wo, bemerkung: a.bemerkung, serie: a.serie, start_datum: a.start_datum, end_datum: a.end_datum || null };
      return a.id ? ok(await sb.from('aemtli').update(row).eq('id', a.id).select().single())
                  : ok(await sb.from('aemtli').insert(row).select().single());
    },
    async deleteAemtli(id, bilder) {
      if (bilder.length) await bucket().remove(bilder.map(b => b.pfad));
      ok(await sb.from('aemtli').delete().eq('id', id));
    },
    trash: (art, id) => api.rpc('papierkorb', { p_art: art, p_id: id, p_rein: true }),
    restore: (art, id) => api.rpc('papierkorb', { p_art: art, p_id: id, p_rein: false }),
    async tickAemtli(id, datum, on, status = 'erledigt', grund = '') {
      if (on) ok(await sb.from('aemtli_erledigt').insert(status === 'erledigt' ? { aemtli_id: id, datum } : { aemtli_id: id, datum, status, grund }));
      else ok(await sb.from('aemtli_erledigt').delete().eq('aemtli_id', id).eq('datum', datum));
    },
    async loadErledigt(von, bis) {
      const out = [];
      for (let i = 0; ; i += 1000) {
        const rows = ok(await sb.from('aemtli_erledigt').select('*').gte('datum', von).lte('datum', bis).order('datum').range(i, i + 999));
        out.push(...rows); if (rows.length < 1000) return out;
      }
    },
    async saveRampe(r) {
      const liste = r.wer_liste || [];
      const row = { wer_liste: liste, wer: liste[0] || null, was: r.was, bemerkungen: r.bemerkungen, termin: r.termin || null };
      return r.id ? ok(await sb.from('rampe').update(row).eq('id', r.id).select().single())
                  : ok(await sb.from('rampe').insert(row).select().single());
    },
    async deleteRampe(id, bilder) {
      if (bilder.length) await bucket().remove(bilder.map(b => b.pfad));
      ok(await sb.from('rampe').delete().eq('id', id));
    },
    async tickRampe(id, on) { ok(await sb.from('rampe').update({ erledigt_am: on ? new Date().toISOString() : null }).eq('id', id)); },
    async addBild(kind, parentId, blob) {
      const pfad = `${kind}/${parentId}/${uuid()}.jpg`;
      ok(await bucket().upload(pfad, blob, { contentType: 'image/jpeg', upsert: false }));
      return ok(await sb.from('bild').insert({ [kind + '_id']: parentId, pfad }).select().single());
    },
    async deleteBild(b) { await bucket().remove([b.pfad]); ok(await sb.from('bild').delete().eq('id', b.id)); },
    async bildUrls(pfade) {
      if (!pfade.length) return {};
      const data = ok(await bucket().createSignedUrls(pfade, 3600));
      return Object.fromEntries(data.filter(d => d.signedUrl).map(d => [d.path, d.signedUrl]));
    },
    rpc: async (fn, args) => ok(await sb.rpc(fn, args)),
    createUser: (u, n, admin, pw) => api.rpc('admin_benutzer_erstellen', { p_benutzername: u, p_name: n, p_ist_admin: admin, p_passwort: pw || null }),
    updateUser: (id, u, n) => api.rpc('admin_benutzer_aendern', { p_id: id, p_benutzername: u, p_name: n }),
    setActive: (id, on) => api.rpc('admin_benutzer_aktiv', { p_id: id, p_aktiv: on }),
    setRole: (id, admin, pw) => api.rpc('admin_rolle', { p_id: id, p_ist_admin: admin, p_passwort: pw || null }),
    deleteUser: id => api.rpc('admin_benutzer_loeschen', { p_id: id }),
    setFirmPassword: pw => api.rpc('admin_firmenpasswort', { p_neu: pw }),
    setAdminPassword: (id, pw) => api.rpc('admin_passwort_setzen', { p_id: id, p_neu: pw }),
    setPlanerPassphrase: v => api.rpc('admin_planer_passphrase', { p_wert: v }),
    async changeOwnPassword(pw) { ok(await sb.auth.updateUser({ password: pw })); }
  };
  return api;
}

/* =====================================================================================
   Datenzugriff – Demo (alles im Browser, gleiche Regeln wie der Server)
   ===================================================================================== */
function demoApi() {
  const KEY = 'pur-demo-db';
  const t0 = today();
  function seed() {
    const users = [['admin', 'Administrator', true], ['mp', 'Michael Purtschert'], ['ms', 'Manuel Schneider'], ['bk', 'Barbara Kammer'], ['sa', 'Stefan Aebi'],
      ['dk', 'Daniel Kummer'], ['ok', 'Oliver Kammer'], ['lg', 'Leana Gilgen'], ['js', 'Julian Schär']];
    const profil = users.map(([u, n, a]) => ({ id: uuid(), benutzername: u, name: n, ist_admin: !!a, aktiv: true, erstellt_am: new Date().toISOString() }));
    const id = u => profil.find(p => p.benutzername === u).id;
    const now = new Date().toISOString();
    const A = (wer, was, wie, wo, serie, start, end) => ({ id: uuid(), wer: id(wer), was, wie, wo, bemerkung: '', serie, start_datum: ymd(start), end_datum: end ? ymd(end) : null, erstellt_von: id('mp'), erstellt_am: now });
    const aemtli = [
      A('ms', 'Absauganlage leeren', 'Säcke wechseln, Filter abklopfen', 'Maschinenraum', 'woechentlich', addDays(mondayOf(t0), 4), null),
      A('lg', 'Kaffeemaschine entkalken', 'Entkalker-Programm laufen lassen', 'Pausenraum', 'monatlich', t0, null),
      A('js', 'Werkstatt wischen', 'Boden wischen, Abfall raus', 'Werkstatt', 'taeglich', addDays(t0, -10), addDays(t0, 60)),
      A('bk', 'Altpapier bündeln', '', 'Büro', 'zweiwoechentlich', addDays(t0, -3), null),
      A('sa', 'Feuerlöscher prüfen', 'Plombe und Druckanzeige kontrollieren', 'ganze Halle', 'einmalig', addDays(t0, 2), null)
    ];
    const rampe = [
      { id: uuid(), wer_liste: [id('dk'), id('sa')], was: 'Beleuchtung Bankraum ersetzen', bemerkungen: 'LED-Röhren bestellen', termin: ymd(addDays(t0, 5)), erfasst_von: id('mp'), erfasst_name: 'Michael Purtschert', erfasst_am: now, erledigt_von: null, erledigt_name: null, erledigt_am: null },
      { id: uuid(), wer_liste: [], was: 'Ordnungssystem Beschläge', bemerkungen: 'Vorschlag an nächster Rampensitzung zeigen', termin: ymd(addDays(t0, -2)), erfasst_von: id('mp'), erfasst_name: 'Michael Purtschert', erfasst_am: now, erledigt_von: null, erledigt_name: null, erledigt_am: null },
      { id: uuid(), wer_liste: [id('ms')], was: 'Leimgerät reinigen', bemerkungen: '', termin: ymd(addDays(t0, -6)), erfasst_von: id('mp'), erfasst_name: 'Michael Purtschert', erfasst_am: now, erledigt_von: id('ms'), erledigt_name: 'Manuel Schneider', erledigt_am: addDays(t0, -5).toISOString() }
    ];
    const erledigt = [{ aemtli_id: aemtli[2].id, datum: ymd(addDays(t0, -1)), erledigt_von: id('js'), erledigt_name: 'Julian Schär', erledigt_am: new Date(Date.now() - 864e5).toISOString() }];
    return { profil, aemtli, erledigt, rampe, bild: [], files: {}, einstellung: { planer_passphrase: '' },
      pw: { firm: 'Schreinerei2020', admin: { [id('admin')]: 'admin123' } } };
  }
  let db = store(KEY) || seed();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { throw new Error('Demo-Speicher voll – bitte weniger/kleinere Bilder.'); } };
  save();
  const me = () => db.profil.find(p => p.id === store('pur-demo-session'));
  const meName = () => me()?.name ?? '?';
  const clone = x => JSON.parse(JSON.stringify(x));
  const needAdmin = () => { if (!me()?.ist_admin) throw new Error('Nur für Admins.'); };
  const checkUser = (u, exceptId) => {
    u = u.trim().toLowerCase();
    if (!/^[a-z0-9._-]{1,30}$/.test(u)) throw new Error('Benutzername darf nur Buchstaben a-z, Ziffern und . _ - enthalten.');
    if (db.profil.some(p => p.benutzername === u && p.id !== exceptId)) throw new Error(`Benutzername "${u}" gibt es schon.`);
    return u;
  };
  const delay = () => new Promise(r => setTimeout(r, 120));
  const api = {
    async currentUser() { const p = me(); return p && p.aktiv ? clone(p) : null; },
    async login(user, pass) {
      await delay();
      const p = db.profil.find(x => x.benutzername === user.trim().toLowerCase());
      const pw = p && (p.ist_admin ? db.pw.admin[p.id] : db.pw.firm);
      if (!p || pw !== pass) throw new Error('Benutzername oder Passwort falsch.');
      if (!p.aktiv) throw new Error('Dieser Benutzer ist deaktiviert.');
      store('pur-demo-session', p.id); return clone(p);
    },
    async logout() { store('pur-demo-session', null); },
    async loadAll() { db = store(KEY) || db; const { pw, files, ...rest } = db; return clone(rest); },
    async saveAemtli(a) {
      await delay();
      const liste = a.wer_liste || [];
      const row = { wer_liste: liste, wer: liste[0] || null, was: a.was, wie: a.wie, wo: a.wo, bemerkung: a.bemerkung, serie: a.serie, start_datum: a.start_datum, end_datum: a.serie === 'einmalig' ? null : (a.end_datum || null) };
      if (row.end_datum && row.end_datum < row.start_datum) throw new Error('Das Enddatum liegt vor dem Startdatum.');
      let r;
      if (a.id) { r = db.aemtli.find(x => x.id === a.id); Object.assign(r, row); }
      else { r = { id: uuid(), ...row, erstellt_von: me().id, erstellt_am: new Date().toISOString() }; db.aemtli.push(r); }
      save(); return clone(r);
    },
    async deleteAemtli(id) {
      needAdmin(); db.aemtli = db.aemtli.filter(x => x.id !== id); db.erledigt = db.erledigt.filter(x => x.aemtli_id !== id);
      db.bild.filter(b => b.aemtli_id === id).forEach(b => delete db.files[b.pfad]); db.bild = db.bild.filter(b => b.aemtli_id !== id); save();
    },
    async tickAemtli(id, datum, on, status = 'erledigt', grund = '') {
      await delay();
      if (on) {
        if (db.erledigt.some(e => e.aemtli_id === id && e.datum === datum)) return;
        db.erledigt.push({ aemtli_id: id, datum, erledigt_von: me().id, erledigt_name: meName(), erledigt_am: new Date().toISOString(), status, grund });
      } else db.erledigt = db.erledigt.filter(e => !(e.aemtli_id === id && e.datum === datum));
      save();
    },
    async trash(art, id) {
      const r = db[art].find(x => x.id === id); if (!r) throw new Error('Eintrag nicht gefunden.');
      Object.assign(r, { geloescht_am: new Date().toISOString(), geloescht_von: me().id, geloescht_name: meName() }); save();
    },
    async restore(art, id) { needAdmin(); Object.assign(db[art].find(x => x.id === id), { geloescht_am: null, geloescht_von: null, geloescht_name: null }); save(); },
    async loadErledigt(von, bis) { db = store(KEY) || db; return clone(db.erledigt.filter(e => e.datum >= von && e.datum <= bis)); },
    async saveRampe(r0) {
      await delay();
      const liste = r0.wer_liste || [];
      const row = { wer_liste: liste, wer: liste[0] || null, was: r0.was, bemerkungen: r0.bemerkungen, termin: r0.termin || null };
      let r;
      if (r0.id) { r = db.rampe.find(x => x.id === r0.id); Object.assign(r, row); }
      else { r = { id: uuid(), ...row, erfasst_von: me().id, erfasst_name: meName(), erfasst_am: new Date().toISOString(), erledigt_von: null, erledigt_name: null, erledigt_am: null }; db.rampe.push(r); }
      save(); return clone(r);
    },
    async deleteRampe(id) {
      needAdmin(); db.rampe = db.rampe.filter(x => x.id !== id);
      db.bild.filter(b => b.rampe_id === id).forEach(b => delete db.files[b.pfad]); db.bild = db.bild.filter(b => b.rampe_id !== id); save();
    },
    async tickRampe(id, on) {
      await delay();
      const r = db.rampe.find(x => x.id === id);
      if (on && !r.erledigt_am) Object.assign(r, { erledigt_von: me().id, erledigt_name: meName(), erledigt_am: new Date().toISOString() });
      if (!on) Object.assign(r, { erledigt_von: null, erledigt_name: null, erledigt_am: null });
      save();
    },
    async addBild(kind, parentId, blob) {
      const pfad = `${kind}/${parentId}/${uuid()}.jpg`;
      db.files[pfad] = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
      const b = { id: uuid(), aemtli_id: kind === 'aemtli' ? parentId : null, rampe_id: kind === 'rampe' ? parentId : null, pfad, erstellt_von: me().id, erstellt_am: new Date().toISOString() };
      db.bild.push(b); save(); return clone(b);
    },
    async deleteBild(b) { delete db.files[b.pfad]; db.bild = db.bild.filter(x => x.id !== b.id); save(); },
    async bildUrls(pfade) { return Object.fromEntries(pfade.filter(p => db.files[p]).map(p => [p, db.files[p]])); },
    async createUser(u, n, admin, pw) {
      needAdmin(); u = checkUser(u);
      if (!n.trim()) throw new Error('Bitte einen Namen angeben.');
      if (admin && (!pw || pw.length < 8)) throw new Error('Admin-Konten brauchen ein eigenes Passwort mit mindestens 8 Zeichen.');
      const p = { id: uuid(), benutzername: u, name: n.trim(), ist_admin: !!admin, aktiv: true, erstellt_am: new Date().toISOString() };
      db.profil.push(p); if (admin) db.pw.admin[p.id] = pw; save(); return p.id;
    },
    async updateUser(id, u, n) { needAdmin(); u = checkUser(u, id); if (!n.trim()) throw new Error('Bitte einen Namen angeben.'); Object.assign(db.profil.find(p => p.id === id), { benutzername: u, name: n.trim() }); save(); },
    async setActive(id, on) { needAdmin(); if (id === me().id && !on) throw new Error('Das eigene Konto kann nicht deaktiviert werden.'); db.profil.find(p => p.id === id).aktiv = on; save(); },
    async setRole(id, admin, pw) {
      needAdmin(); if (id === me().id && !admin) throw new Error('Die eigene Admin-Rolle kann nicht entfernt werden.');
      if (admin && (!pw || pw.length < 8)) throw new Error('Admin-Konten brauchen ein eigenes Passwort mit mindestens 8 Zeichen.');
      db.profil.find(p => p.id === id).ist_admin = admin; if (admin) db.pw.admin[id] = pw; else delete db.pw.admin[id]; save();
    },
    async deleteUser(id) {
      needAdmin(); if (id === me().id) throw new Error('Das eigene Konto kann nicht gelöscht werden.');
      db.profil = db.profil.filter(p => p.id !== id);
      db.aemtli.forEach(a => { a.wer_liste = werListe(a).filter(x => x !== id); a.wer = a.wer_liste[0] || null; }); db.rampe.forEach(r => { r.wer_liste = werListe(r).filter(x => x !== id); r.wer = r.wer_liste[0] || null; }); save();
    },
    async setFirmPassword(pw) { needAdmin(); if (!pw || pw.length < 6) throw new Error('Das Firmenpasswort braucht mindestens 6 Zeichen.'); db.pw.firm = pw; save(); },
    async setAdminPassword(id, pw) { needAdmin(); if (!pw || pw.length < 8) throw new Error('Mindestens 8 Zeichen.'); db.pw.admin[id] = pw; save(); },
    async setPlanerPassphrase(v) { needAdmin(); db.einstellung.planer_passphrase = v; save(); },
    async changeOwnPassword(pw) { if (!pw || pw.length < 8) throw new Error('Mindestens 8 Zeichen.'); db.pw.admin[me().id] = pw; save(); }
  };
  return api;
}

const api = DEMO ? demoApi() : supabaseApi();

/* =====================================================================================
   Zustand
   ===================================================================================== */
const S = {
  me: null,
  db: { profil: [], aemtli: [], erledigt: [], rampe: [], bild: [], einstellung: {} },
  tab: store('pur-tab') || 'aemtli',
  aemtliFilter: store('pur-aemtli-filter') || 'alle',   // 'alle' | 'none' | Profil-ID
  aemtliView: 'offen',
  aemtliOrt: store('pur-aemtli-ort') || 'alle',   // 'alle' | Ort (Feld „Wo“)
  rampeFilter: store('pur-rampe-filter') || 'alle',   // 'alle' | Profil-ID
  rampeView: 'offen',   // 'neu' | 'offen' | 'erledigt'
  cal: { aemtli: store('pur-cal-aemtli') !== false, view: store('pur-view') || 'week', cur: today(), row: store('pur-row') || 'all', back: null },
  planer: { status: 'idle', msg: '', rows: new Map(), cats: new Map(), appts: [], generated: '', hash: '' },
  urls: {},
  papierkorb: { aemtli: [], rampe: [] },
  loaded: false
};
let profById = new Map(), doneMap = new Map();

function indexData() {
  profById = new Map(S.db.profil.map(p => [p.id, p]));
  doneMap = new Map(S.db.erledigt.map(e => [e.aemtli_id + '|' + e.datum, e]));
}
const personName = id => (id && profById.get(id)?.name) || '—';
/** Ämtli/Rampe: Liste der zuständigen Personen (ältere Einträge haben nur "wer") */
const werListe = r => (r.wer_liste && r.wer_liste.length ? r.wer_liste : (r.wer ? [r.wer] : [])).filter(Boolean);
const werNamen = r => { const n = werListe(r).map(id => profById.get(id)?.name).filter(Boolean); return n.length ? n.join(', ') : 'niemand bestimmt'; };
const isStorno = e => !!e && e.status === 'storniert';
const assignable = () => S.db.profil.filter(p => p.aktiv && !p.ist_admin).sort((a, b) => a.name.localeCompare(b.name, 'de'));
const bilderOf = (kind, id) => S.db.bild.filter(b => b[kind + '_id'] === id);

async function reload() {
  const all = await api.loadAll();
  // Gelöschte Einträge liegen im Papierkorb und erscheinen sonst nirgends
  S.papierkorb = { aemtli: all.aemtli.filter(a => a.geloescht_am), rampe: all.rampe.filter(r => r.geloescht_am) };
  S.db = { ...all, aemtli: all.aemtli.filter(a => !a.geloescht_am), rampe: all.rampe.filter(r => !r.geloescht_am) };
  indexData();
  S.loaded = true;
  await refreshUrls();
}
async function refreshUrls() {
  const missing = S.db.bild.map(b => b.pfad).filter(p => !S.urls[p]);
  if (missing.length) Object.assign(S.urls, await api.bildUrls(missing).catch(() => ({})));
}

/* =====================================================================================
   Ämtli: Serien berechnen
   ===================================================================================== */
const SERIE = { einmalig: 'Einmalig', taeglich: 'Täglich (Mo–Fr)', woechentlich: 'Wöchentlich', zweiwoechentlich: 'Alle 2 Wochen', monatlich: 'Monatlich', jaehrlich: 'Jährlich' };

function occurrences(a, from, to) {
  const out = [];
  const start = pd(a.start_datum);
  const end = a.serie === 'einmalig' ? start : (a.end_datum ? pd(a.end_datum) : null);
  const lo = from > start ? from : start;
  const hi = end && end < to ? end : to;
  if (lo > hi) return out;
  switch (a.serie) {
    case 'einmalig': out.push(start); break;
    case 'taeglich':
      for (let d = lo; d <= hi; d = addDays(d, 1)) { const w = d.getDay(); if (w !== 0 && w !== 6) out.push(d); }
      break;
    case 'woechentlich': case 'zweiwoechentlich': {
      const step = a.serie === 'woechentlich' ? 7 : 14;
      const k = Math.ceil(Math.round((lo - start) / 864e5) / step);
      for (let d = addDays(start, k * step); d <= hi; d = addDays(d, step)) out.push(d);
      break;
    }
    case 'monatlich': {
      const day = start.getDate();
      let m = Math.max(0, (lo.getFullYear() - start.getFullYear()) * 12 + lo.getMonth() - start.getMonth() - 1);
      for (;; m++) {
        const y = start.getFullYear(), mo = start.getMonth() + m;
        const d = new Date(y, mo, Math.min(day, new Date(y, mo + 1, 0).getDate()));
        if (d > hi) break;
        if (d >= lo) out.push(d);
      }
      break;
    }
    case 'jaehrlich': {   // gleicher Tag und Monat wie das Startdatum (29.2. → 28.2. in Nicht-Schaltjahren)
      const day = start.getDate(), mo = start.getMonth();
      for (let y = Math.max(start.getFullYear(), lo.getFullYear()); y <= hi.getFullYear(); y++) {
        const d = new Date(y, mo, Math.min(day, new Date(y, mo + 1, 0).getDate()));
        if (d >= lo && d <= hi) out.push(d);
      }
      break;
    }
  }
  return out;
}
const nextOccurrence = (a, from) => occurrences(a, from, addDays(from, 400))[0] || null;

function serieText(a) {
  const s = pd(a.start_datum);
  let t;
  switch (a.serie) {
    case 'einmalig': return `Einmalig am ${fmtDate(s)}`;
    case 'taeglich': t = 'Täglich (Mo–Fr)'; break;
    case 'woechentlich': t = `Wöchentlich am ${wdFmt.format(s)}`; break;
    case 'zweiwoechentlich': t = `Alle 2 Wochen am ${wdFmt.format(s)}`; break;
    case 'monatlich': t = `Monatlich am ${s.getDate()}.`; break;
    case 'jaehrlich': t = `Jährlich am ${s.getDate()}. ${new Intl.DateTimeFormat('de-CH', { month: 'long' }).format(s)}`; break;
  }
  return `${t}, ab ${fmtDate(s)}${a.end_datum ? ' bis ' + fmtDate(pd(a.end_datum)) : ''}`;
}

/** Alle Ämtli-Termine im Bereich als {a, d, done} */
function aemtliItems(from, to, filterFn) {
  const out = [];
  for (const a of S.db.aemtli) {
    if (filterFn && !filterFn(a)) continue;
    for (const d of occurrences(a, from, to)) out.push({ a, d, done: doneMap.get(a.id + '|' + ymd(d)) || null });
  }
  return out.sort((x, y) => x.d - y.d || x.a.was.localeCompare(y.a.was, 'de'));
}
function personFilter() {
  const v = S.aemtliFilter;
  if (v === 'meine') S.aemtliFilter = S.me.id;                       // alte gespeicherte Werte
  else if (v === 'liste' || (v !== 'alle' && v !== 'none' && !profById.has(v))) S.aemtliFilter = 'alle';
  const f = S.aemtliFilter;
  return f === 'alle' ? null : f === 'none' ? (a => !werListe(a).length) : (a => werListe(a).includes(f));
}
/** Alle Orte (Feld „Wo“) der Ämtli, sortiert */
const aemtliOrte = () => [...new Set(S.db.aemtli.map(a => (a.wo || '').trim()).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'de'));
const ortPasst = (a, ort) => ort === 'alle' || (ort === '' ? !(a.wo || '').trim() : (a.wo || '').trim() === ort);
function ortSelect(value, onChange) {
  const o = el('select'); o.setAttribute('aria-label', 'Ort filtern');
  o.append(new Option('Alle Orte', 'alle'));
  aemtliOrte().forEach(w => o.append(new Option('📍 ' + w, w)));
  if (S.db.aemtli.some(a => !(a.wo || '').trim())) o.append(new Option('Ohne Ort', ''));
  o.value = [...o.options].some(x => x.value === value) ? value : 'alle';
  o.addEventListener('change', () => onChange(o.value));
  return o;
}
function overdueAemtli(filterFn) { const t = today(); return aemtliItems(addDays(t, -60), addDays(t, -1), filterFn).filter(i => !i.done); }

/* =====================================================================================
   Arbeitsplaner-Daten (verschlüsselt im GitHub-Repo)
   ===================================================================================== */
const PLANER_KEY = 'pur-key';   // gleicher Schlüssel wie die bisherige Planer-Seite
async function deriveKey(pass, saltB64, iter) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64d(saltB64), iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
}
async function decryptEnv(env, key) {
  const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(env.iv) }, key, b64d(env.ct));
  return JSON.parse(new TextDecoder().decode(buf));
}
const parseIso = s => { const [d, t] = s.split('T'); const [y, m, dd] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number); return new Date(y, m - 1, dd, h, mi); };

async function loadPlaner() {
  const P = S.planer;
  if (!CFG.planerDatenUrl) { P.status = 'none'; return; }
  let env;
  try {
    const r = await fetch(CFG.planerDatenUrl + (CFG.planerDatenUrl.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status === 404 ? 'Noch keine Planerdaten veröffentlicht.' : 'Server-Fehler ' + r.status);
    env = await r.json();
  } catch (e) {
    if (P.status !== 'ok') { P.status = 'error'; P.msg = 'Arbeitsplanung nicht erreichbar' + (e.message ? ' (' + e.message + ')' : '') + '.'; }
    return;
  }
  if (P.status === 'ok' && env.h && env.h === P.hash) return;

  const tryKey = async key => { const payload = await decryptEnv(env, key); applyPlaner(payload, env.h); return true; };
  const saved = store(PLANER_KEY);
  if (saved && saved.salt === env.salt) {
    try { if (await tryKey(await crypto.subtle.importKey('raw', b64d(saved.key), 'AES-GCM', true, ['decrypt']))) return; }
    catch (e) { store(PLANER_KEY, null); }
  }
  const pass = S.db.einstellung.planer_passphrase;
  if (!pass) { P.status = 'error'; P.msg = 'Für die Arbeitsplanung ist kein Passwort hinterlegt (Admin › Verwaltung).'; return; }
  try {
    P.status = P.status === 'ok' ? 'ok' : 'loading';
    const key = await deriveKey(pass, env.salt, env.iter);
    await tryKey(key);
    store(PLANER_KEY, { salt: env.salt, key: b64e(await crypto.subtle.exportKey('raw', key)) });
  } catch (e) {
    P.status = 'error'; P.msg = 'Das hinterlegte Passwort für die Arbeitsplanung passt nicht (Admin › Verwaltung).';
  }
}
function applyPlaner(payload, hash) {
  const P = S.planer, d = payload.data;
  P.generated = payload.generated; P.hash = hash || '';
  P.rows = new Map(d.rows.map(r => [r.id, r]));
  P.cats = new Map(d.categories.map(c => [c.id, c]));
  const order = new Map(d.rows.map((r, i) => [r.id, i]));
  P.appts = d.appointments.filter(a => P.rows.has(a.row)).map(a => ({ ...a, s: parseIso(a.start), e: parseIso(a.end) }))
    .sort((a, b) => order.get(a.row) - order.get(b.row) || a.s - b.s);
  P.status = 'ok'; P.msg = '';
}

/* =====================================================================================
   Blätter (Dialoge), Bilder
   ===================================================================================== */
const sheetHost = document.getElementById('sheetHost');
function openSheet(title, build, onClose) {
  const back = el('div', 'sheet-back'); const sheet = el('div', 'sheet');
  sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true');
  const onKey = e => { if (e.key === 'Escape' && sheetHost.lastChild === back) close(); };
  let closed = false;
  function close() {
    if (closed) return; closed = true;
    back.remove(); document.removeEventListener('keydown', onKey);
    if (!sheetHost.children.length) document.body.style.overflow = '';
    if (onClose) onClose();
  }
  const head = el('div', 'sheet-head'); const h = el('h3', null, title);
  head.append(h, btn('close', '✕', close)); head.lastChild.setAttribute('aria-label', 'Schliessen');
  sheet.append(head);
  build(sheet, close, h);
  back.append(sheet);
  back.addEventListener('click', e => { if (e.target === back) close(); });
  sheetHost.append(back); document.addEventListener('keydown', onKey);
  document.body.style.overflow = 'hidden';
  return close;
}
function confirmSheet(title, text, okText = 'Ja', danger = true) {
  return new Promise(resolve => {
    let answer = false;
    openSheet(title, (s, close) => {
      s.append(el('p', null, text));
      const b = el('div', 'btns');
      b.append(btn('btn', 'Abbrechen', close),
               btn('btn ' + (danger ? 'danger' : 'primary'), okText, () => { answer = true; close(); }));
      s.append(b);
    }, () => resolve(answer));
  });
}

/** Bildansicht: mehrere Bilder, mit Wischen oder Pfeilen nach links/rechts blättern */
function lightbox(srcs, start = 0) {
  if (!Array.isArray(srcs)) srcs = [srcs];
  const lb = el('div', 'lightbox'); const strip = el('div', 'lb-strip');
  srcs.forEach(src => { const s = el('div', 'lb-slide'); const img = el('img'); img.src = src; img.alt = ''; s.append(img); strip.append(s); });
  const close = () => { lb.remove(); window.removeEventListener('keydown', onKey, true); };
  const x = btn('lb-close', '✕', close); x.setAttribute('aria-label', 'Schliessen');
  lb.append(strip, x);
  const cur = () => Math.round(strip.scrollLeft / (strip.clientWidth || 1));
  const go = i => strip.scrollTo({ left: Math.max(0, Math.min(srcs.length - 1, i)) * strip.clientWidth, behavior: 'smooth' });
  if (srcs.length > 1) {
    const prev = btn('lb-nav prev', '‹', () => go(cur() - 1)); prev.setAttribute('aria-label', 'Vorheriges Bild');
    const next = btn('lb-nav next', '›', () => go(cur() + 1)); next.setAttribute('aria-label', 'Nächstes Bild');
    const nr = el('div', 'lb-count');
    const upd = () => { const i = cur(); nr.textContent = `${i + 1} / ${srcs.length}`; prev.hidden = i === 0; next.hidden = i === srcs.length - 1; };
    strip.addEventListener('scroll', upd, { passive: true });
    lb.append(prev, next, nr); requestAnimationFrame(upd);
  }
  strip.addEventListener('click', e => { if (e.target.classList.contains('lb-slide')) close(); });
  const onKey = e => {   // Tasten nur für die Bildansicht (Esc schliesst nicht auch das Fenster dahinter)
    if (!['Escape', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.stopImmediatePropagation(); e.preventDefault();
    if (e.key === 'Escape') close(); else go(cur() + (e.key === 'ArrowLeft' ? -1 : 1));
  };
  window.addEventListener('keydown', onKey, true);
  document.body.append(lb);
  strip.scrollLeft = start * strip.clientWidth;
}

function picGrid(bilder) {
  const g = el('div', 'pics');
  bilder.forEach(b => {
    const p = btn('pic', null, () => {
      const da = bilder.filter(x => S.urls[x.pfad]); const i = da.indexOf(b);
      if (i >= 0) lightbox(da.map(x => S.urls[x.pfad]), i);
    });
    const img = el('img'); img.alt = 'Bild'; img.loading = 'lazy'; if (S.urls[b.pfad]) img.src = S.urls[b.pfad];
    p.append(img); g.append(p);
  });
  return g;
}

async function compressImage(file) {
  const MAX = 1600;
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) {
    src = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Bild kann nicht gelesen werden.')); i.src = URL.createObjectURL(file); });
  }
  const w = src.width, h = src.height, f = Math.min(1, MAX / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * f); c.height = Math.round(h * f);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('Bild konnte nicht verarbeitet werden.')), 'image/jpeg', 0.82));
}

/** Bildfeld für Formulare: bestehende Bilder (löschbar) + neue (Kamera oder Galerie). */
function imageField(existing) {
  const state = { pending: [], removed: [] };
  const wrap = el('div', 'fld'); wrap.append(el('span', null, 'Bilder'));
  const grid = el('div', 'pics');
  const add = el('div', 'pic-add');
  const mkInput = (label, capture) => {
    const l = el('label'); const inp = el('input'); inp.type = 'file'; inp.accept = 'image/*';
    if (capture) inp.setAttribute('capture', 'environment'); else inp.multiple = true;
    l.append(inp, document.createTextNode(label));
    inp.addEventListener('change', async () => {
      for (const f of inp.files) { try { const blob = await compressImage(f); state.pending.push({ blob, url: URL.createObjectURL(blob) }); } catch (e) { toast(e.message, true); } }
      inp.value = ''; draw();
    });
    return l;
  };
  add.append(mkInput('📷 Foto aufnehmen', true), mkInput('🖼 Bild wählen', false));
  function draw() {
    grid.replaceChildren();
    existing.filter(b => !state.removed.includes(b)).forEach(b => {
      const p = el('div', 'pic'); const img = el('img'); img.alt = 'Bild'; if (S.urls[b.pfad]) img.src = S.urls[b.pfad];
      const rm = btn('rm', '✕', () => { state.removed.push(b); draw(); }); rm.setAttribute('aria-label', 'Bild entfernen');
      p.append(img, rm); grid.append(p);
    });
    state.pending.forEach((pnd, i) => {
      const p = el('div', 'pic'); const img = el('img'); img.alt = 'Neues Bild'; img.src = pnd.url;
      const rm = btn('rm', '✕', () => { state.pending.splice(i, 1); draw(); }); rm.setAttribute('aria-label', 'Bild entfernen');
      p.append(img, rm); grid.append(p);
    });
    grid.hidden = !grid.children.length;
  }
  draw();
  wrap.append(grid, add);
  state.node = wrap;
  state.commit = async (kind, parentId) => {
    for (const b of state.removed) await api.deleteBild(b);
    for (const p of state.pending) await api.addBild(kind, parentId, p.blob);
  };
  return state;
}

/* ---------- Formular-Bausteine ---------- */
function field(label, input) { const l = el('label', 'fld'); l.append(el('span', null, label), input.type === 'password' ? pwToggle(input) : input); return l; }
/** Passwortfeld mit Knopf „anzeigen/verbergen“ */
function pwToggle(input) {
  const w = el('div', 'pw');
  const b = btn('pw-eye', '👁', e => {
    e.preventDefault();
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    b.textContent = show ? '🙈' : '👁';
    b.setAttribute('aria-pressed', String(show)); b.setAttribute('aria-label', show ? 'Passwort verbergen' : 'Passwort anzeigen');
    input.focus();
  });
  b.setAttribute('aria-label', 'Passwort anzeigen'); b.setAttribute('aria-pressed', 'false'); b.title = 'Passwort anzeigen/verbergen';
  w.append(input, b); return w;
}
function textInput(value, opts = {}) { const i = el('input'); i.type = opts.type || 'text'; i.value = value ?? ''; Object.assign(i, opts.props || {}); return i; }
function textArea(value) { const t = el('textarea'); t.value = value ?? ''; t.rows = 3; return t; }
/** Mehrfachauswahl Personen (Ämtli und Rampensitzung) */
function werMulti(values, hint = 'Ohne Auswahl erscheint der Punkt unter „Neu“.') {
  const wrap = el('div', 'fld'); wrap.append(el('span', null, 'Wer (mehrere möglich)'));
  const box = el('div', 'chips'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Zuständige Personen');
  const people = [...assignable()];
  values.filter(v => !people.some(p => p.id === v) && profById.get(v)).forEach(v => people.push({ ...profById.get(v), name: profById.get(v).name + ' (inaktiv)' }));
  const inputs = people.map(p => {
    const l = el('label', 'chip'); const c = el('input'); c.type = 'checkbox'; c.value = p.id; c.checked = values.includes(p.id);
    l.append(c, el('span', null, p.name)); box.append(l); return c;
  });
  wrap.append(box, el('p', 'hint', hint));
  return { node: wrap, value: () => inputs.filter(c => c.checked).map(c => c.value) };
}
function werSelect(value) {
  const s = el('select'); s.append(new Option('— niemand bestimmt —', ''));
  assignable().forEach(p => s.append(new Option(p.name, p.id)));
  if (value && !assignable().some(p => p.id === value) && profById.get(value)) s.append(new Option(profById.get(value).name + ' (inaktiv)', value));
  s.value = value || ''; return s;
}

/* =====================================================================================
   Login
   ===================================================================================== */
const app = document.getElementById('app');
function logoImg(cls = 'logo') { const i = el('img', cls); i.src = 'logo.svg'; i.alt = 'PUR'; return i; }
async function inlineLogo() {
  // Logo als Inline-SVG, damit es im Dunkelmodus die Textfarbe übernimmt
  try { const t = await (await fetch('logo.svg')).text(); const d = el('div'); d.innerHTML = t; const s = d.querySelector('svg'); s.classList.add('logo'); return s; }
  catch (e) { return logoImg(); }
}
let LOGO = null;

async function showLogin(message) {
  document.body.classList.add('no-nav');
  app.replaceChildren();
  const box = el('div', 'login'); const form = el('form');
  const logo = LOGO.cloneNode(true);
  form.append(logo, el('div', 'brandname', 'PUR Schreinerei'));
  if (DEMO) form.append(el('div', 'demo-banner', 'Demo-Modus · Daten nur auf diesem Gerät'));
  const user = textInput(store('pur-last-user') || '', { props: { autocomplete: 'username', autocapitalize: 'none', spellcheck: false, placeholder: 'z.B. mp' } });
  const pass = textInput('', { type: 'password', props: { autocomplete: 'current-password' } });
  const err = el('div', 'err', message || '');
  const b = btn('btn primary', 'Anmelden', null, 'submit');
  form.append(field('Benutzername', user), field('Passwort', pass), err, b);
  if (DEMO) form.append(el('p', null, 'Demo: Benutzer z.B. „mp“, Passwort „Schreinerei2020“ · Admin: „admin“ / „admin123“'));
  box.append(form); app.append(box);
  form.addEventListener('submit', async e => {
    e.preventDefault(); err.textContent = ''; b.disabled = true; b.textContent = 'Anmelden …';
    try {
      S.me = await api.login(user.value, pass.value);
      store('pur-last-user', user.value.trim().toLowerCase());
      await start();
    } catch (ex) { err.textContent = ex.message; b.disabled = false; b.textContent = 'Anmelden'; }
  });
  (user.value ? pass : user).focus();
}

/* =====================================================================================
   Grundgerüst
   ===================================================================================== */
const TABS = [['kalender', 'Kalender', 'cal'], ['aemtli', 'Ämtli', 'aemtli'], ['rampe', 'Rampensitzung', 'rampe']];
function buildShell() {
  document.body.classList.remove('no-nav');
  app.replaceChildren();
  const wrap = el('div', 'wrap');
  const header = el('header', 'top'); const inner = el('div', 'top-inner');
  const line = el('div', 'brandline');
  line.append(LOGO.cloneNode(true), el('span', 'brandname', 'Schreinerei'));
  const me = btn('me', null, openMeSheet); me.setAttribute('aria-label', 'Benutzer-Menü');
  const av = el('span', 'av', S.me.benutzername.slice(0, 2)); const nm = el('span', 'nm', S.me.name.split(' ')[0]);
  me.append(av, nm); line.append(me);
  inner.append(line);
  if (DEMO) inner.append(el('div', 'demo-banner', 'Demo-Modus · Daten nur auf diesem Gerät'));
  header.append(inner);
  const main = el('main'); main.id = 'main';
  wrap.append(header, main);

  const nav = el('nav', 'tabs'); nav.setAttribute('aria-label', 'Bereiche'); const nin = el('div', 'in');
  const tabs = S.me.ist_admin ? [...TABS, ['admin', 'Verwaltung', 'admin']] : TABS;
  if (!tabs.some(t => t[0] === S.tab)) S.tab = 'aemtli';
  tabs.forEach(([id, label, icon]) => {
    const b = btn(null, null, () => { S.tab = id; store('pur-tab', id); S.cal.back = null; render(); window.scrollTo(0, 0); });
    b.dataset.tab = id; b.innerHTML = ICONS[icon]; b.append(el('span', null, label));
    nin.append(b);
  });
  nav.append(nin);
  const fab = btn('fab', null, null); fab.id = 'fab';
  app.append(wrap, nav, fab);

  let tx = 0, ty = 0;
  main.addEventListener('touchstart', e => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, { passive: true });
  main.addEventListener('touchend', e => {
    if (S.tab !== 'kalender') return;
    const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
    if (Math.abs(dx) > 70 && Math.abs(dy) < 45) calStep(dx < 0 ? 1 : -1);
  }, { passive: true });
}

function render() {
  const main = document.getElementById('main'); if (!main) return;
  document.querySelectorAll('nav.tabs button').forEach(b => {
    if (b.dataset.tab === S.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    b.querySelector('.badge')?.remove();
  });
  const mine = a => werListe(a).includes(S.me.id);
  const late = new Set(overdueAemtli(mine).map(i => i.a.id)).size + aemtliItems(today(), today(), mine).filter(i => !i.done).length;
  if (late) { const b = document.querySelector('nav.tabs button[data-tab="aemtli"]'); b?.append(el('span', 'badge', String(late))); }
  const openR = S.db.rampe.filter(r => !r.erledigt_am && werListe(r).includes(S.me.id) && r.termin && pd(r.termin) <= today()).length;
  if (openR) { const b = document.querySelector('nav.tabs button[data-tab="rampe"]'); b?.append(el('span', 'badge', String(openR))); }

  const fab = document.getElementById('fab');
  fab.hidden = !(S.tab === 'aemtli' || S.tab === 'rampe');
  fab.replaceChildren(el('span', null, '+'), document.createTextNode(S.tab === 'rampe' ? 'Neuer Punkt' : 'Neues Ämtli'));
  fab.onclick = () => S.tab === 'rampe' ? rampeForm() : aemtliForm();

  main.replaceChildren();
  if (S.tab === 'kalender') renderKalender(main);
  else if (S.tab === 'aemtli') renderAemtli(main);
  else if (S.tab === 'rampe') renderRampe(main);
  else if (S.tab === 'admin') renderAdmin(main);
}

function openMeSheet() {
  openSheet(S.me.name, (s, close) => {
    const dl = el('dl'); dl.append(el('dt', null, 'Benutzer'), el('dd', null, S.me.benutzername), el('dt', null, 'Rolle'), el('dd', null, S.me.ist_admin ? 'Admin' : 'Mitarbeiter/in'));
    s.append(dl);
    if (S.planer.status === 'ok') s.append(el('p', 'hint', `Arbeitsplanung: Stand ${fmtStamp(parseIso(S.planer.generated))}`));
    const b = el('div', 'btns');
    b.append(btn('btn', 'Aktualisieren', async () => { close(); await run(async () => { await reload(); await loadPlaner(); render(); }, 'Aktualisiert'); }),
             btn('btn danger', 'Abmelden', async () => { await api.logout(); S.me = null; close(); showLogin(); }));
    s.append(b);
  });
}

/* =====================================================================================
   Ämtli
   ===================================================================================== */
function renderAemtli(main) {
  const t = today(); const pf = personFilter();
  if (S.aemtliOrt !== 'alle' && S.aemtliOrt !== '' && !aemtliOrte().includes(S.aemtliOrt)) S.aemtliOrt = 'alle';
  const ort = S.aemtliOrt;
  const f = pf || ort !== 'alle' ? (a => (!pf || pf(a)) && ortPasst(a, ort)) : null;
  main.append(el('h2', 'title', 'Ämtli'));

  // Person wählen (wie Zeilen-Filter im Kalender)
  const tools = el('div', 'tools');
  const sel = el('select'); sel.setAttribute('aria-label', 'Person filtern');
  sel.append(new Option('Alle Personen', 'alle'), new Option('Nicht zugeteilt', 'none'));
  assignable().forEach(p => sel.append(new Option(p.name + (p.id === S.me.id ? ' (ich)' : ''), p.id)));
  if (!assignable().some(p => p.id === S.aemtliFilter) && S.aemtliFilter !== 'none') S.aemtliFilter = 'alle';
  sel.value = S.aemtliFilter;
  sel.addEventListener('change', () => { S.aemtliFilter = sel.value; store('pur-aemtli-filter', sel.value); render(); });
  const ortSel = ortSelect(ort, v => { S.aemtliOrt = v; store('pur-aemtli-ort', v); render(); });
  tools.classList.add('aemtli-tools');
  tools.append(sel, btn('today', '📊 Auswertung', () => openAuswertung()), ortSel); main.append(tools);

  // Überfällig: jeder nicht quittierte Termin einzeln (abhaken oder stornieren)
  const late = overdueAemtli(f);
  const heute = aemtliItems(t, t, f).filter(i => !i.done);
  // Erledigt: letzte 30 Tage + im Voraus quittierte Termine, neueste zuerst
  const von = addDays(t, -30);
  const done = aemtliItems(von, addDays(t, 400), f).filter(i => i.done)
    .sort((x, y) => y.d - x.d || y.done.erledigt_am.localeCompare(x.done.erledigt_am));

  const seg = el('div', 'seg'); seg.setAttribute('role', 'group');
  [['offen', `Offen (${late.length + heute.length})`], ['erledigt', `Erledigt (${done.length})`]].forEach(([v, l]) => {
    const b = btn(null, l, () => { S.aemtliView = v; render(); });
    b.setAttribute('aria-pressed', String(S.aemtliView === v)); seg.append(b);
  });
  main.append(seg);

  if (!S.db.aemtli.length) { main.append(el('div', 'empty-big', 'Noch keine Ämtli erfasst. Mit „+ Neues Ämtli“ das erste anlegen.')); return; }

  if (S.aemtliView === 'erledigt') {
    if (!done.length) { main.append(el('div', 'empty-big', 'In den letzten 30 Tagen nichts erledigt.')); return; }
    main.append(el('p', 'hint', 'Letzte 30 Tage und im Voraus quittierte Termine, inkl. stornierte. Ältere Termine: „📊 Auswertung“.'));
    let cur = null, list = null;
    done.forEach(i => {
      const k = ymd(i.d);
      if (k !== cur) { cur = k; main.append(sectionTitle(cap(dayShort.format(i.d)) + ' · ' + fmtDate(i.d), done.filter(x => ymd(x.d) === k).length)); list = taskList([]); main.append(list); }
      list.append(aemtliCard(i));
    });
    return;
  }

  if (late.length) {
    main.append(sectionTitle('Überfällig – nicht quittiert', late.length, true));
    main.append(el('p', 'hint', 'Grüner Haken = nachträglich erledigt, rotes ✕ = storniert (bewusst nicht gemacht).'));
    main.append(taskList(late.map(i => aemtliCard(i, true))));
  }

  main.append(sectionTitle('Heute · ' + cap(dayShort.format(t)), heute.length));
  main.append(heute.length ? taskList(heute.map(i => aemtliCard(i))) : el('div', 'empty', 'Heute ist nichts mehr offen.'));

  // Demnächst: pro Ämtli der nächste Termin nach heute (auch weiter weg, damit jedes Ämtli erreichbar bleibt)
  const next = S.db.aemtli.filter(a => !f || f(a))
    .map(a => { const d = nextOccurrence(a, addDays(t, 1)); return { a, d, done: d ? doneMap.get(a.id + '|' + ymd(d)) || null : null }; })
    .filter(i => i.d).sort((x, y) => x.d - y.d || x.a.was.localeCompare(y.a.was, 'de'));
  main.append(sectionTitle('Demnächst', next.length));
  main.append(next.length ? taskList(next.map(i => aemtliCard(i))) : el('div', 'empty', 'Nichts geplant.'));
}
function sectionTitle(text, n, bad) { const t = el('div', 'section-title' + (bad ? ' bad' : ''), text); if (n != null) t.append(el('span', 'n', `(${n})`)); return t; }
function taskList(nodes) { const l = el('div', 'list'); l.append(...nodes); return l; }

/** onChange: nach Abhaken/Stornieren aufgerufen (z.B. Karte im Popup ersetzen) */
function aemtliCard(item, late, onChange) {
  const { a, d, done } = item;
  const storno = isStorno(done);
  const card = el('div', 'task' + (storno ? ' storno' : done ? ' done' : '') + (late && !done ? ' late' : ''));
  const after = async p => { if (await p && onChange) onChange(); };
  const chk = btn('check', null, () => after(toggleAemtli(item)));
  chk.append(el('i', null, storno ? '✕' : '✓'));
  chk.setAttribute('aria-label', done ? 'Wieder als offen markieren' : 'Als erledigt abhaken');
  const body = btn('body', null, () => aemtliDetail(a, d));
  body.append(el('span', 't', a.was));
  const m = el('span', 'm');
  m.append(el('span', werListe(a).length ? null : 'tag', '👤 ' + werNamen(a)));
  if (a.wo) m.append(el('span', null, '📍 ' + a.wo));
  m.append(el('span', late && !done ? 'bad' : null, faelligText(d)));
  if (a.serie !== 'einmalig') m.append(el('span', 'tag', SERIE[a.serie]));
  const nb = bilderOf('aemtli', a.id).length; if (nb) m.append(el('span', null, '📷 ' + nb));
  body.append(m);
  if (storno) body.append(el('span', 'visa storno', `✕ Storniert · ${done.erledigt_name} · ${fmtStamp(done.erledigt_am)}${done.grund ? ' · „' + done.grund + '“' : ''}`));
  else if (done) body.append(el('span', 'visa', `✓ ${done.erledigt_name} · ${fmtStamp(done.erledigt_am)}`));
  card.append(chk, body);
  if (!done) {
    card.classList.add('has-x');
    const x = btn('xbtn', null, () => after(stornoAemtli(item))); x.append(el('i', null, '✕'));
    x.setAttribute('aria-label', 'Stornieren – bewusst nicht gemacht'); card.append(x);
  }
  return card;
}

/** gibt true zurück, wenn etwas geändert wurde */
async function toggleAemtli({ a, d, done }) {
  const on = !done;
  if (!on && !(await confirmSheet('Wieder öffnen?', `„${a.was}“ vom ${fmtDate(d)} wieder als offen markieren? ${isStorno(done) ? 'Die Stornierung' : 'Das Visum'} von ${done.erledigt_name} wird entfernt.`, 'Wieder öffnen'))) return false;
  try { await run(async () => { await api.tickAemtli(a.id, ymd(d), on); await reload(); render(); }, on ? 'Erledigt ✓' : 'Wieder offen'); return true; }
  catch (e) { return false; }
}

/** Termin stornieren = bewusst nicht gemacht (zählt nicht mehr als überfällig) */
function stornoAemtli({ a, d }) {
  return new Promise(resolve => {
    let changed = false;
    openSheet('Termin stornieren?', (s, close) => {
      s.append(el('p', null, `„${a.was}“ vom ${fmtDate(d)} wurde bewusst nicht gemacht. Der Termin wird mit deinem Visum als storniert markiert und erscheint nicht mehr als überfällig.`));
      const grund = textArea(''); grund.maxLength = 500; grund.rows = 2; grund.placeholder = 'z.B. Ferien, Maschine defekt, nicht nötig';
      const err = el('div', 'err');
      const ok = btn('btn primary', 'Stornieren', async () => {
        ok.disabled = true;
        try { await api.tickAemtli(a.id, ymd(d), true, 'storniert', grund.value.trim()); await reload(); render(); changed = true; close(); toast('Storniert'); }
        catch (e) { err.textContent = e.message; ok.disabled = false; }
      });
      const b = el('div', 'btns'); b.append(btn('btn', 'Abbrechen', close), ok);
      s.append(field('Grund (freiwillig)', grund), err, b);
    }, () => resolve(changed));
  });
}

function aemtliDetail(a, d) {
  openSheet(a.was, (s, close) => {
    const dl = el('dl');
    const add = (k, v) => { if (v == null || v === '') return; dl.append(el('dt', null, k), el('dd', null, v)); };
    add('Wer', werNamen(a)); add('Wie', a.wie); add('Wo', a.wo);
    add('Wann', serieText(a));
    if (d) add('Termin', cap(dayFmt.format(d)) + ' ' + d.getFullYear());
    add('Bemerkung', a.bemerkung);
    s.append(dl);
    const bilder = bilderOf('aemtli', a.id); if (bilder.length) s.append(picGrid(bilder));
    if (d) {
      const done = doneMap.get(a.id + '|' + ymd(d));
      if (isStorno(done)) s.append(el('div', 'visa-box storno', `✕ Storniert von ${done.erledigt_name} am ${fmtStamp(done.erledigt_am)}${done.grund ? ' – Grund: ' + done.grund : ''}`));
      else if (done) s.append(el('div', 'visa-box', `✓ Erledigt von ${done.erledigt_name} am ${fmtStamp(done.erledigt_am)}`));
      s.append(btn('big-check' + (done ? ' on' : '') + (isStorno(done) ? ' storno' : ''), isStorno(done) ? '✕ Storniert – wieder öffnen' : done ? '✓ Erledigt – wieder öffnen' : '✓ Als erledigt abhaken', async () => { close(); await toggleAemtli({ a, d, done }); }));
      if (!done) s.append(btn('btn danger wide', '✕ Stornieren – bewusst nicht gemacht', async () => { close(); await stornoAemtli({ a, d }); }));
    } else {
      const n = nextOccurrence(a, today()); s.append(el('p', 'hint', n ? 'Nächster Termin: ' + relDay(n) + ', ' + fmtDate(n) : 'Keine weiteren Termine.'));
    }
    const cr = profById.get(a.erstellt_von); s.append(el('p', 'hint', `Erfasst ${cr ? 'von ' + cr.name + ' ' : ''}am ${fmtStamp(a.erstellt_am)}`));
    const b = el('div', 'btns');
    b.append(btn('btn', 'Bearbeiten', () => { close(); aemtliForm(a); }), btn('btn danger', 'Löschen', async () => {
      if (!(await confirmSheet('Ämtli löschen?', `„${a.was}“ in den Papierkorb verschieben? Es verschwindet für alle. Visa und Fotos bleiben gespeichert – ein Admin kann es wiederherstellen.`, 'In den Papierkorb'))) return;
      close(); await run(async () => { await api.trash('aemtli', a.id); await reload(); render(); }, 'In den Papierkorb verschoben');
    }));
    s.append(b);
  });
}

function aemtliForm(a) {
  const isNew = !a; a = a || { wer_liste: S.me.ist_admin ? [] : [S.me.id], was: '', wie: '', wo: '', bemerkung: '', serie: 'einmalig', start_datum: ymd(today()), end_datum: null };
  openSheet(isNew ? 'Neues Ämtli' : 'Ämtli bearbeiten', (s, close) => {
    const form = el('form', 'f');
    const wer = werMulti(werListe(a), 'Ohne Auswahl gilt das Ämtli als „nicht zugeteilt“.'), was = textInput(a.was, { props: { required: true, placeholder: 'z.B. Absauganlage leeren' } });
    const wie = textArea(a.wie), wo = textInput(a.wo, { props: { placeholder: 'z.B. Maschinenraum' } });
    const serie = el('select'); Object.entries(SERIE).forEach(([k, v]) => serie.append(new Option(v, k))); serie.value = a.serie;
    const start = textInput(a.start_datum, { type: 'date', props: { required: true } });
    const end = textInput(a.end_datum || '', { type: 'date' });
    const dates = el('div', 'fld inline');
    const ls = el('label'); const lsT = el('span', null, 'Datum'); ls.append(lsT, start);
    const le = el('label'); le.append(el('span', null, 'Enddatum (leer = offen)'), end);
    dates.append(ls, le);
    const sync = () => { const one = serie.value === 'einmalig'; le.hidden = one; lsT.textContent = one ? 'Datum' : 'Startdatum'; dates.style.gridTemplateColumns = one ? '1fr' : ''; };
    serie.addEventListener('change', sync); sync();
    const bem = textArea(a.bemerkung);
    const pics = imageField(isNew ? [] : bilderOf('aemtli', a.id));
    const err = el('div', 'err');
    const save = btn('btn primary', 'Speichern', null, 'submit');
    const bs = el('div', 'btns'); bs.append(btn('btn', 'Abbrechen', close), save);
    form.append(wer.node, field('Was', was), field('Wie', wie), field('Wo', wo), field('Wann', serie), dates, field('Bemerkung', bem), pics.node, err, bs);
    s.append(form);
    form.addEventListener('submit', async e => {
      e.preventDefault(); err.textContent = '';
      if (!was.value.trim()) { err.textContent = 'Bitte angeben, was zu tun ist.'; return; }
      if (!start.value) { err.textContent = 'Bitte ein Datum wählen.'; return; }
      if (serie.value !== 'einmalig' && end.value && end.value < start.value) { err.textContent = 'Das Enddatum liegt vor dem Startdatum.'; return; }
      save.disabled = true; save.textContent = 'Speichern …';
      try {
        const saved = await api.saveAemtli({ id: a.id, wer_liste: wer.value(), was: was.value.trim(), wie: wie.value.trim(), wo: wo.value.trim(), bemerkung: bem.value.trim(),
          serie: serie.value, start_datum: start.value, end_datum: serie.value === 'einmalig' ? null : (end.value || null) });
        await pics.commit('aemtli', saved.id);
        await reload(); close(); render(); toast('Gespeichert');
      } catch (ex) { err.textContent = ex.message; save.disabled = false; save.textContent = 'Speichern'; }
    });
    if (isNew) setTimeout(() => was.focus(), 50);
  });
}

/* =====================================================================================
   Ämtli-Auswertung (Tabelle aller Termine bis heute)
   ===================================================================================== */
const AW_STATUS = { erledigt: 'Erledigt', storniert: 'Storniert', offen: 'Nicht quittiert', heute: 'Heute offen' };
function openAuswertung() {
  const t = today();
  const first = S.db.aemtli.reduce((m, a) => (a.start_datum < m ? a.start_datum : m), ymd(t));
  const st = { person: S.aemtliFilter, status: 'alle', von: [ymd(addDays(t, -90)), first].sort()[1], bis: ymd(t) };
  openSheet('📊 Ämtli-Auswertung', (s) => {
    s.classList.add('wide');
    const ctl = el('div', 'aw-ctl');
    const person = el('select'); person.append(new Option('Alle Personen', 'alle'), new Option('Nicht zugeteilt', 'none'));
    assignable().forEach(p => person.append(new Option(p.name, p.id)));
    person.value = [...person.options].some(o => o.value === st.person) ? st.person : 'alle';
    const ortSel = ortSelect(S.aemtliOrt, () => draw());
    const status = el('select'); status.append(new Option('Alle Status', 'alle'));
    Object.entries(AW_STATUS).forEach(([k, v]) => status.append(new Option(v, k)));
    const von = textInput(st.von, { type: 'date' }), bis = textInput(st.bis, { type: 'date', props: { max: ymd(t) } });
    const quick = el('div', 'chips');
    [['4 Wochen', 28], ['3 Monate', 91], ['12 Monate', 365], ['Alles', null]].forEach(([l, n]) => quick.append(btn('chip', l, () => {
      von.value = n ? [ymd(addDays(t, -n)), first].sort()[1] : first; bis.value = ymd(t); load();
    })));
    ctl.append(field('Person', person), field('Ort', ortSel), field('Status', status), el('span'), field('Von', von), field('Bis', bis));
    const out = el('div', 'aw-out', 'Laden …');
    s.append(ctl, quick, out);

    let rows = [];
    async function load() {
      out.replaceChildren(el('div', 'empty', 'Laden …'));
      try {
        const v = von.value || first, b = (bis.value && bis.value < ymd(t)) ? bis.value : ymd(t);
        if (v > b) { out.replaceChildren(el('div', 'empty', 'Das Von-Datum liegt nach dem Bis-Datum.')); return; }
        const erl = await api.loadErledigt(v, b);
        const m = new Map(erl.map(e => [e.aemtli_id + '|' + e.datum, e]));
        rows = [];
        for (const a of S.db.aemtli) for (const d of occurrences(a, pd(v), pd(b))) {
          const e = m.get(a.id + '|' + ymd(d)) || null;
          rows.push({ a, d, e, st: e ? (isStorno(e) ? 'storniert' : 'erledigt') : (sameDay(d, t) ? 'heute' : 'offen') });
        }
        rows.sort((x, y) => y.d - x.d || x.a.was.localeCompare(y.a.was, 'de'));
        draw();
      } catch (e) { out.replaceChildren(el('div', 'planer-note bad', 'Fehler: ' + e.message)); }
    }
    function filtered(withStatus) {
      const p = person.value;
      return rows.filter(r => (p === 'alle' || (p === 'none' ? !werListe(r.a).length : werListe(r.a).includes(p))) && ortPasst(r.a, ortSel.value)
        && (!withStatus || status.value === 'alle' || r.st === status.value));
    }
    function draw() {
      const base = filtered(false), list = filtered(true);
      out.replaceChildren();
      // Übersicht
      const cnt = k => base.filter(r => r.st === k).length;
      const fertig = cnt('erledigt') + cnt('storniert') + cnt('offen');
      const sum = el('div', 'aw-sum');
      [['erledigt', cnt('erledigt')], ['storniert', cnt('storniert')], ['offen', cnt('offen')], ['heute', cnt('heute')]].forEach(([k, n]) => {
        const c = btn('aw-stat ' + k + (status.value === k ? ' on' : ''), null, () => { status.value = status.value === k ? 'alle' : k; draw(); });
        c.append(el('b', null, String(n)), el('span', null, AW_STATUS[k])); sum.append(c);
      });
      out.append(sum);
      if (fertig) out.append(el('p', 'hint', `Erledigt-Quote: ${Math.round(cnt('erledigt') / fertig * 100)} % von ${fertig} fälligen Terminen (ohne heute).`));

      // Pro Person
      if (person.value === 'alle' && base.length) {
        const per = new Map();
        base.forEach(r => { (werListe(r.a).length ? werListe(r.a) : [null]).forEach(id => {
          const k = id || 'none'; const x = per.get(k) || { name: id ? personName(id) : 'Nicht zugeteilt', erledigt: 0, storniert: 0, offen: 0, heute: 0 };
          x[r.st]++; per.set(k, x);
        }); });
        const tb = table(['Person', 'Erledigt', 'Storniert', 'Nicht quittiert'], [...per.values()].sort((x, y) => x.name.localeCompare(y.name, 'de'))
          .map(x => [x.name, x.erledigt, x.storniert, { v: x.offen, cls: x.offen ? 'bad' : '' }]), 'num');
        out.append(sectionTitle('Pro Person'), tb);
        out.append(el('p', 'hint', 'Ämtli mit mehreren Personen zählen bei jeder Person.'));
      }

      // Alle Termine
      out.append(sectionTitle('Termine', list.length));
      if (!list.length) { out.append(el('div', 'empty', 'Keine Termine im gewählten Bereich.')); return; }
      const shown = list.slice(0, 500);
      out.append(table(['Datum', 'Status', 'Ämtli', 'Zuständig', 'Wo', 'Visum / Grund'], shown.map(r => [
        fmtDate(r.d), { v: AW_STATUS[r.st], cls: 'st ' + r.st }, { v: r.a.was, cls: 'wide' }, werNamen(r.a), r.a.wo || '',
        r.e ? `${r.e.erledigt_name}, ${fmtStamp(r.e.erledigt_am)}${r.e.grund ? ' – ' + r.e.grund : ''}` : ''
      ]), '', i => aemtliDetail(shown[i].a, shown[i].d)));
      if (list.length > shown.length) out.append(el('p', 'hint', `Angezeigt: die neuesten 500 von ${list.length}. Alle Termine sind in der Excel-Datei.`));
      out.append(btn('btn wide', '⬇ Als Excel-Datei (CSV) speichern', () => csv(list)));
    }
    function csv(list) {
      const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
      const lines = [['Datum', 'Ämtli', 'Wie', 'Wo', 'Zuständig', 'Status', 'Visum', 'Zeitpunkt', 'Grund'].map(q).join(';')];
      list.slice().reverse().forEach(r => lines.push([fmtDate(r.d), r.a.was, r.a.wie, r.a.wo, werNamen(r.a), AW_STATUS[r.st],
        r.e?.erledigt_name, r.e ? fmtStamp(r.e.erledigt_am) : '', r.e?.grund].map(q).join(';')));
      const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const a = el('a'); a.href = URL.createObjectURL(blob); a.download = `Ämtli-Auswertung ${von.value} bis ${bis.value}.csv`;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    person.addEventListener('change', draw); status.addEventListener('change', draw);
    von.addEventListener('change', load); bis.addEventListener('change', load);
    load();
  });
}
/** Tabelle; Zellen als Text/Zahl oder {v, cls}; onRow(i) macht Zeilen antippbar */
function table(head, rows, cls, onRow) {
  const wrap = el('div', 'tbl-wrap'); const tb = el('table', 'tbl ' + (cls || ''));
  const tr = el('tr'); head.forEach(h => tr.append(el('th', null, h))); const th = el('thead'); th.append(tr);
  const body = el('tbody');
  rows.forEach((r, i) => {
    const row = el('tr');
    r.forEach(c => row.append(c && typeof c === 'object' ? el('td', c.cls, String(c.v)) : el('td', null, String(c))));
    if (onRow) { row.classList.add('tap'); row.tabIndex = 0; row.addEventListener('click', () => onRow(i)); row.addEventListener('keydown', e => { if (e.key === 'Enter') onRow(i); }); }
    body.append(row);
  });
  tb.append(th, body); wrap.append(tb); return wrap;
}

/* =====================================================================================
   Rampensitzung
   ===================================================================================== */
function renderRampe(main) {
  main.append(el('h2', 'title', 'Rampensitzung'));

  // Person wählen (wie bei Ämtli und Kalender)
  if (S.rampeFilter !== 'alle' && !assignable().some(p => p.id === S.rampeFilter)) S.rampeFilter = 'alle';
  const tools = el('div', 'tools');
  const sel = el('select'); sel.setAttribute('aria-label', 'Person filtern');
  sel.append(new Option('Alle Personen', 'alle'));
  assignable().forEach(p => sel.append(new Option(p.name + (p.id === S.me.id ? ' (ich)' : ''), p.id)));
  sel.value = S.rampeFilter;
  sel.addEventListener('change', () => { S.rampeFilter = sel.value; store('pur-rampe-filter', sel.value); render(); });
  tools.append(sel); main.append(tools);
  const pf = S.rampeFilter === 'alle' ? (() => true) : (r => werListe(r).includes(S.rampeFilter));

  const byTermin = (x, y) => (x.termin || '9999').localeCompare(y.termin || '9999') || x.erfasst_am.localeCompare(y.erfasst_am);
  const offenAlle = S.db.rampe.filter(r => !r.erledigt_am && pf(r));
  const neu = offenAlle.filter(r => !werListe(r).length).sort((x, y) => y.erfasst_am.localeCompare(x.erfasst_am));
  const open = offenAlle.filter(r => werListe(r).length).sort(byTermin);
  const done = S.db.rampe.filter(r => r.erledigt_am && pf(r)).sort((x, y) => y.erledigt_am.localeCompare(x.erledigt_am));
  const seg = el('div', 'seg'); seg.setAttribute('role', 'group');
  [['neu', `Neu (${neu.length})`], ['offen', `Offen (${open.length})`], ['erledigt', `Erledigt (${done.length})`]].forEach(([v, l]) => {
    const b = btn(null, l, () => { S.rampeView = v; render(); }); b.setAttribute('aria-pressed', String(S.rampeView === v)); seg.append(b);
  });
  main.append(seg);
  const list = { neu, offen: open, erledigt: done }[S.rampeView] || open;
  if (S.rampeView === 'neu' && list.length) main.append(el('p', 'hint', 'Neue Punkte ohne Zuständige. Sobald eine Person zugeteilt ist, wechselt der Punkt zu „Offen“.'));
  if (!list.length) {
    main.append(el('div', 'empty-big', S.rampeView === 'neu' && S.rampeFilter !== 'alle' ? 'Neue Punkte haben noch niemanden zugeteilt – sie erscheinen unter „Alle Personen“.'
      : { neu: 'Keine neuen Punkte.', offen: 'Keine offenen Punkte. 👍', erledigt: 'Noch nichts erledigt.' }[S.rampeView]));
    return;
  }
  main.append(taskList(list.map(rampeCard)));
}

function rampeCard(r) {
  const late = !r.erledigt_am && r.termin && pd(r.termin) < today();
  const card = el('div', 'task' + (r.erledigt_am ? ' done' : '') + (late ? ' late' : ''));
  const chk = btn('check', null, () => toggleRampe(r)); chk.append(el('i', null, '✓'));
  chk.setAttribute('aria-label', r.erledigt_am ? 'Wieder öffnen' : 'Als erledigt abhaken');
  const body = btn('body', null, () => rampeDetail(r));
  body.append(el('span', 't', r.was));
  const m = el('span', 'm');
  m.append(el('span', werListe(r).length ? null : 'tag', '👤 ' + werNamen(r)));
  if (r.termin) m.append(el('span', late ? 'bad' : null, 'Termin ' + relDay(pd(r.termin))));
  m.append(el('span', null, 'erfasst ' + fmtDate(new Date(r.erfasst_am))));
  const nb = bilderOf('rampe', r.id).length; if (nb) m.append(el('span', null, '📷 ' + nb));
  body.append(m);
  if (r.bemerkungen && !r.erledigt_am) { const bm = el('span', 'm', r.bemerkungen.length > 90 ? r.bemerkungen.slice(0, 90) + '…' : r.bemerkungen); body.append(bm); }
  if (r.erledigt_am) body.append(el('span', 'visa', `✓ ${r.erledigt_name} · ${fmtStamp(r.erledigt_am)}`));
  card.append(chk, body); return card;
}

async function toggleRampe(r) {
  const on = !r.erledigt_am;
  if (!on && !(await confirmSheet('Wieder öffnen?', `„${r.was}“ wieder als offen markieren? Das Visum von ${r.erledigt_name} wird entfernt.`, 'Wieder öffnen'))) return;
  await run(async () => { await api.tickRampe(r.id, on); await reload(); render(); }, on ? 'Erledigt ✓' : 'Wieder offen');
}

function rampeDetail(r) {
  openSheet(r.was, (s, close) => {
    const dl = el('dl');
    const add = (k, v) => { if (v == null || v === '') return; dl.append(el('dt', null, k), el('dd', null, v)); };
    add('Wer', werNamen(r)); add('Was', r.was); add('Bemerkungen', r.bemerkungen);
    if (r.termin) add('Termin', fmtDate(pd(r.termin)));
    add('Erfasst', `${fmtStamp(r.erfasst_am)} von ${r.erfasst_name || '—'}`);
    s.append(dl);
    const bilder = bilderOf('rampe', r.id); if (bilder.length) s.append(picGrid(bilder));
    if (r.erledigt_am) s.append(el('div', 'visa-box', `✓ Erledigt von ${r.erledigt_name} am ${fmtStamp(r.erledigt_am)}`));
    s.append(btn('big-check' + (r.erledigt_am ? ' on' : ''), r.erledigt_am ? '✓ Erledigt – wieder öffnen' : 'Als erledigt abhaken', async () => { close(); await toggleRampe(r); }));
    const b = el('div', 'btns');
    b.append(btn('btn', 'Bearbeiten', () => { close(); rampeForm(r); }), btn('btn danger', 'Löschen', async () => {
      if (!(await confirmSheet('Punkt löschen?', `„${r.was}“ in den Papierkorb verschieben? Er verschwindet für alle. Ein Admin kann ihn wiederherstellen.`, 'In den Papierkorb'))) return;
      close(); await run(async () => { await api.trash('rampe', r.id); await reload(); render(); }, 'In den Papierkorb verschoben');
    }));
    s.append(b);
  });
}

function rampeForm(r) {
  const isNew = !r; r = r || { wer_liste: [], was: '', bemerkungen: '', termin: '' };
  openSheet(isNew ? 'Neuer Punkt' : 'Punkt bearbeiten', (s, close) => {
    const form = el('form', 'f');
    const wer = werMulti(werListe(r)), was = textInput(r.was, { props: { required: true } }), bem = textArea(r.bemerkungen);
    const termin = textInput(r.termin || '', { type: 'date' });
    const pics = imageField(isNew ? [] : bilderOf('rampe', r.id));
    const err = el('div', 'err'); const save = btn('btn primary', 'Speichern', null, 'submit');
    const bs = el('div', 'btns'); bs.append(btn('btn', 'Abbrechen', close), save);
    form.append(wer.node, field('Was', was), field('Bemerkungen', bem), field('Fertigstellungstermin', termin));
    if (isNew) form.append(el('p', 'hint', `Wird mit Zeitstempel und „${S.me.name}“ als erfasst gespeichert.`));
    form.append(pics.node, err, bs);
    s.append(form);
    form.addEventListener('submit', async e => {
      e.preventDefault(); err.textContent = '';
      if (!was.value.trim()) { err.textContent = 'Bitte angeben, was zu tun ist.'; return; }
      save.disabled = true; save.textContent = 'Speichern …';
      try {
        const liste = wer.value();
        const saved = await api.saveRampe({ id: r.id, wer_liste: liste, was: was.value.trim(), bemerkungen: bem.value.trim(), termin: termin.value || null });
        await pics.commit('rampe', saved.id);
        await reload(); close();
        if (!r.erledigt_am) S.rampeView = liste.length ? 'offen' : 'neu';
        render(); toast(!r.erledigt_am && liste.length && !werListe(r).length && !isNew ? 'Zugeteilt – jetzt unter „Offen“' : 'Gespeichert');
      } catch (ex) { err.textContent = ex.message; save.disabled = false; save.textContent = 'Speichern'; }
    });
    if (isNew) setTimeout(() => was.focus(), 50);
  });
}

/* =====================================================================================
   Kalender (Arbeitsplanung + Ämtli + Rampe)
   ===================================================================================== */
const VIEW_NAMES = { month: 'Monatsansicht', week: 'Wochenansicht', two: '2-Wochen-Ansicht' };
function rowFilterPerson() {
  // Zeile des Arbeitsplaners ↔ Benutzer über den Namen verbinden
  if (S.cal.row === 'all') return null;
  const row = S.planer.rows.get(S.cal.row); if (!row) return null;
  return S.db.profil.find(p => p.name.trim().toLowerCase() === row.name.trim().toLowerCase()) || { id: '__none__' };
}
function extrasOn(day) {
  const person = rowFilterPerson();
  // Ämtli: nur die eigenen (sonst unübersichtlich), per Haken ein-/ausblendbar
  const ae = S.cal.aemtli ? aemtliItems(day, day, a => werListe(a).includes(S.me.id)) : [];
  const ra = S.db.rampe.filter(r => r.termin && sameDay(pd(r.termin), day) && (!person || werListe(r).includes(person.id)));
  return { ae, ra };
}
function apptsOn(day) {
  const next = addDays(day, 1);
  return S.planer.appts.filter(a => (S.cal.row === 'all' || a.row === S.cal.row) && a.s < next && a.e >= day);
}
const apptTitle = a => a.customer || a.name || a.work || (S.planer.cats.get(a.category)?.name ?? 'Termin');
// Strasse/Ort kann auch einen fertigen Google-Maps-Link enthalten (z.B. https://maps.app.goo.gl/...)
const asLink = x => { const v = (x || '').trim(); return /^https?:\/\/\S+$/i.test(v) ? v : null; };
const apptAddress = a => [a.street, a.city].map(x => (x || '').trim()).filter(Boolean)
  .map(x => asLink(x) ? 'Standort (Google-Link)' : x).join(', ');
const apptMapUrl = a => {
  const link = asLink(a.street) || asLink(a.city); if (link) return link;
  const addr = [a.street, a.city].map(x => (x || '').trim()).filter(Boolean).join(', ');
  return addr ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(addr) : null;
};
// Pin-Link: öffnet die Adresse in Google Maps (auf dem Handy direkt in der Maps-App)
function mapsLink(address, url, cls = 'pin') {
  const link = el('a', cls);
  link.href = url;
  link.target = '_blank'; link.rel = 'noopener';
  link.title = 'In Google Maps öffnen'; link.setAttribute('aria-label', 'Adresse in Google Maps öffnen: ' + address);
  link.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>';
  return link;
}
function timeText(a, day) {
  const first = sameDay(a.s, day), last = sameDay(a.e, day);
  if (first && last) return `${fmtTime(a.s)}–${fmtTime(a.e)}`;
  if (first) return `ab ${fmtTime(a.s)}`; if (last) return `bis ${fmtTime(a.e)}`; return 'ganztägig';
}
function apptCard(a, day, showRow) {
  const b = btn('card', null, () => apptSheet(a));
  b.style.setProperty('--c', S.planer.cats.get(a.category)?.color ?? 'var(--line)');
  b.append(el('span', 'bar'));
  const title = apptTitle(a);
  const body = el('span', 'body'); body.append(el('span', 't', title));
  if (a.name && a.name !== title) body.append(el('span', 'w', a.name));
  if (a.work && a.work !== title) body.append(el('span', 'w', a.work));
  const m = el('span', 'm'); m.append(el('span', null, timeText(a, day)));
  if (showRow) { const r = el('span'); const d = el('i', 'dot'); d.style.background = S.planer.rows.get(a.row).color; r.append(d, S.planer.rows.get(a.row).name); m.append(r); }
  if (!sameDay(a.s, a.e)) m.append(el('span', 'tag', `${dayShort.format(a.s)} – ${dayShort.format(a.e)}`));
  if (a.fixed) m.append(el('span', 'tag', 'fixiert'));
  body.append(m); b.append(body);
  const addr = apptAddress(a);
  const url = apptMapUrl(a);
  if (!url) return b;
  // Pin daneben (nicht im Knopf drin – ein Link in einem Knopf ist nicht erlaubt)
  const row = el('div', 'appt-row'); row.append(b, mapsLink(addr, url)); return row;
}
function extraCard(kind, x, day) {
  const isA = kind === 'aemtli';
  const done = isA ? x.done : !!x.erledigt_am;
  const storno = isA && isStorno(x.done);
  const title = isA ? x.a.was : x.was;
  const b = btn('card' + (storno ? ' storno' : done ? ' done' : ''), null, () => isA ? aemtliDetail(x.a, day) : rampeDetail(x));
  b.style.setProperty('--c', isA ? 'var(--aemtli)' : 'var(--rampe)');
  b.append(el('span', 'bar'));
  const body = el('span', 'body'); body.append(el('span', 't', title));
  const m = el('span', 'm'); m.append(el('span', 'tag ' + kind, isA ? 'Ämtli' : 'Rampe'), el('span', null, '👤 ' + (isA ? werNamen(x.a) : werNamen(x))));
  if (storno) m.append(el('span', null, '✕ storniert · ' + x.done.erledigt_name));
  else if (done) m.append(el('span', null, '✓ ' + (isA ? x.done.erledigt_name : x.erledigt_name)));
  body.append(m); b.append(body); return b;
}
function apptSheet(a) {
  openSheet(apptTitle(a), s => {
    const dl = el('dl'); const add = (k, v) => { if (v == null || v === '') return; dl.append(el('dt', null, k)); const dd = el('dd'); if (v instanceof Node) dd.append(v); else dd.textContent = v; dl.append(dd); };
    if (a.customer) add('Auftragsnr.', a.customer);
    add('Name', a.name);
    const addr = apptAddress(a);
    const url = apptMapUrl(a);
    if (url) { const ad = el('span', 'addr'); ad.append(el('span', null, addr), mapsLink(addr, url, 'pin small')); add('Adresse', ad); }
    add('Arbeit', a.work);
    const r = S.planer.rows.get(a.row); const rn = el('span'); const rd = el('i', 'dot'); rd.style.cssText = `margin-right:6px;background:${r.color}`; rn.append(rd, r.name); add('Zeile', rn);
    const cat = S.planer.cats.get(a.category); if (cat) { const cs = el('span'); const sw = el('i', 'swatch'); sw.style.background = cat.color; cs.append(sw, cat.name); add('Kategorie', cs); }
    add('Datum', sameDay(a.s, a.e) ? fmtDate(a.s) : `${fmtDate(a.s)} – ${fmtDate(a.e)}`);
    add('Zeit', `${fmtTime(a.s)} – ${fmtTime(a.e)}`);
    add('Beschrieb', a.notes); if (a.fixed) add('Status', 'Termin fixiert'); if (a.series) add('Serie', 'Teil einer Terminserie');
    s.append(dl);
  });
}

function dayBlock(day, compact) {
  const wrap = el('section', 'day');
  const head = btn('day-head' + (sameDay(day, today()) ? ' is-today' : ''), null, () => { S.cal.back = S.cal.view; S.cal.view = 'day'; S.cal.cur = day; render(); window.scrollTo(0, 0); });
  head.append(el('span', 'd', cap(dayFmt.format(day))));
  if (day.getDay() === 1 || !compact) head.append(el('span', 'kw', `KW ${isoWeek(day)}`));
  if (compact) wrap.append(head); else { head.disabled = true; wrap.append(head); }
  const { ae, ra } = extrasOn(day); const ap = apptsOn(day);
  const we = day.getDay() === 0 || day.getDay() === 6;
  if (!ae.length && !ra.length && !ap.length) { if (compact && we) return null; wrap.append(el('div', 'empty', 'Keine Termine')); return wrap; }
  ae.forEach(i => wrap.append(extraCard('aemtli', i, day)));
  ra.forEach(r => wrap.append(extraCard('rampe', r, day)));
  if (compact) ap.forEach(a => wrap.append(apptCard(a, day, true)));
  else {
    const groups = new Map(); ap.forEach(a => { if (!groups.has(a.row)) groups.set(a.row, []); groups.get(a.row).push(a); });
    groups.forEach((items, rid) => {
      const t = el('div', 'group-title'); const d = el('i', 'dot'); d.style.background = S.planer.rows.get(rid).color; t.append(d, S.planer.rows.get(rid).name);
      wrap.append(t); items.forEach(a => wrap.append(apptCard(a, day, false)));
    });
  }
  return wrap;
}

function renderMonth(main) {
  const c = S.cal.cur; const first = new Date(c.getFullYear(), c.getMonth(), 1);
  const gridStart = mondayOf(first); const last = new Date(c.getFullYear(), c.getMonth() + 1, 0);
  const weeks = Math.round(((mondayOf(last) - gridStart) / 864e5 + 7) / 7);
  const grid = el('div', 'month');
  ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].forEach(n => grid.append(el('div', 'dow', n)));
  for (let i = 0; i < weeks * 7; i++) {
    const day = addDays(gridStart, i);
    const cell = btn('cell', null, () => { S.cal.back = 'month'; S.cal.view = 'day'; S.cal.cur = day; render(); window.scrollTo(0, 0); });
    if (day.getMonth() !== first.getMonth()) cell.classList.add('out');
    if (day.getDay() === 0 || day.getDay() === 6) cell.classList.add('we');
    if (sameDay(day, today())) cell.classList.add('is-today');
    const ap = apptsOn(day); const { ae, ra } = extrasOn(day);
    const top = el('span', 'top'); top.append(el('span', 'n', String(day.getDate())));
    const total = ap.length + ae.length + ra.length; if (total) top.append(el('span', 'cnt', String(total)));
    cell.append(top);
    if (ae.length || ra.length) {
      const fl = el('span', 'flags');
      ae.slice(0, 3).forEach(x => { const f = el('i'); f.style.setProperty('--c', isStorno(x.done) ? 'var(--muted)' : x.done ? 'var(--ok)' : 'var(--aemtli)'); fl.append(f); });
      ra.slice(0, 2).forEach(x => { const f = el('i'); f.style.setProperty('--c', x.erledigt_am ? 'var(--ok)' : 'var(--rampe)'); fl.append(f); });
      cell.append(fl);
    }
    if (ap.length) { const bars = el('span', 'bars'); ap.slice(0, 4).forEach(a => { const b = el('i'); b.style.setProperty('--c', S.planer.cats.get(a.category)?.color ?? 'var(--line)'); bars.append(b); }); cell.append(bars); }
    cell.setAttribute('aria-label', `${fmtDate(day)}, ${total} Einträge`);
    grid.append(cell);
  }
  main.append(grid);
}

function calRange() {
  const c = S.cal.cur, v = S.cal.view;
  if (v === 'day') return [cap(dayFmt.format(c)), `KW ${isoWeek(c)}`];
  if (v === 'week') { const m = mondayOf(c); return [`KW ${isoWeek(m)}`, `${fmtDate(m)} – ${fmtDate(addDays(m, 6))}`]; }
  if (v === 'two') { const m = mondayOf(c); return [`KW ${isoWeek(m)}–${isoWeek(addDays(m, 7))}`, `${fmtDate(m)} – ${fmtDate(addDays(m, 13))}`]; }
  return [cap(monthFmt.format(c)), ''];
}
function calStep(dir) {
  const c = S.cal.cur, v = S.cal.view;
  S.cal.cur = v === 'day' ? addDays(c, dir) : v === 'week' ? addDays(c, 7 * dir) : v === 'two' ? addDays(c, 14 * dir) : new Date(c.getFullYear(), c.getMonth() + dir, 1);
  render(); window.scrollTo(0, 0);
}

function renderKalender(main) {
  const tools = el('div', 'cal-tools');
  const seg = el('div', 'seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Ansicht');
  [['day', 'Tag'], ['week', 'Woche'], ['two', '2 Wochen'], ['month', 'Monat']].forEach(([v, t]) => {
    const b = btn(null, t, () => { S.cal.view = v; S.cal.back = null; store('pur-view', v); render(); });
    b.setAttribute('aria-pressed', String(S.cal.view === v)); seg.append(b);
  });
  const nav = el('div', 'nav');
  const prev = btn(null, '‹', () => calStep(-1)); prev.setAttribute('aria-label', 'Zurück');
  const next = btn(null, '›', () => calStep(1)); next.setAttribute('aria-label', 'Weiter');
  const range = el('div', 'range'); const [ra, rb] = calRange(); range.textContent = ra; if (rb) range.append(el('small', null, rb));
  nav.append(prev, range, next);
  const t2 = el('div', 'tools');
  const sel = el('select'); sel.setAttribute('aria-label', 'Zeile filtern');
  sel.append(new Option('Alle Zeilen', 'all'));
  [...S.planer.rows.values()].sort((a, b) => a.order - b.order).forEach(r => sel.append(new Option(r.name, r.id)));
  if (S.cal.row !== 'all' && !S.planer.rows.has(S.cal.row) && S.planer.status === 'ok') S.cal.row = 'all';
  sel.value = S.planer.rows.has(S.cal.row) ? S.cal.row : 'all';
  sel.addEventListener('change', () => { S.cal.row = sel.value; store('pur-row', sel.value); render(); });
  const td = btn('today', 'Heute', () => { S.cal.cur = today(); render(); window.scrollTo(0, 0); });
  const chk = el('label', 'cal-chk'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = S.cal.aemtli;
  cb.addEventListener('change', () => { S.cal.aemtli = cb.checked; store('pur-cal-aemtli', cb.checked); render(); });
  chk.append(cb, el('span', null, 'Meine Ämtli')); chk.title = 'Eigene Ämtli im Kalender ein-/ausblenden';
  t2.append(sel, chk, td);
  tools.append(seg, nav, t2);
  main.append(tools);

  const P = S.planer;
  if (P.status === 'error') main.append(el('div', 'planer-note bad', P.msg + ' Ämtli und Rampe werden trotzdem angezeigt.'));
  else if (P.status === 'loading' || P.status === 'idle') main.append(el('div', 'planer-note', 'Arbeitsplanung wird geladen …'));
  else if (P.status === 'ok') main.append(el('div', 'planer-note', `Arbeitsplanung Stand ${fmtStamp(parseIso(P.generated))}`));

  if (S.cal.view === 'day') {
    if (S.cal.back) main.append(btn('back', '‹ Zurück zur ' + VIEW_NAMES[S.cal.back], () => { S.cal.view = S.cal.back; S.cal.back = null; render(); window.scrollTo(0, 0); }));
    main.append(dayBlock(S.cal.cur, false));
  } else if (S.cal.view === 'month') renderMonth(main);
  else {
    const m = mondayOf(S.cal.cur); const n = S.cal.view === 'week' ? 7 : 14;
    for (let i = 0; i < n; i++) { const x = dayBlock(addDays(m, i), true); if (x) main.append(x); }
  }
}

/* =====================================================================================
   Verwaltung (nur Admin)
   ===================================================================================== */
function renderAdmin(main) {
  main.append(el('h2', 'title', 'Verwaltung'));
  const users = el('div', 'panel');
  const head = el('div', 'row-actions'); head.style.justifyContent = 'space-between'; head.style.alignItems = 'center';
  head.append(el('h3', null, 'Benutzer'), btn('btn small primary', '+ Benutzer', () => userForm()));
  users.append(head);
  [...S.db.profil].sort((a, b) => (b.aktiv - a.aktiv) || (b.ist_admin - a.ist_admin) || a.name.localeCompare(b.name, 'de')).forEach(p => {
    const row = el('div', 'user' + (p.aktiv ? '' : ' off'));
    const info = el('div'); info.append(el('div', 'nm', p.name));
    const un = el('div', 'un', '@' + p.benutzername + (p.ist_admin ? ' · Admin' : '') + (p.aktiv ? '' : ' · deaktiviert') + (p.id === S.me.id ? ' · du' : ''));
    info.append(un);
    row.append(info, btn('btn small', 'Bearbeiten', () => userForm(p)));
    users.append(row);
  });
  main.append(users);
  renderPapierkorb(main);
  renderBackup(main);

  const fp = el('div', 'panel'); fp.append(el('h3', null, 'Firmenpasswort'));
  fp.append(el('p', 'hint', 'Gilt für alle normalen Benutzer. Admin-Konten haben ein eigenes Passwort. Bereits angemeldete Handys bleiben angemeldet.'));
  const f1 = el('form', 'f'); const pw = textInput('', { type: 'password', props: { autocomplete: 'new-password', minLength: 6 } });
  f1.append(field('Neues Firmenpasswort', pw), btn('btn primary', 'Firmenpasswort ändern', null, 'submit'));
  f1.addEventListener('submit', async e => {
    e.preventDefault();
    if (!(await confirmSheet('Firmenpasswort ändern?', 'Alle Mitarbeitenden müssen sich bei der nächsten Anmeldung mit dem neuen Passwort anmelden.', 'Ändern', false))) return;
    await run(() => api.setFirmPassword(pw.value), 'Firmenpasswort geändert'); pw.value = '';
  });
  fp.append(f1); main.append(fp);

  const pp = el('div', 'panel'); pp.append(el('h3', null, 'Arbeitsplanung im Kalender'));
  pp.append(el('p', 'hint', 'Passwort, mit dem die Desktop-App „PUR Arbeitsplaner“ die Planungsdaten verschlüsselt hochlädt (Einstellung „Passphrase“). Nur ändern, wenn es dort geändert wurde.'));
  const f2 = el('form', 'f'); const pass = textInput(S.db.einstellung.planer_passphrase || '', { type: 'password', props: { autocomplete: 'off' } });
  const st = el('p', 'hint', S.planer.status === 'ok' ? '✓ Planerdaten werden korrekt entschlüsselt.' : (S.planer.msg || ''));
  f2.append(field('Passwort der Planerdaten', pass), st, btn('btn primary', 'Speichern', null, 'submit'));
  f2.addEventListener('submit', async e => {
    e.preventDefault();
    await run(async () => { await api.setPlanerPassphrase(pass.value); await reload(); store(PLANER_KEY, null); S.planer.status = 'idle'; S.planer.hash = ''; await loadPlaner(); render(); }, 'Gespeichert');
  });
  pp.append(f2); main.append(pp);

  const op = el('div', 'panel'); op.append(el('h3', null, 'Eigenes Admin-Passwort'));
  const f3 = el('form', 'f'); const npw = textInput('', { type: 'password', props: { autocomplete: 'new-password', minLength: 8 } });
  f3.append(field('Neues Passwort (mind. 8 Zeichen)', npw), btn('btn primary', 'Passwort ändern', null, 'submit'));
  f3.addEventListener('submit', async e => { e.preventDefault(); await run(() => api.changeOwnPassword(npw.value), 'Passwort geändert'); npw.value = ''; });
  op.append(f3); main.append(op);
}

/* -------- Papierkorb (Admin) -------- */
function renderPapierkorb(main) {
  const pk = el('div', 'panel');
  const items = [...S.papierkorb.aemtli.map(x => ({ art: 'aemtli', x })), ...S.papierkorb.rampe.map(x => ({ art: 'rampe', x }))]
    .sort((p, q) => q.x.geloescht_am.localeCompare(p.x.geloescht_am));
  pk.append(el('h3', null, `🗑 Papierkorb (${items.length})`));
  pk.append(el('p', 'hint', 'Gelöschte Ämtli und Rampen-Punkte. Wiederherstellen bringt sie mit allen Visa und Fotos zurück. Endgültig löschen ist nicht rückgängig zu machen.'));
  if (!items.length) pk.append(el('div', 'empty', 'Der Papierkorb ist leer.'));
  items.forEach(({ art, x }) => {
    const row = el('div', 'user pk');
    const info = el('div');
    const t = el('div', 'nm'); t.append(el('span', 'tag ' + art, art === 'aemtli' ? 'Ämtli' : 'Rampe'), document.createTextNode(' ' + x.was));
    info.append(t, el('div', 'un', `gelöscht von ${x.geloescht_name || '—'} · ${fmtStamp(x.geloescht_am)}`));
    const acts = el('div', 'row-actions');
    acts.append(btn('btn small primary', 'Wiederherstellen', async () => {
      await run(async () => { await api.restore(art, x.id); await reload(); render(); }, 'Wiederhergestellt');
    }), btn('btn small danger', 'Endgültig', async () => {
      if (!(await confirmSheet('Endgültig löschen?', `„${x.was}“ ${art === 'aemtli' ? 'mit allen Visa ' : ''}und Fotos endgültig löschen? Das kann nicht rückgängig gemacht werden (ausser aus einem Backup).`, 'Endgültig löschen'))) return;
      const bilder = S.db.bild.filter(b => b[art + '_id'] === x.id);
      await run(async () => { art === 'aemtli' ? await api.deleteAemtli(x.id, bilder) : await api.deleteRampe(x.id, bilder); await reload(); render(); }, 'Endgültig gelöscht');
    }));
    row.append(info, acts); pk.append(row);
  });
  main.append(pk);
}

/* -------- Backup (Admin) -------- */
function renderBackup(main) {
  const bp = el('div', 'panel'); bp.append(el('h3', null, '💾 Backup'));
  const last = store('pur-last-backup');
  const alt = !last || (Date.now() - new Date(last)) > 31 * 864e5;
  bp.append(el('p', 'hint', 'Lädt eine Sicherungsdatei mit allen Benutzern, Ämtli, Visa, Rampen-Punkten und dem Papierkorb herunter (ohne Fotos und ohne Passwörter). Empfehlung: einmal pro Monat auf dem Server ablegen.'));
  bp.append(el('p', alt ? 'warnbox' : 'hint', last ? `Letztes Backup auf diesem Gerät: ${fmtStamp(last)}` : 'Auf diesem Gerät wurde noch kein Backup erstellt.'));
  const b = btn('btn primary wide', '⬇ Backup herunterladen', async () => {
    b.disabled = true; b.textContent = 'Backup wird erstellt …';
    try {
      const all = await api.loadAll();
      const erledigt = await api.loadErledigt('1900-01-01', '2999-12-31');
      const daten = {
        art: 'PUR Portal Backup', version: 1, erstellt: new Date().toISOString(), erstellt_von: S.me.name,
        profil: all.profil, aemtli: all.aemtli, aemtli_erledigt: erledigt, rampe: all.rampe, bild: all.bild
      };
      const blob = new Blob([JSON.stringify(daten, null, 1)], { type: 'application/json' });
      const a = el('a'); a.href = URL.createObjectURL(blob); a.download = `PUR-Portal-Backup ${ymd(new Date())}.json`;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      store('pur-last-backup', new Date().toISOString());
      toast(`Backup erstellt: ${all.aemtli.length} Ämtli, ${erledigt.length} Visa, ${all.rampe.length} Rampen-Punkte`);
      render();
    } catch (e) { toast(e.message, true); b.disabled = false; b.textContent = '⬇ Backup herunterladen'; }
  });
  bp.append(b);
  main.append(bp);
}

function userForm(p) {
  const isNew = !p;
  openSheet(isNew ? 'Neuer Benutzer' : p.name, (s, close) => {
    const form = el('form', 'f');
    const un = textInput(p?.benutzername || '', { props: { required: true, autocapitalize: 'none', spellcheck: false, placeholder: 'z.B. mp' } });
    const nm = textInput(p?.name || '', { props: { required: true, placeholder: 'Vorname Nachname' } });
    const adm = el('input'); adm.type = 'checkbox'; adm.checked = !!p?.ist_admin;
    const admL = el('label', 'chk'); admL.append(adm, document.createTextNode('Admin-Konto (eigenes Passwort, kann Benutzer verwalten)'));
    const apw = textInput('', { type: 'password', props: { autocomplete: 'new-password' } });
    const apwF = field(isNew ? 'Admin-Passwort (mind. 8 Zeichen)' : 'Neues Admin-Passwort (mind. 8 Zeichen)', apw);
    const err = el('div', 'err'); const save = btn('btn primary', isNew ? 'Erstellen' : 'Speichern', null, 'submit');
    const syncA = () => { apwF.hidden = !adm.checked || (!isNew && p.ist_admin && p.id === S.me.id); };
    adm.addEventListener('change', syncA); syncA();
    if (!isNew && p.id === S.me.id) adm.disabled = true;
    form.append(field('Benutzername (Login)', un), field('Ausgeschriebener Name', nm), admL, apwF);
    if (isNew) form.append(el('p', 'hint', 'Normale Benutzer melden sich mit dem Firmenpasswort an.'));
    else if (p.ist_admin) form.append(el('p', 'hint', 'Passwort leer lassen, um es nicht zu ändern.'));
    const bs = el('div', 'btns'); bs.append(btn('btn', 'Abbrechen', close), save);
    form.append(err, bs);
    s.append(form);

    if (!isNew && p.id !== S.me.id) {
      const more = el('div', 'btns');
      more.append(btn('btn', p.aktiv ? 'Deaktivieren' : 'Aktivieren', async () => {
        if (p.aktiv && !(await confirmSheet('Deaktivieren?', `${p.name} kann sich danach nicht mehr anmelden. Einträge und Visa bleiben erhalten.`, 'Deaktivieren'))) return;
        close(); await run(async () => { await api.setActive(p.id, !p.aktiv); await reload(); render(); }, p.aktiv ? 'Deaktiviert' : 'Aktiviert');
      }), btn('btn danger', 'Löschen', async () => {
        if (!(await confirmSheet('Benutzer löschen?', `${p.name} endgültig löschen? Zugewiesene Ämtli/Punkte werden auf „niemand“ gesetzt, Visa bleiben mit Namen erhalten. Tipp: „Deaktivieren“ ist rückgängig machbar.`, 'Löschen'))) return;
        close(); await run(async () => { await api.deleteUser(p.id); await reload(); render(); }, 'Gelöscht');
      }));
      s.append(more);
    }

    form.addEventListener('submit', async e => {
      e.preventDefault(); err.textContent = '';
      save.disabled = true;
      try {
        if (isNew) await api.createUser(un.value, nm.value, adm.checked, apw.value);
        else {
          if (un.value.trim().toLowerCase() !== p.benutzername || nm.value.trim() !== p.name) await api.updateUser(p.id, un.value, nm.value);
          if (adm.checked !== p.ist_admin) await api.setRole(p.id, adm.checked, apw.value);
          else if (adm.checked && apw.value && p.id !== S.me.id) await api.setAdminPassword(p.id, apw.value);
        }
        await reload();
        if (!isNew && p.id === S.me.id) S.me = { ...S.me, ...S.db.profil.find(x => x.id === p.id) };
        close(); render(); toast(isNew ? 'Benutzer erstellt' : 'Gespeichert');
      } catch (ex) { err.textContent = ex.message; save.disabled = false; }
    });
  });
}

/* =====================================================================================
   Erinnerung beim Öffnen: nicht quittierte Ämtli (bei allen) + heute Fälliges
   ===================================================================================== */
let lastReminder = 0;
function showReminder() {
  if (sheetHost.children.length) return;
  const key = 'pur-reminder-' + S.me.id;
  const mine = i => werListe(i.a).includes(S.me.id);
  const late = overdueAemtli().sort((x, y) => mine(y) - mine(x) || x.d - y.d);
  const hideToday = store(key) === ymd(today());
  const items = [];   // Ämtli erst ab dem Tag nach der Fälligkeit melden (als „nicht erledigt“)
  const rampe = hideToday ? [] : S.db.rampe.filter(r => !r.erledigt_am && r.termin && r.termin === ymd(today()));
  if (!late.length && !items.length && !rampe.length) return;
  lastReminder = Date.now();
  openSheet(late.length ? '⚠ Ämtli nicht erledigt' : '🔔 Heute fällig', (s, close) => {
    const card = (i, isLate) => {
      const c = aemtliCard(i, isLate, () => c.replaceWith(card({ ...i, done: doneMap.get(i.a.id + '|' + ymd(i.d)) || null }, isLate)));
      if (mine(i)) c.querySelector('.t').append(el('span', 'tag aemtli', ' Meins'));
      return c;
    };
    if (late.length) {
      s.append(el('p', 'warnbox', `${late.length === 1 ? 'Ein Ämtli-Termin wurde' : late.length + ' Ämtli-Termine wurden'} nicht innerhalb der Fälligkeit erledigt. Bitte nachträglich abhaken – oder stornieren, wenn bewusst nicht gemacht. Diese Meldung erscheint bei allen, bis jeder Termin quittiert ist.`));
      s.append(taskList(late.map(i => card(i, true))));
    }
    if (items.length || rampe.length) {
      if (late.length) s.append(sectionTitle('Heute fällig', items.length + rampe.length));
      s.append(el('p', 'hint', cap(dayFmt.format(today()))));
      const list = el('div', 'list');
      items.forEach(i => list.append(card(i, false)));
      rampe.forEach(r => {
        const c = rampeCard(r); c.querySelector('.t').prepend(el('span', 'tag rampe', 'Rampe'), document.createTextNode(' '));
        c.querySelector('.check').onclick = async () => { await toggleRampe(r); c.replaceWith(rampeCard(S.db.rampe.find(x => x.id === r.id))); };
        list.append(c);
      });
      s.append(list);
    }
    const b = el('div', 'btns');
    if (rampe.length) b.append(btn('btn', 'Heute Fälliges ausblenden', () => { store(key, ymd(today())); close(); }));
    b.append(btn('btn primary', 'OK', close));
    s.append(b);
  });
}

/* =====================================================================================
   Start, Aktualisierung
   ===================================================================================== */
let pollTimer = null;
// Neue Portal-Version online? Dann Seite neu laden – sonst laufen Handys (v.a. die Startbildschirm-App)
// tagelang mit dem alten Programm weiter. Nur wenn kein Dialog offen ist; pro Version höchstens ein Versuch.
const MY_VERSION = document.querySelector('script[src^="app.js"]')?.getAttribute('src') || '';
async function checkNewVersion() {
  if (!MY_VERSION) return false;
  try {
    const r = await fetch('index.html?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return false;
    const online = ((await r.text()).match(/app\.js\?v=\d+/) || [])[0];
    if (!online || online === MY_VERSION) return false;
    if (sessionStorage.getItem('pur-update-versuch') === online) return false;
    sessionStorage.setItem('pur-update-versuch', online);
    location.reload(); return true;
  } catch (e) { return false; }
}
async function poll() {
  if (document.hidden || !S.me) return;
  if (sheetHost.children.length) return;  // nicht unter offenem Dialog neu zeichnen
  if (await checkNewVersion()) return;
  try { await reload(); await loadPlaner(); render(); } catch (e) { /* offline – beim nächsten Mal */ }
}

async function start() {
  buildShell();
  document.getElementById('main').append(el('div', 'empty', 'Laden …'));
  try { await reload(); }
  catch (e) { document.getElementById('main').replaceChildren(el('div', 'planer-note bad', 'Daten konnten nicht geladen werden: ' + e.message), btn('btn', 'Erneut versuchen', () => start())); return; }
  render();
  showReminder();
  loadPlaner().then(render);
  clearInterval(pollTimer); pollTimer = setInterval(poll, POLL_MS);
}
// App wieder geöffnet (Handy: aus dem Hintergrund) → neu laden und Meldung erneut zeigen
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !S.me) return;
  await poll();
  if (S.loaded && Date.now() - lastReminder > 30 * 60000) showReminder();
});

(async function boot() {
  LOGO = await inlineLogo();
  try { S.me = await api.currentUser(); } catch (e) { S.me = null; return showLogin(e.message); }
  if (S.me) start(); else showLogin();
})();
