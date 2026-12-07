#!/usr/bin/env node
'use strict';
// Generuje pytania o sąsiadów państw do kategorii „Świat”: data/questions/swiat-sasiedzi.json
//   npm run build:neighbours
// Granice lądowe: pakiet world-countries (pole borders). Każde państwo z listy SUBJECTS sprawdzono
// w jego artykule na pl.wikipedii (zdania o granicach wymieniają wszystkich sąsiadów); ten artykuł jest źródłem.
// Pomijamy państwa ze spornymi granicami (Izrael, Indie, Chiny, Serbia, Rosja…) i takie, których
// granice zależą od terytoriów zamorskich (Hiszpania, Holandia, Wielka Brytania, Dania).
const fs = require('fs');
const path = require('path');
const { REGIONS, NAME_FIX, rng, hash, shuffle } = require('./countries');

const ROOT = path.join(__dirname, '..');
const VERIFIED = '2026-12-07';

// państwo → [narzędnik nazwy, trudność, tytuł artykułu na pl.wikipedii]
const SUBJECTS = {
  PL: ['Polską', 1, 'Polska'], DE: ['Niemcami', 1, 'Niemcy'], CZ: ['Czechami', 1, 'Czechy'], SK: ['Słowacją', 1, 'Słowacja'],
  AT: ['Austrią', 2, 'Austria'], CH: ['Szwajcarią', 2, 'Szwajcaria'], HU: ['Węgrami', 2, 'Węgry'], IT: ['Włochami', 2, 'Włochy'],
  FR: ['Francją', 2, 'Francja'], BE: ['Belgią', 2, 'Belgia'], LT: ['Litwą', 2, 'Litwa'], BY: ['Białorusią', 2, 'Białoruś'],
  UA: ['Ukrainą', 2, 'Ukraina'], RO: ['Rumunią', 2, 'Rumunia'], BG: ['Bułgarią', 2, 'Bułgaria'], GR: ['Grecją', 2, 'Grecja'],
  HR: ['Chorwacją', 2, 'Chorwacja'], SI: ['Słowenią', 2, 'Słowenia'], FI: ['Finlandią', 2, 'Finlandia'],
  BR: ['Brazylią', 2, 'Brazylia'], AR: ['Argentyną', 2, 'Argentyna'], MX: ['Meksykiem', 2, 'Meksyk'], TR: ['Turcją', 2, 'Turcja'],
  KZ: ['Kazachstanem', 3, 'Kazachstan'], PE: ['Peru', 3, 'Peru'], TZ: ['Tanzanią', 3, 'Tanzania'], NG: ['Nigerią', 3, 'Nigeria'],
  IR: ['Iranem', 3, 'Iran'], TH: ['Tajlandią', 3, 'Tajlandia'], LA: ['Laosem', 3, 'Laos'], VN: ['Wietnamem', 3, 'Wietnam']
};
// granice przez terytoria zamorskie: takie państwo nie może być „na pewno niesąsiadem”
// wyspy bez granic lądowych są za łatwe jako „intruz” (filtr borders[o].length); tych państw unikamy w odpowiedziach
const AVOID = ['IL'];
const OVERSEAS = { FR: 'BR SR NL', NL: 'FR', GB: 'ES CY', ES: 'GB MA', DK: 'CA', CA: 'DK', BR: 'FR', SR: 'FR', MA: 'ES', CY: 'GB' };

function main() {
  const w = require('world-countries');
  const countries = require('i18n-iso-countries');
  countries.registerLocale(require('i18n-iso-countries/langs/pl.json'));
  const name = c => NAME_FIX[c] || countries.getName(c, 'pl');
  const regionOf = {};
  Object.keys(REGIONS).forEach(r => REGIONS[r].split(' ').forEach(c => { regionOf[c] = r; }));
  const by3 = {};
  w.forEach(x => { by3[x.cca3] = x.cca2; });
  const borders = {};
  w.forEach(x => { if (regionOf[x.cca2]) borders[x.cca2] = x.borders.map(b => by3[b]).filter(b => regionOf[b]); });
  const special = (a, b) => (OVERSEAS[a] || '').indexOf(b) >= 0 || (OVERSEAS[b] || '').indexOf(a) >= 0;

  // „na pewno nie sąsiad”: najbliższe (wg środka państwa) państwa, które nie graniczą – podchwytliwie, ale bez wątpliwości
  const ll = {};
  w.forEach(x => { ll[x.cca2] = x.latlng; });
  const dist = (a, b) => {
    const r = Math.PI / 180, [la1, lo1] = ll[a], [la2, lo2] = ll[b];
    return Math.acos(Math.min(1, Math.sin(la1 * r) * Math.sin(la2 * r) + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.cos((lo1 - lo2) * r)));
  };
  function nearestNon(c, n) {
    const nb = borders[c];
    return Object.keys(regionOf).filter(o => o !== c && nb.indexOf(o) < 0 && !special(c, o) && borders[o].length && AVOID.indexOf(o) < 0)
      .sort((a, b) => dist(c, a) - dist(c, b)).slice(0, n);
  }
  const withZ = ins => (/^(s|z|ś|ź|ż)[^aeiouyąęó]/i.test(ins) ? 'ze ' : 'z ') + ins;

  const questions = [];
  Object.keys(SUBJECTS).forEach(c => {
    const [ins, diff, art] = SUBJECTS[c];
    const nb = borders[c];
    if (!nb || nb.length < 3) throw new Error('Za mało sąsiadów: ' + c);
    const src = 'https://pl.wikipedia.org/wiki/' + encodeURIComponent(art.replace(/ /g, '_'));
    const r = rng(hash('nb-' + c));
    // 1) trzech sąsiadów i jeden „intruz”
    const three = shuffle(nb, r).slice(0, 3);
    const odd = shuffle(nearestNon(c, 3), r)[0];
    const o1 = shuffle(three.concat([odd]), r);
    questions.push({
      id: 'swi-nb-' + c.toLowerCase(), group: 'sasiedzi-' + c.toLowerCase(), category: 'swiat', difficulty: diff,
      question: 'Które z tych państw NIE ma granicy lądowej ' + withZ(ins) + '?',
      answers: o1.map(name), correct: o1.indexOf(odd),
      fact: 'Sąsiedzi na lądzie (' + nb.length + '): ' + nb.map(name).sort((a, b) => a.localeCompare(b, 'pl')).join(', ') + '.',
      source: src, verified: VERIFIED
    });
    // 2) przy wielu sąsiadach także odwrotnie: jeden sąsiad wśród trzech niesąsiadów
    if (nb.length >= 5) {
      const pool = shuffle(nearestNon(c, 6).filter(o => o !== odd), r);
      const good = shuffle(nb.filter(n => three.indexOf(n) < 0), r)[0] || nb[0];
      const o2 = shuffle([good].concat(pool.slice(0, 3)), r);
      questions.push({
        id: 'swi-nbo-' + c.toLowerCase(), group: 'sasiedzi-' + c.toLowerCase(), category: 'swiat', difficulty: Math.min(3, diff + 1),
        question: 'Które z tych państw ma granicę lądową ' + withZ(ins) + '?',
        answers: o2.map(name), correct: o2.indexOf(good),
        source: src, verified: VERIFIED
      });
    }
  });
  questions.forEach(q => { if (q.fact && q.fact.length > 200) q.fact = q.fact.slice(0, 196).replace(/,[^,]*$/, '') + '…'; });
  fs.writeFileSync(path.join(ROOT, 'data', 'questions', 'swiat-sasiedzi.json'), JSON.stringify(questions, null, 2) + '\n');
  console.log('Sąsiedzi: ' + questions.length + ' pytań');
}

main();
