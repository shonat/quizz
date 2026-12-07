#!/usr/bin/env node
'use strict';
// Generuje pytania obrazkowe: flagi wszystkich państw ONZ (+ Watykan) i kontury 40 państw.
//   node scripts/build-image-questions.js
// Wynik: public/img/flags/*.svg, public/img/kontury/*.svg, data/questions/flagi.json, data/questions/kontury.json
// Źródła: flag-icons (MIT, rysunki flag; same flagi to domena publiczna),
// Natural Earth przez world-atlas (domena publiczna), polskie nazwy państw z CLDR (i18n-iso-countries).
// Losowanie błędnych odpowiedzi jest stałe (ziarno), więc ponowne uruchomienie daje ten sam plik.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const VERIFIED = '2026-12-07';
const FLAG_SOURCE = 'https://pl.wikipedia.org/wiki/Flagi_pa%C5%84stw_%C5%9Bwiata';
const NE_SOURCE = 'https://www.naturalearthdata.com/downloads/50m-cultural-vectors/';

// 193 państwa członkowskie ONZ według regionów + Watykan (bez państw o spornym uznaniu)
const REGIONS = {
  afryka: 'DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW',
  azja: 'AF AM AZ BH BD BT BN KH CN CY GE IN ID IR IQ IL JP JO KZ KW KG LA LB MY MV MN MM NP KP OM PK PH QA SA SG KR LK SY TJ TH TL TR TM AE UZ VN YE',
  europa: 'AL AD AT BY BE BA BG HR CZ DK EE FI FR DE GR HU IS IE IT LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA',
  ameryka: 'AG AR BS BB BZ BO BR CA CL CO CR CU DM DO EC SV GD GT GY HT HN JM MX NI PA PY PE KN LC VC SR TT US UY VE',
  oceania: 'AU FJ KI MH FM NR NZ PW PG WS SB TO TV VU'
};

// Flagi łatwe do pomylenia na TV: nigdy razem jako odpowiedzi
const LOOKALIKE = [
  'TD RO AD MD', 'ID MC PL', 'AU NZ', 'IE CI IT', 'NL LU', 'SN ML GN CM', 'SI SK RU RS',
  'NO IS', 'CO EC VE', 'EG SY IQ YE', 'QA BH', 'HN NI SV', 'BO GH LT', 'AT LV',
  'KW AE JO SD', 'MY US LR', 'TR TN', 'JP BD PW', 'HT LI', 'NE IN'
].map(s => s.split(' '));

const EASY = 'PL DE FR IT ES GB US CA JP CN BR AR MX UA CZ GR SE NO FI DK NL BE CH AT PT IE TR IN KR AU RU HR JM'.split(' ');
const MEDIUM = ('SK SI LT LV EE BY RO BG RS HU IS AL MK BA ME MD LU MT CY EG ZA NG KE MA DZ TN SA IR IQ IL PK TH VN ' +
  'ID PH MY SG NZ CL CO PE VE CU UY KP VA MC SM LI AD GE AM AZ KZ MN NP LK AE QA KW SY LB JO ET GH SN CM ' +
  'TZ UG BO EC PY PA CR DO HT BS BB TT FJ').split(' ');

// Kontury: rozpoznawalne kształty, bez państw ze spornymi granicami
const CONTOURS = {
  PL: 1, IT: 1, FR: 1, ES: 1, GB: 1, US: 1, AU: 1, JP: 1, DE: 1, CL: 1,
  BR: 2, IS: 2, NO: 2, SE: 2, FI: 2, DK: 2, IE: 2, PT: 2, GR: 2, HR: 2,
  CZ: 2, AT: 2, CH: 2, HU: 2, NL: 2, TR: 2, CA: 2, MX: 2, CU: 2, NZ: 2,
  PH: 2, VN: 2, MG: 2, LK: 2, ZA: 2, JM: 2, ID: 3, MN: 3, KZ: 3, PE: 3
};

// Nazwy bardziej znane niż w CLDR
const NAME_FIX = { ZA: 'Republika Południowej Afryki', MM: 'Mjanma (Birma)', FM: 'Mikronezja' };

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function hash(str) { let h = 2166136261; for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; }
function shuffle(a, r) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

async function main() {
  const countries = require('i18n-iso-countries');
  countries.registerLocale(require('i18n-iso-countries/langs/pl.json'));
  const { optimize } = await import('svgo');
  const d3 = await import('d3-geo');
  const topo = require('topojson-client');

  const regionOf = {};
  Object.keys(REGIONS).forEach(r => REGIONS[r].split(' ').forEach(c => { regionOf[c] = r; }));
  const all = Object.keys(regionOf);
  const name = c => NAME_FIX[c] || countries.getName(c, 'pl');
  all.forEach(c => { if (!name(c)) throw new Error('Brak nazwy: ' + c); });
  const lookalike = (a, b) => LOOKALIKE.some(g => g.indexOf(a) >= 0 && g.indexOf(b) >= 0);

  function distractors(code, r) {
    const same = shuffle(all.filter(c => c !== code && regionOf[c] === regionOf[code] && !lookalike(code, c)), r);
    const picked = [];
    for (const c of same) {
      if (picked.length === 3) break;
      if (picked.some(p => lookalike(p, c))) continue;
      picked.push(c);
    }
    return picked;
  }
  function makeAnswers(code, seedKey) {
    const r = rng(hash(seedKey));
    const opts = shuffle([code].concat(distractors(code, r)), r);
    return { answers: opts.map(name), correct: opts.indexOf(code) };
  }

  // ---------- flagi ----------
  const flagDir = path.join(ROOT, 'public', 'img', 'flags');
  fs.mkdirSync(flagDir, { recursive: true });
  const src = path.dirname(require.resolve('flag-icons/package.json'));
  const questions = [];
  for (const c of all) {
    const svg = fs.readFileSync(path.join(src, 'flags', '4x3', c.toLowerCase() + '.svg'), 'utf8');
    let out = optimize(svg, { multipass: true, floatPrecision: 1 }).data;
    // duże herby (np. Serbia, Boliwia): całe liczby wystarczą na TV, a plik jest ~3× mniejszy
    if (out.length > 60000) out = optimize(svg, { multipass: true, floatPrecision: 0 }).data;
    fs.writeFileSync(path.join(flagDir, c.toLowerCase() + '.svg'), out);
    const a = makeAnswers(c, 'flag-' + c);
    questions.push({
      id: 'fla-' + c.toLowerCase(),
      group: 'flaga-' + c.toLowerCase(),
      category: 'flagi',
      difficulty: EASY.indexOf(c) >= 0 ? 1 : MEDIUM.indexOf(c) >= 0 ? 2 : 3,
      type: 'image',
      image: 'flags/' + c.toLowerCase() + '.svg',
      question: 'Jakiego państwa to flaga?',
      answers: a.answers,
      correct: a.correct,
      credit: 'Rysunek: flag-icons (MIT)',
      source: FLAG_SOURCE,
      verified: VERIFIED
    });
  }
  // odwrotne: nazwa państwa, 4 flagi do wyboru (nazwy pod flagami dopiero po odsłonięciu)
  for (const c of all) {
    const r = rng(hash('oflag-' + c));
    const opts = shuffle([c].concat(distractors(c, r)), r);
    questions.push({
      id: 'fla-o-' + c.toLowerCase(),
      group: 'flaga-' + c.toLowerCase(),
      category: 'flagi',
      difficulty: EASY.indexOf(c) >= 0 ? 1 : MEDIUM.indexOf(c) >= 0 ? 2 : 3,
      type: 'image',
      question: 'Wskaż flagę: ' + name(c),
      answers: opts.map(name),
      answerImages: opts.map(o => 'flags/' + o.toLowerCase() + '.svg'),
      correct: opts.indexOf(c),
      credit: 'Rysunki: flag-icons (MIT)',
      source: FLAG_SOURCE,
      verified: VERIFIED
    });
  }
  fs.copyFileSync(path.join(src, 'LICENSE'), path.join(flagDir, 'LICENSE-flag-icons.txt'));

  // ---------- kontury ----------
  const konDir = path.join(ROOT, 'public', 'img', 'kontury');
  fs.mkdirSync(konDir, { recursive: true });
  const world = require('world-atlas/countries-50m.json');
  const features = topo.feature(world, world.objects.countries).features;
  const W = 800, H = 600, PAD = 30;
  for (const c of Object.keys(CONTOURS)) {
    const num = countries.alpha2ToNumeric(c);
    const f = features.filter(x => String(x.id).padStart(3, '0') === num)[0];
    if (!f) throw new Error('Brak konturu: ' + c);
    // wielokąty: największy + bliskie wyspy (bez odległych terytoriów, np. Alaski czy Kanarów)
    const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)
      .map(p => { const g = { type: 'Polygon', coordinates: p }; return { p, area: d3.geoArea(g), c: d3.geoCentroid(g), b: d3.geoBounds(g) }; })
      .sort((a, b) => b.area - a.area);
    const keep = [polys[0]];
    let box = polys[0].b.map(x => x.slice());
    let added = true;
    while (added) {
      added = false;
      const w = box[1][0] - box[0][0], h = box[1][1] - box[0][1];
      for (const q of polys) {
        if (keep.indexOf(q) >= 0 || q.area < polys[0].area * 0.003) continue;
        if (q.c[0] >= box[0][0] - w / 2 && q.c[0] <= box[1][0] + w / 2 && q.c[1] >= box[0][1] - h / 2 && q.c[1] <= box[1][1] + h / 2) {
          keep.push(q);
          box = [[Math.min(box[0][0], q.b[0][0]), Math.min(box[0][1], q.b[0][1])], [Math.max(box[1][0], q.b[1][0]), Math.max(box[1][1], q.b[1][1])]];
          added = true;
        }
      }
    }
    const geo = { type: 'MultiPolygon', coordinates: keep.map(k => k.p) };
    const ctr = d3.geoCentroid(geo);
    const proj = d3.geoAzimuthalEqualArea().rotate([-ctr[0], -ctr[1]]).fitExtent([[PAD, PAD], [W - PAD, H - PAD]], geo);
    const d = d3.geoPath(proj).digits(1)(geo);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '">' +
      '<rect width="' + W + '" height="' + H + '" fill="#1b1d5c"/><path d="' + d + '" fill="#ffd600" stroke="#fff3a0" stroke-width="2" stroke-linejoin="round"/></svg>';
    fs.writeFileSync(path.join(konDir, c.toLowerCase() + '.svg'), optimize(svg, { floatPrecision: 1 }).data);
    const a = makeAnswers(c, 'kontur-' + c);
    questions.push({
      id: 'kon-' + c.toLowerCase(),
      category: 'kontury',
      difficulty: CONTOURS[c],
      type: 'image',
      image: 'kontury/' + c.toLowerCase() + '.svg',
      question: 'Jakie państwo ma taki kształt?',
      answers: a.answers,
      correct: a.correct,
      credit: 'Mapa: Natural Earth (domena publiczna)',
      source: NE_SOURCE,
      verified: VERIFIED
    });
  }

  ['flagi', 'kontury'].forEach(cat => {
    const list = questions.filter(q => q.category === cat);
    fs.writeFileSync(path.join(ROOT, 'data', 'questions', cat + '.json'), JSON.stringify(list, null, 2) + '\n');
  });
  console.log('Flagi: ' + all.length + ', kontury: ' + Object.keys(CONTOURS).length + ', pytań: ' + questions.length);
  Object.keys(REGIONS).forEach(r => console.log('  ' + r + ': ' + REGIONS[r].split(' ').length));
}

main().catch(e => { console.error(e); process.exit(1); });
