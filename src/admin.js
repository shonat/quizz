'use strict';
// Panel pytań /admin: logowanie hasłem z .env (ADMIN_PASSWORD), lista pytań,
// dodawanie, edycja i usuwanie pytań własnych (data/custom.json), import i eksport JSON.
// Pytania z repo (data/questions/*.json) są tylko do odczytu: można je skopiować jako własne.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { validate, PREFIX } = require('./validate');
const { CATEGORIES } = require('./categories');

const COOKIE = 'qa';
const SESSION_MS = 30 * 24 * 3600 * 1000;      // 30 dni: Tomasz loguje się z iPada raz na długo
const FAIL_WINDOW_MS = 15 * 60 * 1000;
const FAIL_MAX = 10;
const DEFAULT_PASSWORDS = ['', 'zmien-mnie'];
const FIELDS = ['id', 'category', 'difficulty', 'type', 'question', 'image', 'answers', 'answerImages', 'noUncover',
  'correct', 'fact', 'credit', 'source', 'verified'];

function today() { return new Date().toISOString().slice(0, 10); }

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function cookieOf(req) {
  const m = String(req.headers.cookie || '').match(/(?:^|;\s*)qa=([a-f0-9]{48})/);
  return m ? m[1] : null;
}

/** Zostawia tylko znane pola i porządkuje typy (tekst z formularza → liczby, przycięte spacje). */
function clean(input) {
  const q = {};
  FIELDS.forEach(k => { if (input[k] !== undefined && input[k] !== null && input[k] !== '') q[k] = input[k]; });
  ['question', 'fact', 'source', 'credit', 'category', 'verified', 'id'].forEach(k => {
    if (typeof q[k] === 'string') q[k] = q[k].trim();
    if (q[k] === '') delete q[k];
  });
  if (Array.isArray(q.answers)) q.answers = q.answers.map(a => typeof a === 'string' ? a.trim() : a);
  if (typeof q.difficulty === 'string') q.difficulty = parseInt(q.difficulty, 10);
  if (typeof q.correct === 'string') q.correct = parseInt(q.correct, 10);
  return q;
}

function createAdmin(opts) {
  const bank = opts.bank;
  const file = opts.file;                         // data/custom.json (null = bez zapisu, testy)
  // Hasło czytane z .env przy każdym logowaniu: zmiana hasła nie wymaga restartu (i nie kasuje pokoi).
  const envFile = opts.envFile || path.join(__dirname, '..', '.env');
  function currentPassword() {
    if (opts.password !== undefined) return String(opts.password).trim();
    try {
      const m = fs.readFileSync(envFile, 'utf8').match(/^\s*ADMIN_PASSWORD\s*=\s*(.*?)\s*$/m);
      if (m) return m[1].replace(/^(["'])(.*)\1$/, '$2');
    } catch (e) {}
    return String(process.env.ADMIN_PASSWORD || '').trim();
  }
  function configured() { return DEFAULT_PASSWORDS.indexOf(currentPassword()) < 0; }
  const CUSTOM = file ? path.basename(file) : 'custom.json';
  const sessions = new Map();                     // token → wygasa
  const fails = new Map();                        // ip → { n, since }

  let custom = [];
  if (file && fs.existsSync(file)) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      custom = Array.isArray(data) ? data : data.questions || [];
    } catch (e) { console.error('Błąd w', file, e.message); }
  }
  custom.forEach(q => { if (q && q.id) bank.origin[q.id] = CUSTOM; });

  function isCustom(id) { return custom.some(q => q.id === id); }

  function save() {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');     // kopia poprzedniej wersji
    fs.writeFileSync(file + '.tmp', JSON.stringify(custom, null, 2) + '\n');
    fs.renameSync(file + '.tmp', file);
  }

  function nextId(category) {
    const prefix = PREFIX[category] + '-w';
    let max = 0;
    bank.all.concat(custom).forEach(q => {
      if (q.id && q.id.indexOf(prefix) === 0) max = Math.max(max, parseInt(q.id.slice(prefix.length), 10) || 0);
    });
    return prefix + String(max + 1).padStart(4, '0');
  }

  /** Sprawdza pytanie na tle całego banku (duplikaty!). Zwraca { errors, warnings }. */
  function check(q) {
    const others = bank.all.filter(x => x.id !== q.id).map(x => ({ file: 'bank', q: x }));
    const res = validate(others.concat([{ file: 'NOWE', q }]));
    const mine = s => s.indexOf('NOWE ') === 0;
    const strip = s => s.replace(/^NOWE [^:]*: /, '');
    return { errors: res.errors.filter(mine).map(strip), warnings: res.warnings.filter(mine).map(strip) };
  }

  /** Dodaje albo podmienia pytanie własne. Zwraca { ok, question, warnings } albo { errors }. */
  function put(input, opts2) {
    let q = clean(input || {});
    if (!q.verified) q.verified = today();
    if (opts2.id) q.id = opts2.id;
    else if (!q.id || !isCustom(q.id)) {
      // nowe pytanie: id z prefiksu kategorii (pytań z repo nie nadpisujemy)
      if (q.id && bank.origin[q.id] && bank.origin[q.id] !== CUSTOM) delete q.id;
      if (!q.id || PREFIX[q.category] !== q.id.slice(0, 3) || bank.all.some(x => x.id === q.id)) {
        q.id = PREFIX[q.category] ? nextId(q.category) : 'xxx-w0001';
      }
    }
    const res = check(q);
    if (res.errors.length) return { errors: res.errors, id: q.id };
    const ordered = {};
    FIELDS.forEach(k => { if (q[k] !== undefined) ordered[k] = q[k]; });
    q = ordered;
    const i = custom.findIndex(x => x.id === q.id);
    const updated = i >= 0;
    if (updated) custom[i] = q; else custom.push(q);
    bank.upsert(q, CUSTOM);
    return { ok: true, updated, question: q, warnings: res.warnings };
  }

  function listItem(q) {
    const o = {};
    FIELDS.forEach(k => { if (q[k] !== undefined) o[k] = q[k]; });
    o.origin = bank.origin[q.id] || '?';
    o.custom = isCustom(q.id);
    return o;
  }

  const r = express.Router();
  r.use(express.json({ limit: '3mb' }));

  r.get('/status', (req, res) => {
    const t = cookieOf(req);
    res.json({ configured: configured(), loggedIn: !!(t && sessions.get(t) > Date.now()) });
  });

  r.post('/login', (req, res) => {
    if (!configured()) return res.status(503).json({ error: 'Hasło nie jest ustawione na serwerze (ADMIN_PASSWORD w pliku .env).' });
    const ip = req.ip || '?';
    const f = fails.get(ip);
    if (f && Date.now() - f.since < FAIL_WINDOW_MS && f.n >= FAIL_MAX) {
      return res.status(429).json({ error: 'Za dużo prób. Spróbuj za kwadrans.' });
    }
    const given = req.body && typeof req.body.password === 'string' ? req.body.password : '';
    if (!safeEqual(given, currentPassword())) {
      const cur = f && Date.now() - f.since < FAIL_WINDOW_MS ? f : { n: 0, since: Date.now() };
      cur.n++;
      fails.set(ip, cur);
      return res.status(401).json({ error: 'Złe hasło.' });
    }
    fails.delete(ip);
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, Date.now() + SESSION_MS);
    res.append('Set-Cookie', COOKIE + '=' + token + '; Max-Age=' + SESSION_MS / 1000 +
      '; Path=/admin; HttpOnly; SameSite=Strict' + (req.secure ? '; Secure' : ''));
    res.json({ ok: true });
  });

  r.post('/logout', (req, res) => {
    const t = cookieOf(req);
    if (t) sessions.delete(t);
    res.append('Set-Cookie', COOKIE + '=; Max-Age=0; Path=/admin; HttpOnly; SameSite=Strict');
    res.json({ ok: true });
  });

  // wszystko niżej wymaga zalogowania
  r.use((req, res, next) => {
    const t = cookieOf(req);
    const exp = t && sessions.get(t);
    if (!exp || exp < Date.now()) {
      if (t) sessions.delete(t);
      return res.status(401).json({ error: 'Zaloguj się.' });
    }
    next();
  });

  r.get('/questions', (req, res) => {
    res.json({
      questions: bank.all.map(listItem),
      categories: CATEGORIES,
      customFile: CUSTOM
    });
  });

  r.post('/questions', (req, res) => {
    const out = put(req.body, {});
    if (out.errors) return res.status(400).json(out);
    try { save(); } catch (e) { return res.status(500).json({ error: 'Nie zapisano pliku: ' + e.message }); }
    res.json({ ok: true, question: listItem(out.question), warnings: out.warnings });
  });

  r.put('/questions/:id', (req, res) => {
    const id = req.params.id;
    if (!isCustom(id)) return res.status(403).json({ error: 'To pytanie jest z repo. Skopiuj je jako własne albo poproś Claude o poprawkę w pliku.' });
    const body = Object.assign({}, req.body);
    if (body.category && PREFIX[body.category] !== id.slice(0, 3)) {
      return res.status(400).json({ errors: ['Zmiana kategorii zmienia id. Skopiuj pytanie jako nowe i usuń stare.'] });
    }
    const out = put(body, { id });
    if (out.errors) return res.status(400).json(out);
    try { save(); } catch (e) { return res.status(500).json({ error: 'Nie zapisano pliku: ' + e.message }); }
    res.json({ ok: true, question: listItem(out.question), warnings: out.warnings });
  });

  r.delete('/questions/:id', (req, res) => {
    const id = req.params.id;
    if (!isCustom(id)) return res.status(403).json({ error: 'Można usuwać tylko pytania własne.' });
    custom = custom.filter(q => q.id !== id);
    bank.remove(id);
    try { save(); } catch (e) { return res.status(500).json({ error: 'Nie zapisano pliku: ' + e.message }); }
    res.json({ ok: true });
  });

  r.get('/export', (req, res) => {
    const scope = req.query.scope === 'all' ? 'all' : 'custom';
    const cat = typeof req.query.category === 'string' ? req.query.category : '';
    let list = scope === 'all' ? bank.all : custom;
    if (cat) list = list.filter(q => q.category === cat);
    const out = list.map(q => { const o = {}; FIELDS.forEach(k => { if (q[k] !== undefined) o[k] = q[k]; }); return o; });
    const name = 'tomgizz-' + (scope === 'all' ? 'wszystkie' : 'wlasne') + (cat ? '-' + cat : '') + '-' + today() + '.json';
    res.set('Content-Disposition', 'attachment; filename="' + name + '"');
    res.type('application/json').send(JSON.stringify(out, null, 2) + '\n');
  });

  // Import: tablica pytań (albo { questions: [...] }). Własne o tym samym id są podmieniane,
  // pytań z repo nie ruszamy (dostają nowe id jako kopie). Błędne pytania są pomijane.
  r.post('/import', (req, res) => {
    const body = req.body;
    const list = Array.isArray(body) ? body : body && Array.isArray(body.questions) ? body.questions : null;
    if (!list) return res.status(400).json({ error: 'Oczekiwano tablicy pytań w JSON.' });
    if (list.length > 2000) return res.status(400).json({ error: 'Za dużo pytań naraz (max 2000).' });
    const report = { added: 0, updated: 0, rejected: [], warnings: [] };
    list.forEach((q, i) => {
      if (!q || typeof q !== 'object') { report.rejected.push({ id: '#' + (i + 1), errors: ['to nie jest obiekt'] }); return; }
      const out = put(q, {});
      if (out.errors) { report.rejected.push({ id: q.id || '#' + (i + 1), question: q.question, errors: out.errors }); return; }
      if (out.updated) report.updated++; else report.added++;
      out.warnings.forEach(w => report.warnings.push(out.question.id + ': ' + w));
    });
    if (report.added || report.updated) {
      try { save(); } catch (e) { return res.status(500).json({ error: 'Nie zapisano pliku: ' + e.message }); }
    }
    res.json(report);
  });

  return { router: r, configured: configured };
}

module.exports = { createAdmin };
