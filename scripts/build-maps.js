#!/usr/bin/env node
'use strict';
// Generuje pytania „Jakie państwo zaznaczono na mapie?”: data/questions/mapy.json, public/img/mapy/<kod>.svg
//   npm run build:maps
// Mapa: okolica państwa w rzucie azymutalnym, tło to sam ląd bez granic (żeby nie rysować spornych linii),
// zaznaczone jest tylko pytane państwo; małe państwa i wyspy dostają żółte kółko.
// Dane: Natural Earth przez world-atlas (domena publiczna). Pomijamy państwa ze spornymi granicami.
// Te pytania mają noUncover: nie trafiają do rundy „Odsłanianie”.
const fs = require('fs');
const path = require('path');
const { REGIONS, NAME_FIX, EASY, MEDIUM, rng, hash, shuffle } = require('./countries');

const ROOT = path.join(__dirname, '..');
const VERIFIED = '2026-12-07';
const NE_SOURCE = 'https://www.naturalearthdata.com/downloads/50m-cultural-vectors/';

// sporne granice lub terytoria (zasada „bez polityki”) – bez mapy
const SKIP = ('IL MA IN PK CN RU UA GE AZ AM MD RS CY SD SS SO GY VE BZ GT JP AR KG TJ AF EG KE ET ER ' +
  'KP KR TH KH BT NP').split(' ')
  // wyspy na otwartym oceanie: na mapie nie widać żadnego lądu do orientacji
  .concat('KI MH FM NR PW TO WS SC'.split(' '));

const W = 800, H = 600;

async function main() {
  const d3 = await import('d3-geo');
  const { optimize } = await import('svgo');
  const topo = require('topojson-client');
  const countries = require('i18n-iso-countries');
  countries.registerLocale(require('i18n-iso-countries/langs/pl.json'));
  const name = c => NAME_FIX[c] || countries.getName(c, 'pl');
  const w50 = require('world-atlas/countries-50m.json');
  const w110 = require('world-atlas/land-110m.json');
  const land50 = topo.feature(w50, w50.objects.land);
  const land110 = topo.feature(w110, w110.objects.land);
  const feats = topo.feature(w50, w50.objects.countries).features;

  const regionOf = {};
  Object.keys(REGIONS).forEach(r => REGIONS[r].split(' ').forEach(c => { regionOf[c] = r; }));
  const codes = Object.keys(regionOf).filter(c => SKIP.indexOf(c) < 0);
  const shape = {};
  Object.keys(regionOf).forEach(c => {
    const num = countries.alpha2ToNumeric(c);
    const f = feats.filter(x => String(x.id).padStart(3, '0') === num)[0];
    if (f) shape[c] = f;
  });
  const missing = codes.filter(c => !shape[c]);
  const have = codes.filter(c => shape[c]);

  // środek i „promień” państwa liczone z największego wielokąta (bez dalekich terytoriów)
  function core(f) {
    const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)
      .map(p => ({ type: 'Polygon', coordinates: p })).sort((a, b) => d3.geoArea(b) - d3.geoArea(a));
    const main = polys[0];
    const ctr = d3.geoCentroid(main);
    let r = 0;
    main.coordinates[0].forEach(pt => { r = Math.max(r, d3.geoDistance(ctr, pt)); });
    return { ctr, r: r * 180 / Math.PI };
  }
  const info = {};
  Object.keys(shape).forEach(c => { info[c] = core(shape[c]); });

  const dir = path.join(ROOT, 'public', 'img', 'mapy');
  fs.mkdirSync(dir, { recursive: true });
  const questions = [];
  have.forEach(c => {
    const { ctr, r } = info[c];
    const R = Math.max(14, r * 3.2);                      // widoczny promień w stopniach
    const view = d3.geoCircle().center(ctr).radius(R)();
    const proj = d3.geoAzimuthalEqualArea().rotate([-ctr[0], -ctr[1]]).fitExtent([[0, 0], [W, H]], view)
      .clipAngle(Math.min(170, R * 2.2)).clipExtent([[0, 0], [W, H]]);
    const p = d3.geoPath(proj).digits(R > 25 ? 0 : 1);
    const land = p(R > 25 ? land110 : land50) || '';
    const me = p(shape[c]) || '';
    const [x, y] = proj(ctr);
    const area = d3.geoPath(proj).area(shape[c]);
    const ring = area < 900 ? '<circle cx="' + x.toFixed(0) + '" cy="' + y.toFixed(0) + '" r="30" fill="none" stroke="#ffd600" stroke-width="5"/>' : '';
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '">' +
      '<rect width="' + W + '" height="' + H + '" fill="#1b1d5c"/>' +
      '<path d="' + land + '" fill="#3a3d9c" stroke="#5a5dc0" stroke-width="1"/>' +
      '<path d="' + me + '" fill="#ffd600" stroke="#fff3a0" stroke-width="2" stroke-linejoin="round"/>' + ring + '</svg>';
    fs.writeFileSync(path.join(dir, c.toLowerCase() + '.svg'), optimize(svg, { floatPrecision: R > 25 ? 0 : 1 }).data);

    // błędne odpowiedzi: najbliższe państwa (podchwytliwe), także te pominięte przy mapach
    const near = Object.keys(info).filter(o => o !== c && o !== 'IL')
      .sort((a, b) => d3.geoDistance(ctr, info[a].ctr) - d3.geoDistance(ctr, info[b].ctr)).slice(0, 5);
    const r1 = rng(hash('map-' + c));
    const opts = shuffle([c].concat(shuffle(near, r1).slice(0, 3)), r1);
    questions.push({
      id: 'map-' + c.toLowerCase(),
      category: 'mapy',
      difficulty: EASY.indexOf(c) >= 0 ? 1 : MEDIUM.indexOf(c) >= 0 ? 2 : 3,
      type: 'image',
      noUncover: true,
      image: 'mapy/' + c.toLowerCase() + '.svg',
      question: 'Jakie państwo zaznaczono na mapie?',
      answers: opts.map(name),
      correct: opts.indexOf(c),
      credit: 'Mapa: Natural Earth (domena publiczna)',
      source: NE_SOURCE,
      verified: VERIFIED
    });
  });
  fs.writeFileSync(path.join(ROOT, 'data', 'questions', 'mapy.json'), JSON.stringify(questions, null, 2) + '\n');
  console.log('Mapy: ' + questions.length + ' (pominięte sporne: ' + SKIP.length + ', brak kształtu: ' + missing.join(' ') + ')');
}

main().catch(e => { console.error(e); process.exit(1); });
