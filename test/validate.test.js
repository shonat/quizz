'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { validate } = require('../src/validate');

const ok = {
  id: 'ogo-9001', category: 'ogolna', difficulty: 1, question: 'Ile nóg ma pająk?',
  answers: ['6', '8', '10', '12'], correct: 1, source: 'https://example.com/a', verified: '2026-12-06'
};
const run = qs => validate(qs.map(q => ({ file: 'x.json', q })));

test('poprawne pytanie przechodzi', () => {
  const r = run([ok]);
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(r.stats.ogolna.total, 1);
});

test('walidator łapie błędy', () => {
  const bad = [
    ok,
    Object.assign({}, ok, { id: 'ogo-9002', answers: ['a', 'b', 'c'] }),
    Object.assign({}, ok, { id: 'ogo-9003', correct: 4, question: 'Inne pytanie o coś?' }),
    Object.assign({}, ok, { id: 'ogo-9004', source: '', question: 'Jeszcze inne pytanie?' }),
    Object.assign({}, ok, { id: 'pol-9005', question: 'Zły prefiks pytania?' }),
    Object.assign({}, ok, { id: 'ogo-9006', answers: ['6', '8', '8 ', '12'], question: 'Powtórka odpowiedzi?' }),
    Object.assign({}, ok, { id: 'ogo-9007', image: 'nie/ma.svg', question: 'Obrazek bez pliku?' }),
    Object.assign({}, ok, { id: 'ogo-9008' }),   // duplikat treści
    Object.assign({}, ok, { id: 'ogo-9008', question: 'Duplikat id?' })
  ];
  const e = run(bad).errors.join('\n');
  ['4 odpowiedzi', 'correct', 'źródła', 'ogo-', 'powtarzają', 'credit', 'duplikat pytania', 'powtórzone id']
    .forEach(m => assert.ok(e.indexOf(m) >= 0, 'brak błędu: ' + m + '\n' + e));
});
