'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Tts, speakable } = require('../src/tts');
const { Game } = require('../src/game');
const { Room } = require('../src/rooms');
const { QuestionBank } = require('../src/questions');

function makeTts() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-'));
  const model = path.join(dir, 'glos.onnx');
  fs.writeFileSync(model, 'x');
  return new Tts({ bin: path.join(__dirname, 'fake-piper.js'), model, dir: path.join(dir, 'out') });
}
const wait = ms => new Promise(r => setTimeout(r, ms));

test('lektor: generuje raz, zna czas trwania, obsługuje błąd', async () => {
  const tts = makeTts();
  assert.ok(tts.available);
  assert.strictEqual(tts.get('Ala ma kota'), null);
  const [a, b] = await Promise.all([tts.request('Ala ma kota'), tts.request('Ala ma kota')]);
  assert.strictEqual(a.url, b.url);
  assert.strictEqual(a.durationMs, 110);           // 11 znaków × 10 ms
  assert.deepStrictEqual(tts.get('Ala ma kota'), a);
  assert.strictEqual(await tts.request('BŁĄD'), null);
  assert.strictEqual(speakable(' „Szczęki”  z  1975 '), 'Szczęki z 1975');
  assert.strictEqual(new Tts({ bin: '/nie/ma', model: '' }).available, false);
});

test('gra z lektorem: najpierw czytanie, potem odpowiedzi i czas', async () => {
  const tts = makeTts();
  const room = new Room('TEST');
  room.addPlayer({ name: 'A', socketId: 's' });
  const qs = [];
  for (let i = 0; i < 8; i++) qs.push({ id: 'q' + i, category: 'sport', question: 'Pytanie numer ' + i + '?', answers: ['a', 'b', 'c', 'd'], correct: 0 });
  const game = new Game(room, {
    bank: new QuestionBank(qs), voice: tts, hostLines: { solo_correct: ['Dobrze!'], solo_wrong: ['Źle!'] },
    timing: { introMs: 200, limitScale: 0.05, readPadMs: 20, allAnsweredDelayMs: 5 }
  });
  game.start({ length: 'short' });
  await wait(300);                                  // intro minęło, nagrania gotowe
  assert.strictEqual(game.phase, 'question');
  let st = game.publicState().question;
  assert.ok(st.reading, 'najpierw czytanie');
  assert.ok(st.readUrl);
  assert.strictEqual(st.answers, null, 'odpowiedzi ukryte w trakcie czytania');
  assert.ok(game.answer(room.players[0].id, 0).error, 'w trakcie czytania nie można odpowiadać');
  await wait(250);                                  // ~170 ms nagrania + 20 ms
  st = game.publicState().question;
  assert.strictEqual(st.reading, false);
  assert.strictEqual(st.answers.length, 4);
  assert.ok(game.answer(room.players[0].id, game.current.correct).ok);
  await wait(30);
  assert.strictEqual(game.phase, 'reveal');
  await wait(100);
  assert.ok(game.publicState().question.commentUrl, 'komentarz prowadzącego też jest czytany');

  // wyłączony lektor: bez czytania
  const g2 = new Game(room, { bank: new QuestionBank(qs), voice: tts, timing: { introMs: 5, limitScale: 0.05 } });
  g2.start({ length: 'short', voice: false });
  g2.next();
  assert.strictEqual(g2.publicState().question.reading, false);
  g2.stop(); game.stop();
});

test('lektor: pilne nagranie wskakuje na początek kolejki', async () => {
  const tts = makeTts();
  const order = [];
  const orig = tts.generate.bind(tts);
  tts.generate = (text, k) => { order.push(text); return orig(text, k); };
  const all = ['jeden', 'dwa', 'trzy', 'cztery'].map(t => tts.request(t));
  all.push(tts.request('pilne', true));
  await Promise.all(all);
  assert.strictEqual(order[0], 'jeden', 'pierwsze już się generowało');
  assert.strictEqual(order[1], 'pilne');
});
