#!/usr/bin/env node
// Udawany Piper do testów: czyta tekst ze stdin i zapisuje cichy WAV (10 ms na znak).
'use strict';
const fs = require('fs');
const args = process.argv.slice(2);
const out = args[args.indexOf('--output_file') + 1];
let text = '';
process.stdin.on('data', d => { text += d; });
process.stdin.on('end', () => {
  if (text.indexOf('BŁĄD') >= 0) { process.stderr.write('symulowany błąd'); process.exit(1); }
  const perChar = (parseInt(process.env.FAKE_PIPER_MS, 10) || 10) / 1000;
  const rate = 16000, samples = Math.round(rate * perChar * text.trim().length);
  const data = Buffer.alloc(samples * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(out, Buffer.concat([h, data]));
});
