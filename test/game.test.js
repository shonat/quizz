'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { QuestionBank } = require('../src/questions');
const { Game, ROUND_TYPES } = require('../src/game');
const { Room } = require('../src/rooms');

function bankOf(n, cats) {
  const qs = [];
  for (let i = 0; i < n; i++) {
    qs.push({ id: 'q' + i, category: cats[i % cats.length], question: 'Pytanie ' + i, answers: ['a', 'b', 'c', 'd'], correct: i % 4 });
  }
  return new QuestionBank(qs);
}
const wait = ms => new Promise(r => setTimeout(r, ms));

function setup(nPlayers, timing) {
  const room = new Room('TEST');
  for (let i = 0; i < nPlayers; i++) room.addPlayer({ name: 'P' + i, socketId: 's' + i });
  const changes = [];
  const game = new Game(room, {
    bank: bankOf(30, ['muzyka', 'sport', 'film']),
    hostLines: { none: ['nikt'], all: ['wszyscy'], some: ['część'], fast: ['{name} {time}'], leader: ['{name} lider'], lonely: ['{name} sam'], solo_correct: ['ok'], solo_wrong: ['źle'] },
    timing: Object.assign({ introMs: 20, limitScale: 0.01, allAnsweredDelayMs: 5 }, timing || {}),
    onChange: () => changes.push(game.phase),
    rng: Math.random
  });
  room.game = game;
  return { room, game, changes };
}

test('punktacja rund', () => {
  assert.strictEqual(ROUND_TYPES.warmup.score(true, 5000, 20000), 500);
  assert.strictEqual(ROUND_TYPES.warmup.score(false, 100, 20000), 0);
  assert.strictEqual(ROUND_TYPES.fastest.score(true, 0, 15000), 1000);
  assert.strictEqual(ROUND_TYPES.fastest.score(true, 15000, 15000), 200);
  assert.strictEqual(ROUND_TYPES.fastest.score(true, 7500, 15000), 600);
  assert.strictEqual(ROUND_TYPES.fastest.score(false, 0, 15000), 0);
});

test('bank: losowanie z kategorii, bez powtórek i z przeplataniem', () => {
  const bank = bankOf(30, ['muzyka', 'sport', 'film']);
  const a = bank.pick(10, ['muzyka', 'sport']);
  assert.strictEqual(a.length, 10);
  assert.ok(a.every(q => q.category !== 'film'));
  for (let i = 1; i < a.length; i++) assert.notStrictEqual(a[i].category, a[i - 1].category);
  const b = bank.pick(10, ['muzyka', 'sport']);
  const ids = new Set(a.map(q => q.id));
  assert.ok(b.every(q => !ids.has(q.id)), 'druga gra bez powtórek, póki są świeże pytania');
  assert.deepStrictEqual(bank.categories().map(c => c.id).sort(), ['film', 'muzyka', 'sport']);
});

test('pełna gra: intro → pytania → odsłonięcie → ranking → finał', async () => {
  const { room, game } = setup(2);
  assert.ok(game.start({ length: 'short', categories: [] }).ok);
  assert.strictEqual(game.phase, 'intro');
  assert.strictEqual(game.rounds.length, 2);
  assert.strictEqual(game.rounds[0].questions.length, 4);
  await wait(40);
  assert.strictEqual(game.phase, 'question');

  // stan publiczny nie zdradza poprawnej odpowiedzi
  const pub = game.publicState();
  assert.strictEqual(pub.question.correct, undefined);
  assert.strictEqual(pub.question.answers.length, 4);

  const [p0, p1] = room.players;
  const correct = game.current.correct;
  assert.ok(game.answer(p0.id, correct).ok);
  assert.ok(game.answer(p0.id, correct).error, 'drugi raz nie można');
  assert.ok(game.answer(p1.id, (correct + 1) % 4).ok);
  await wait(30);
  assert.strictEqual(game.phase, 'reveal', 'wszyscy odpowiedzieli → odsłonięcie');
  const rev = game.publicState().question;
  assert.strictEqual(rev.correct, correct);
  assert.strictEqual(p0.score, 500);
  assert.strictEqual(p1.score, 0);
  assert.ok(rev.comment);

  // reszta rundy 1 bez odpowiedzi (czas mija)
  for (let i = 1; i < 4; i++) {
    assert.ok(game.next());
    assert.strictEqual(game.phase, 'question');
    game.reveal();
  }
  assert.ok(game.next());
  assert.strictEqual(game.phase, 'ranking');
  assert.ok(game.next());
  assert.strictEqual(game.phase, 'intro');
  assert.strictEqual(game.publicState().round.type, 'fastest');
  game.next();
  // runda 2: szybka odpowiedź daje blisko 1000
  game.answer(p1.id, game.current.correct);
  game.reveal();
  assert.ok(p1.score > 900, 'szybka odpowiedź ~1000 pkt, jest ' + p1.score);
  for (let i = 1; i < 4; i++) { game.next(); game.reveal(); }
  game.next();
  assert.strictEqual(game.phase, 'ranking');
  assert.ok(game.publicState().isLastRound);
  game.next();
  assert.strictEqual(game.phase, 'final');
  assert.ok(Array.isArray(game.publicState().awards));
});

test('czas mija bez odpowiedzi i pauza wstrzymuje zegar', async () => {
  const { game } = setup(1, { limitScale: 0.005 });   // 100 ms na pytanie
  game.start({ length: 'short' });
  game.next(); // pomiń intro
  assert.strictEqual(game.phase, 'question');
  assert.ok(game.togglePause());
  await wait(150);
  assert.strictEqual(game.phase, 'question', 'w pauzie czas stoi');
  assert.ok(game.answer(game.room.players[0].id, 0).error, 'w pauzie nie można odpowiadać');
  game.togglePause();
  await wait(700);
  assert.strictEqual(game.phase, 'reveal');
});

test('rozłączony gracz nie blokuje odsłonięcia', async () => {
  const { room, game } = setup(2);
  game.start({ length: 'short' });
  game.next();
  room.players[1].connected = false;
  game.playersChanged();
  game.answer(room.players[0].id, 0);
  await wait(30);
  assert.strictEqual(game.phase, 'reveal');
});

test('brak pytań w kategorii', () => {
  const { game } = setup(1);
  assert.ok(game.start({ categories: ['tech'] }).error);
});

test('polska odmiana liczebników', () => {
  const { plural } = require('../src/game');
  assert.strictEqual(plural(1, 'pudło', 'pudła', 'pudeł'), '1 pudło');
  assert.strictEqual(plural(3, 'pudło', 'pudła', 'pudeł'), '3 pudła');
  assert.strictEqual(plural(5, 'pudło', 'pudła', 'pudeł'), '5 pudeł');
  assert.strictEqual(plural(12, 'pudło', 'pudła', 'pudeł'), '12 pudeł');
  assert.strictEqual(plural(22, 'pudło', 'pudła', 'pudeł'), '22 pudła');
});
