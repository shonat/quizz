#!/usr/bin/env node
'use strict';
// Generuje pytania o stolice państw (wprost i odwrotnie): data/questions/stolice.json
//   npm run build:capitals
// Źródło nazw stolic i odmiany nazw państw: urzędowy wykaz KSNG z 2023 r. (CAPITALS w countries.js).
// Błędne odpowiedzi to stolice innych państw z tego samego regionu, więc na pewno są błędne.
// Losowanie jest stałe (ziarno), więc ponowne uruchomienie daje ten sam plik.
const fs = require('fs');
const path = require('path');
const { REGIONS, NAME_FIX, CAPITALS, SEATS, rng, hash, shuffle } = require('./countries');

const ROOT = path.join(__dirname, '..');
const VERIFIED = '2026-12-07';
const SOURCE = 'https://www.gov.pl/attachment/b21b1ef9-aa8b-4a4f-bdc1-fbe0f0e1943e';

// Pomijamy (zasady jakości: jedna bezsporna odpowiedź, stałe fakty, bez polityki):
const SKIP = {
  IL: 'stolica nieuznawana przez ONZ (polityka)',
  KI: 'KSNG: publikacje podają różne stolice', MH: 'jw.', TV: 'jw.', PW: 'jw.', NR: 'brak oficjalnej stolicy',
  ID: 'przenoszenie stolicy do Nusantary', GQ: 'przenoszenie stolicy do Ciudad de la Paz',
  // stolica nazywa się tak jak państwo – pytanie byłoby za proste
  VA: '', MC: '', SG: '', SM: '', LU: '', KW: '', DJ: '', MX: '', GT: '', PA: '', AD: ''
};

// Ciekawostki przeniesione z data/questions/swiat.json (źródło ciekawostki w komentarzu)
const FACTS = {
  AU: 'Wybrano ją w 1909 roku jako kompromis między Sydney a Melbourne.', // https://pl.wikipedia.org/wiki/Australijskie_Terytorium_Sto%C5%82eczne
  TR: 'Stolicę przeniesiono ze Stambułu do Ankary w 1923 roku.', // https://pl.wikipedia.org/wiki/Turcja
  NZ: 'Największym miastem kraju jest Auckland.', // https://pl.wikipedia.org/wiki/Nowa_Zelandia
  BR: 'Zbudowano ją od podstaw, stolicą jest od 1960 roku.', // https://pl.wikipedia.org/wiki/Brazylia
  CA: 'Największym miastem Kanady jest Toronto.', // https://pl.wikipedia.org/wiki/Miasta_w_Kanadzie
  IN: 'Wcześniej stolicą Indii Brytyjskich była Kalkuta.', // https://pl.wikipedia.org/wiki/Terytorium_Sto%C5%82eczne_Delhi
  MT: 'Miasto zbudowali joannici po wielkim oblężeniu w 1565 roku.', // https://pl.wikipedia.org/wiki/Pa%C5%84stwo_Malta
};

const EASY = 'PL DE FR IT ES GB PT GR AT CZ HU RU UA NO SE FI DK IE NL BE US JP CN EG IS HR SK LT CH'.split(' ');
const MEDIUM = ('LV EE BY RO BG RS SI AL MK BA ME MD MT CY LI CA BR AR CL PE CO VE CU AU NZ IN KR KP TH VN PH ' +
  'IR IQ SA TR AF PK KE MA ZA ET DZ TN LY NG SN GH KZ MN NP JO LB SY QA AE JM UY EC BO PY CR DO HT GE AM AZ').split(' ');

function main() {
  const countries = require('i18n-iso-countries');
  countries.registerLocale(require('i18n-iso-countries/langs/pl.json'));
  const name = c => NAME_FIX[c] || countries.getName(c, 'pl');
  const regionOf = {};
  Object.keys(REGIONS).forEach(r => REGIONS[r].split(' ').forEach(c => { regionOf[c] = r; }));
  const codes = Object.keys(regionOf).filter(c => SKIP[c] === undefined);
  const questions = codes.map(c => {
    const r = rng(hash('cap-' + c));
    const wrong = shuffle(codes.filter(o => o !== c && regionOf[o] === regionOf[c]), r).slice(0, 3);
    const opts = shuffle([c].concat(wrong), r);
    const q = {
      id: 'sto-' + c.toLowerCase(),
      group: 'stolica-' + c.toLowerCase(),
      category: 'stolice',
      difficulty: EASY.indexOf(c) >= 0 ? 1 : MEDIUM.indexOf(c) >= 0 ? 2 : 3,
      question: 'Jakie miasto jest stolicą ' + CAPITALS[c][1] + '?',
      answers: opts.map(o => CAPITALS[o][0]),
      correct: opts.indexOf(c),
      source: SOURCE,
      verified: VERIFIED
    };
    if (SEATS[c] || FACTS[c]) q.fact = SEATS[c] || FACTS[c];
    return q;
  });
  // odwrotnie: „Stolicą którego państwa jest Wilno?” (ta sama grupa, więc nie razem z pytaniem wprost)
  codes.forEach(c => {
    const r = rng(hash('rcap-' + c));
    const wrong = shuffle(codes.filter(o => o !== c && regionOf[o] === regionOf[c]), r).slice(0, 3);
    const opts = shuffle([c].concat(wrong), r);
    const q = {
      id: 'sto-o-' + c.toLowerCase(),
      group: 'stolica-' + c.toLowerCase(),
      category: 'stolice',
      difficulty: EASY.indexOf(c) >= 0 ? 1 : MEDIUM.indexOf(c) >= 0 ? 2 : 3,
      question: 'Stolicą którego państwa jest ' + CAPITALS[c][0] + '?',
      answers: opts.map(name),
      correct: opts.indexOf(c),
      source: SOURCE,
      verified: VERIFIED
    };
    if (SEATS[c] || FACTS[c]) q.fact = SEATS[c] || FACTS[c];
    questions.push(q);
  });
  fs.writeFileSync(path.join(ROOT, 'data', 'questions', 'stolice.json'), JSON.stringify(questions, null, 2) + '\n');
  console.log('Stolice: ' + questions.length + ' (pominięte: ' + Object.keys(SKIP).length + ')');
}

main();
