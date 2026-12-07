'use strict';
// Bank pytań: wczytuje data/questions/*.json (+ data/custom.json), losuje bez powtórek.
const fs = require('fs');
const path = require('path');
const { CATEGORIES } = require('./categories');

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor((rng || Math.random)() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function isPlayable(q) {
  return q && typeof q.id === 'string' && typeof q.question === 'string' &&
    Array.isArray(q.answers) && q.answers.length === 4 &&
    Number.isInteger(q.correct) && q.correct >= 0 && q.correct < 4 && typeof q.category === 'string';
}

class QuestionBank {
  constructor(questions) {
    this.all = [];
    this.recent = [];            // ostatnio użyte id (bez powtórek między grami)
    this.recentMax = 400;
    this.origin = {};            // id → nazwa pliku, z którego pochodzi pytanie
    (questions || []).forEach(q => this.add(q));
  }

  static fromDir(dir, extraFiles) {
    const list = [];
    const origin = {};
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()
      .map(f => path.join(dir, f)) : [];
    (extraFiles || []).forEach(f => { if (fs.existsSync(f)) files.push(f); });
    for (const f of files) {
      try {
        const data = JSON.parse(fs.readFileSync(f, 'utf8'));
        (Array.isArray(data) ? data : data.questions || []).forEach(q => {
          list.push(q);
          if (q && q.id && !origin[q.id]) origin[q.id] = path.basename(f);
        });
      } catch (e) {
        console.error('Błąd w pliku pytań', f, e.message);
      }
    }
    const bank = new QuestionBank(list);
    bank.origin = origin;
    return bank;
  }

  add(q) {
    if (!isPlayable(q)) return;
    if (this.all.some(x => x.id === q.id)) return;
    this.all.push(q);
  }

  /** Dodaje albo podmienia pytanie (panel /admin). */
  upsert(q, origin) {
    if (!isPlayable(q)) return false;
    const i = this.all.findIndex(x => x.id === q.id);
    if (i >= 0) this.all[i] = q; else this.all.push(q);
    if (origin) this.origin[q.id] = origin;
    return true;
  }

  remove(id) {
    const i = this.all.findIndex(x => x.id === id);
    if (i < 0) return false;
    this.all.splice(i, 1);
    delete this.origin[id];
    return true;
  }

  /** Kategorie z liczbą pytań (tylko te, które mają pytania). */
  categories() {
    return CATEGORIES.map(c => ({
      id: c.id, name: c.name, icon: c.icon,
      count: this.all.filter(q => q.category === c.id).length,
      images: this.all.filter(q => q.category === c.id && isUncoverable(q)).length
    })).filter(c => c.count > 0);
  }

  /**
   * Losuje n pytań z podanych kategorii (puste = wszystkie), unikając ostatnio użytych.
   * Kategorie są przeplatane, żeby nie było kilku pytań z jednej pod rząd.
   */
  pick(n, categories, rng, opts) {
    opts = opts || {};
    const cats = categories && categories.length ? categories : null;
    const pool = this.all.filter(q => (!cats || cats.indexOf(q.category) >= 0) && (!opts.filter || opts.filter(q)));
    // Każda kategoria: najpierw świeże pytania (losowo), potem najdawniej użyte.
    const byCat = {};
    shuffle(pool, rng).forEach(q => { (byCat[q.category] = byCat[q.category] || []).push(q); });
    Object.keys(byCat).forEach(k => {
      byCat[k].sort((a, b) => this.recent.indexOf(a.id) - this.recent.indexOf(b.id));
    });
    // Po kolei z każdej kategorii – równe proporcje i brak dwóch z tej samej kategorii pod rząd.
    const out = [];
    let keys = shuffle(Object.keys(byCat), rng);
    // group: pytania o to samo (np. flaga Chile w obie strony) nie trafiają do jednej gry
    const groups = opts.groups || {};
    while (out.length < n && keys.length) {
      for (const k of keys) {
        if (out.length >= n) break;
        while (byCat[k].length && byCat[k][0].group && groups[byCat[k][0].group]) byCat[k].shift();
        if (!byCat[k].length) continue;
        const q = byCat[k].shift();
        if (q.group) groups[q.group] = true;
        out.push(q);
      }
      keys = keys.filter(k => byCat[k].length);
    }
    out.forEach(q => this.markUsed(q.id));
    return out;
  }

  markUsed(id) {
    this.recent = this.recent.filter(x => x !== id);
    this.recent.push(id);
    if (this.recent.length > this.recentMax) this.recent.shift();
  }
}

/** Pytanie do rundy „Odsłanianie”: jeden obrazek w treści (bez odpowiedzi-obrazków). */
// noUncover: mapa z zaznaczonym miejscem nie nadaje się do zakrywania kafelkami
function isUncoverable(q) { return !!q.image && !q.answerImages && !q.noUncover; }

module.exports = { QuestionBank, shuffle, isPlayable, isUncoverable };
