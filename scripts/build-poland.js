#!/usr/bin/env node
'use strict';
// Generuje pytania o województwa do kategorii „Polska”: data/questions/polska-wojewodztwa.json
//   npm run build:poland
// Mapy: public/img/wojewodztwa/<kod>.svg (Polska z podziałem, jedno województwo zaznaczone).
// Granice: Natural Earth 10m admin-1 (domena publiczna), wycinek z Polską w scripts/data/ne-pl-admin1.geojson.
// Siedziby władz: https://pl.wikipedia.org/wiki/Wojew%C3%B3dztwo (tabela województw, sprawdzone 2026-12-07).
const fs = require('fs');
const path = require('path');
const { rng, hash, shuffle } = require('./countries');

const ROOT = path.join(__dirname, '..');
const VERIFIED = '2026-12-07';
const SOURCE = 'https://pl.wikipedia.org/wiki/Wojew%C3%B3dztwo';
const NE_SOURCE = 'https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-1-states-provinces/';

// kod ISO 3166-2 → [nazwa, siedziba wojewody, siedziba sejmiku (gdy inna), trudność mapy, trudność stolicy]
const WOJ = {
  DS: ['dolnośląskie', 'Wrocław', null, 1, 1],
  KP: ['kujawsko-pomorskie', 'Bydgoszcz', 'Toruń', 3, 3],
  LU: ['lubelskie', 'Lublin', null, 2, 1],
  LB: ['lubuskie', 'Gorzów Wielkopolski', 'Zielona Góra', 3, 3],
  LD: ['łódzkie', 'Łódź', null, 2, 1],
  MA: ['małopolskie', 'Kraków', null, 1, 1],
  MZ: ['mazowieckie', 'Warszawa', null, 1, 1],
  OP: ['opolskie', 'Opole', null, 3, 1],
  PK: ['podkarpackie', 'Rzeszów', null, 2, 2],
  PD: ['podlaskie', 'Białystok', null, 2, 2],
  PM: ['pomorskie', 'Gdańsk', null, 1, 1],
  SL: ['śląskie', 'Katowice', null, 1, 1],
  SK: ['świętokrzyskie', 'Kielce', null, 3, 2],
  WN: ['warmińsko-mazurskie', 'Olsztyn', null, 2, 2],
  WP: ['wielkopolskie', 'Poznań', null, 2, 1],
  ZP: ['zachodniopomorskie', 'Szczecin', null, 1, 1]
};
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const gen = s => s.replace(/ie$/, 'iego');   // dolnośląskie → dolnośląskiego

// GeoJSON z Natural Earth ma pierścienie w kolejności RFC 7946; d3-geo chce odwrotnej.
function rewind(feature, d3) {
  const g = feature.geometry;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  polys.forEach(rings => rings.forEach(r => {
    if (d3.geoArea({ type: 'Polygon', coordinates: [r] }) > 2 * Math.PI) r.reverse();
  }));
  return feature;
}

async function main() {
  const d3 = await import('d3-geo');
  const { optimize } = await import('svgo');
  const geo = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'ne-pl-admin1.geojson'), 'utf8'));
  const feats = {};
  geo.features.forEach(f => { feats[f.properties.iso_3166_2.slice(3)] = rewind(f, d3); });
  const codes = Object.keys(WOJ);
  codes.forEach(c => { if (!feats[c]) throw new Error('Brak granic: ' + c); });

  // mapy
  const W = 700, H = 660, PAD = 24;
  const all = { type: 'FeatureCollection', features: codes.map(c => feats[c]) };
  const proj = d3.geoConicEqualArea().parallels([49, 55]).rotate([-19.4, 0]).fitExtent([[PAD, PAD], [W - PAD, H - PAD]], all);
  const pathOf = d3.geoPath(proj).digits(1);
  const dir = path.join(ROOT, 'public', 'img', 'wojewodztwa');
  fs.mkdirSync(dir, { recursive: true });
  codes.forEach(c => {
    const others = codes.filter(o => o !== c).map(o => pathOf(feats[o])).join('');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '">' +
      '<rect width="' + W + '" height="' + H + '" fill="#1b1d5c"/>' +
      '<path d="' + others + '" fill="#3a3d9c" stroke="#9fa2e6" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="' + pathOf(feats[c]) + '" fill="#ffd600" stroke="#fff3a0" stroke-width="3" stroke-linejoin="round"/></svg>';
    fs.writeFileSync(path.join(dir, c.toLowerCase() + '.svg'), optimize(svg, { floatPrecision: 1 }).data);
  });

  const questions = [];
  const pick3 = (list, c, seed) => shuffle(list.filter(o => o !== c), rng(hash(seed))).slice(0, 3);
  codes.forEach(c => {
    const [name, seat, sejmik, dMap, dCap] = WOJ[c];
    const id = c.toLowerCase();
    // 1) mapa
    const r1 = rng(hash('wmap-' + c));
    const o1 = shuffle([c].concat(pick3(codes, c, 'wmap3-' + c)), r1);
    questions.push({
      id: 'pol-woj-' + id, category: 'polska', difficulty: dMap, type: 'image', noUncover: true,
      image: 'wojewodztwa/' + id + '.svg',
      question: 'Które województwo zaznaczono na mapie?',
      answers: o1.map(o => cap(WOJ[o][0])), correct: o1.indexOf(c),
      fact: 'Stolica: ' + seat + (sejmik ? ' (wojewoda), ' + sejmik + ' (sejmik).' : '.'),
      credit: 'Mapa: Natural Earth (domena publiczna)', source: NE_SOURCE, verified: VERIFIED
    });
    // 2) stolica województwa (przy dwóch siedzibach: siedziba wojewody, a sejmik jest podchwytliwą odpowiedzią)
    const seats = codes.map(o => WOJ[o][1]);
    let wrong = shuffle(seats.filter(s => s !== seat), rng(hash('wcap-' + c))).slice(0, 3);
    if (sejmik) wrong = [sejmik].concat(wrong.slice(0, 2));
    const o2 = shuffle([seat].concat(wrong), rng(hash('wcap2-' + c)));
    questions.push({
      id: 'pol-wojs-' + id, group: 'woj-' + id, category: 'polska', difficulty: dCap,
      question: sejmik ? 'Gdzie ma siedzibę wojewoda województwa ' + gen(name) + '?' : 'Które miasto jest stolicą województwa ' + gen(name) + '?',
      answers: o2, correct: o2.indexOf(seat),
      fact: sejmik ? 'Sejmik województwa i marszałek mają siedzibę w mieście ' + sejmik + '.' : undefined,
      source: SOURCE, verified: VERIFIED
    });
    // 3) odwrotnie (tylko gdy jedna siedziba)
    if (!sejmik) {
      const o3 = shuffle([c].concat(pick3(codes.filter(o => !WOJ[o][2]), c, 'wrev-' + c)), rng(hash('wrev2-' + c)));
      questions.push({
        id: 'pol-wojo-' + id, group: 'woj-' + id, category: 'polska', difficulty: dCap,
        question: 'Stolicą którego województwa jest ' + seat + '?',
        answers: o3.map(o => cap(WOJ[o][0])), correct: o3.indexOf(c),
        source: SOURCE, verified: VERIFIED
      });
    }
  });
  questions.forEach(q => { if (q.fact === undefined) delete q.fact; });
  fs.writeFileSync(path.join(ROOT, 'data', 'questions', 'polska-wojewodztwa.json'), JSON.stringify(questions, null, 2) + '\n');
  console.log('Województwa: ' + questions.length + ' pytań, ' + codes.length + ' map');
}

main().catch(e => { console.error(e); process.exit(1); });
