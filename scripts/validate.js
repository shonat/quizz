#!/usr/bin/env node
'use strict';
// npm run validate [plik.json ...] – bez argumentów sprawdza data/questions/*.json (+ data/custom.json)
const fs = require('fs');
const path = require('path');
const { validate, readFiles } = require('../src/validate');
const { CATEGORIES } = require('../src/categories');

const root = path.join(__dirname, '..');
let files = process.argv.slice(2);
if (!files.length) {
  const dir = path.join(root, 'data', 'questions');
  files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => path.join(dir, f));
  const custom = path.join(root, 'data', 'custom.json');
  if (fs.existsSync(custom)) files.push(custom);
}
const { items, errors: readErr } = readFiles(files);
const res = validate(items);
const errors = readErr.concat(res.errors);

console.log('Pliki: ' + files.map(f => path.basename(f)).join(', '));
console.log('Pytań: ' + items.length + '\n');
console.log('Kategoria            razem  łatwe średnie trudne');
CATEGORIES.forEach(c => {
  const s = res.stats[c.id];
  if (!s) return;
  const pct = k => Math.round(100 * s[k] / s.total) + '%';
  console.log((c.icon + ' ' + c.name).padEnd(22) + String(s.total).padStart(5) + '  ' +
    pct('d1').padStart(5) + ' ' + pct('d2').padStart(7) + ' ' + pct('d3').padStart(6));
});
const pos = [0, 0, 0, 0];
items.forEach(({ q }) => { if (q && q.correct >= 0 && q.correct < 4) pos[q.correct]++; });
console.log('\nPoprawna odpowiedź jako A/B/C/D: ' + pos.join(' / ') + ' (w grze i tak są mieszane)');

if (res.warnings.length) {
  console.log('\nUwagi (' + res.warnings.length + '):');
  res.warnings.forEach(w => console.log('  ⚠ ' + w));
}
if (errors.length) {
  console.log('\nBŁĘDY (' + errors.length + '):');
  errors.forEach(e => console.log('  ✗ ' + e));
  process.exit(1);
}
console.log('\n✔ Wszystko w porządku.');
