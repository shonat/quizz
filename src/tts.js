'use strict';
// Lektor: zamiana tekstu na mowę przez Piper (https://github.com/rhasspy/piper), działający na serwerze.
// Każdy tekst generujemy raz: plik data/tts/<hash>.wav, nazwa zależy od głosu i treści.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');

function findModel() {
  if (process.env.PIPER_MODEL) return process.env.PIPER_MODEL;
  const dir = path.join(ROOT, 'vendor', 'voices');
  if (!fs.existsSync(dir)) return '';
  const f = fs.readdirSync(dir).filter(x => x.endsWith('.onnx')).sort()[0];
  return f ? path.join(dir, f) : '';
}

/** Czas trwania pliku WAV (ms) na podstawie nagłówka. */
function wavDurationMs(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF') return 0;
  let pos = 12, byteRate = 0;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    if (id === 'fmt ') byteRate = buf.readUInt32LE(pos + 16);
    if (id === 'data') {
      const dataSize = Math.min(size, buf.length - pos - 8);
      return byteRate ? Math.round(dataSize / byteRate * 1000) : 0;
    }
    pos += 8 + size + (size % 2);
  }
  return 0;
}

/** Tekst dla lektora: bez cudzysłowów drukarskich i podwójnych spacji. */
function speakable(text) {
  return String(text || '').replace(/[„”"«»]/g, '').replace(/\s+/g, ' ').trim();
}

class Tts {
  constructor(opts) {
    opts = opts || {};
    this.bin = opts.bin || process.env.PIPER_BIN || path.join(ROOT, 'vendor', 'piper', 'piper');
    this.model = opts.model !== undefined ? opts.model : findModel();
    this.dir = opts.dir || path.join(ROOT, 'data', 'tts');
    this.timeoutMs = opts.timeoutMs || 30000;
    this.cache = new Map();     // key → { url, durationMs }
    this.pending = new Map();   // key → Promise
    this.jobs = [];             // kolejka: { text, key, resolve, urgent }
    this.busy = false;
    this.available = !!(this.model && fs.existsSync(this.bin) && fs.existsSync(this.model));
    if (this.available) fs.mkdirSync(this.dir, { recursive: true });
  }

  key(text) {
    return crypto.createHash('sha1').update(path.basename(this.model) + '|' + speakable(text)).digest('hex').slice(0, 20);
  }

  /** Gotowe nagranie albo null (bez generowania). */
  get(text) {
    if (!this.available || !speakable(text)) return null;
    const k = this.key(text);
    if (this.cache.has(k)) return this.cache.get(k);
    const file = path.join(this.dir, k + '.wav');
    if (fs.existsSync(file)) {
      const durationMs = wavDurationMs(file);
      if (durationMs > 0) {
        const v = { url: '/tts/' + k + '.wav', durationMs };
        this.cache.set(k, v);
        return v;
      }
    }
    return null;
  }

  /**
   * Nagranie (generuje, jeśli trzeba). Zwraca null, gdy się nie da. Jedno generowanie naraz.
   * urgent = na początek kolejki (np. komentarz potrzebny teraz, pytanie, które zaraz padnie).
   */
  request(text, urgent) {
    if (!this.available || !speakable(text)) return Promise.resolve(null);
    const ready = this.get(text);
    if (ready) return Promise.resolve(ready);
    const k = this.key(text);
    if (this.pending.has(k)) {
      if (urgent) this.bump(k);
      return this.pending.get(k);
    }
    const p = new Promise(resolve => {
      const job = { text, key: k, resolve };
      if (urgent) this.jobs.unshift(job); else this.jobs.push(job);
    }).then(v => { this.pending.delete(k); return v; });
    this.pending.set(k, p);
    this.pump();
    return p;
  }

  bump(k) {
    const i = this.jobs.findIndex(j => j.key === k);
    if (i > 0) this.jobs.unshift(this.jobs.splice(i, 1)[0]);
  }

  pump() {
    if (this.busy || !this.jobs.length) return;
    const job = this.jobs.shift();
    this.busy = true;
    this.generate(job.text, job.key).catch(err => {
      console.error('Lektor: nie udało się wygenerować:', err.message);
      return null;
    }).then(v => {
      this.busy = false;
      job.resolve(v);
      this.pump();
    });
  }

  prefetch(texts) { (texts || []).forEach(t => { this.request(t); }); }

  generate(text, k) {
    const ready = this.get(text);
    if (ready) return Promise.resolve(ready);
    const file = path.join(this.dir, k + '.wav');
    const tmp = file + '.tmp.wav';
    return new Promise((resolve, reject) => {
      const proc = spawn(this.bin, ['--model', this.model, '--output_file', tmp], { stdio: ['pipe', 'ignore', 'pipe'] });
      let err = '';
      const timer = setTimeout(() => { proc.kill('SIGKILL'); }, this.timeoutMs);
      proc.stderr.on('data', d => { err = (err + d).slice(-500); });
      proc.on('error', e => { clearTimeout(timer); reject(e); });
      proc.on('close', code => {
        clearTimeout(timer);
        if (code !== 0 || !fs.existsSync(tmp)) return reject(new Error('piper zakończył się kodem ' + code + ': ' + err.trim()));
        fs.renameSync(tmp, file);
        const v = this.get(text);
        if (!v) return reject(new Error('pusty plik'));
        resolve(v);
      });
      proc.stdin.end(speakable(text) + '\n');
    });
  }
}

module.exports = { Tts, wavDurationMs, speakable };
