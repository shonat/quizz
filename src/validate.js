'use strict';
// Walidacja pytań: format, duplikaty, 4 odpowiedzi, poprawny indeks, źródło, obrazki.
const fs = require('fs');
const path = require('path');
const { CATEGORIES } = require('./categories');

const PREFIX = {
  ogolna: 'ogo', polska: 'pol', swiat: 'swi', muzyka: 'muz', film: 'fil',
  sport: 'spo', nauka: 'nau', jedzenie: 'jed', tech: 'tec', dziwne: 'dzi', flagi: 'fla', kontury: 'kon', stolice: 'sto', mapy: 'map', histpl: 'hpl', histsw: 'hsw',
  matematyka: 'mat', biologia: 'bio', fizyka: 'fiz', chemia: 'che', ortografia: 'ort'
};
const CAT_IDS = CATEGORIES.map(c => c.id);
const RISKY = /\b(obecnie|aktualnie|najnowsz\w*|w tym roku|dzisiaj|teraz)\b/i;
const MAX_IMG = { '.svg': 150 * 1024, '.jpg': 300 * 1024, '.jpeg': 300 * 1024, '.png': 300 * 1024, '.webp': 300 * 1024 };

function norm(s) {
  return String(s).toLowerCase().replace(/[„”"'«»?!.,:;()]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * items: [{ file, q }]. Zwraca { errors: [], warnings: [], stats }.
 * imgDir: katalog public/img (sprawdzanie plików obrazków).
 */
function validate(items, opts) {
  opts = opts || {};
  const imgDir = opts.imgDir || path.join(__dirname, '..', 'public', 'img');
  const errors = [];
  const warnings = [];
  const ids = new Map();
  const texts = new Map();
  const stats = {};

  items.forEach(({ file, q }, i) => {
    const where = (file ? path.basename(file) + ' ' : '') + (q && q.id ? q.id : '#' + (i + 1));
    const err = m => errors.push(where + ': ' + m);
    const warn = m => warnings.push(where + ': ' + m);
    if (!q || typeof q !== 'object') return err('to nie jest obiekt');

    if (typeof q.id !== 'string' || !/^[a-z]{3}-[a-z0-9-]+$/.test(q.id)) err('złe id (np. ogo-0001)');
    else if (ids.has(q.id)) err('powtórzone id (też w ' + ids.get(q.id) + ')');
    else ids.set(q.id, file ? path.basename(file) : '');

    if (CAT_IDS.indexOf(q.category) < 0) err('nieznana kategoria: ' + q.category);
    else if (typeof q.id === 'string' && q.id.slice(0, 3) !== PREFIX[q.category]) err('id powinno zaczynać się od ' + PREFIX[q.category] + '-');

    if ([1, 2, 3].indexOf(q.difficulty) < 0) err('difficulty musi być 1, 2 albo 3');

    if (typeof q.question !== 'string' || q.question.trim().length < 8) err('brak treści pytania');
    else {
      if (q.question.length > 160) warn('długie pytanie (' + q.question.length + ' znaków), na TV może się nie zmieścić');
      if (RISKY.test(q.question)) warn('słowo zależne od czasu w pytaniu („obecnie”, „najnowszy”…)');
      const key = norm(q.question) + '|' + (Array.isArray(q.answers) ? norm(q.answers[q.correct]) : '');
      if (texts.has(key)) err('duplikat pytania ' + texts.get(key));
      else texts.set(key, q.id);
    }

    if (!Array.isArray(q.answers) || q.answers.length !== 4) err('muszą być dokładnie 4 odpowiedzi');
    else {
      q.answers.forEach((a, k) => {
        if (typeof a !== 'string' || !a.trim()) err('pusta odpowiedź ' + 'ABCD'[k]);
        else if (a.length > 40) warn('długa odpowiedź ' + 'ABCD'[k] + ' (' + a.length + ' znaków)');
      });
      const n = q.answers.map(norm);
      if (new Set(n).size !== 4) err('odpowiedzi się powtarzają');
    }
    if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct > 3) err('correct musi być 0–3');

    if (typeof q.source !== 'string' || !/^https:\/\/\S+\.\S+/.test(q.source)) err('brak źródła (link https)');
    if (typeof q.verified !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(q.verified)) err('brak daty sprawdzenia (verified: RRRR-MM-DD)');
    if (q.fact !== undefined && (typeof q.fact !== 'string' || q.fact.length > 200)) warn('ciekawostka za długa albo zła');

    const imgs = [];
    if (q.image) imgs.push(q.image);
    if (q.noUncover !== undefined && q.noUncover !== true) err('noUncover może być tylko true');
    if (q.answerImages !== undefined) {
      if (!Array.isArray(q.answerImages) || q.answerImages.length !== 4) err('answerImages musi mieć 4 ścieżki');
      else q.answerImages.forEach(x => imgs.push(x));
    }
    if (imgs.length) {
      if (typeof q.credit !== 'string' || !q.credit.trim()) err('obrazek bez pola credit (licencja)');
      imgs.forEach(rel => {
        if (typeof rel !== 'string' || rel.indexOf('..') >= 0 || /^https?:/.test(rel)) return err('zła ścieżka obrazka: ' + rel);
        const f = path.join(imgDir, rel);
        if (!fs.existsSync(f)) return err('brak pliku obrazka public/img/' + rel);
        const max = MAX_IMG[path.extname(f).toLowerCase()];
        if (!max) return err('nieobsługiwany format obrazka: ' + rel);
        if (fs.statSync(f).size > max) warn('duży obrazek ' + rel + ' (' + Math.round(fs.statSync(f).size / 1024) + ' KB)');
      });
    }

    if (CAT_IDS.indexOf(q.category) >= 0) {
      const s = stats[q.category] || (stats[q.category] = { total: 0, d1: 0, d2: 0, d3: 0 });
      s.total++;
      if ([1, 2, 3].indexOf(q.difficulty) >= 0) s['d' + q.difficulty]++;
    }
  });

  // rozkład poprawnych odpowiedzi (żeby nie było zawsze „B”)
  return { errors, warnings, stats };
}

function readFiles(files) {
  const items = [];
  const errors = [];
  files.forEach(f => {
    let data;
    try { data = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { errors.push(path.basename(f) + ': zły JSON – ' + e.message); return; }
    const list = Array.isArray(data) ? data : data.questions;
    if (!Array.isArray(list)) { errors.push(path.basename(f) + ': oczekiwano tablicy pytań'); return; }
    list.forEach(q => items.push({ file: f, q }));
  });
  return { items, errors };
}

module.exports = { validate, readFiles, PREFIX };
