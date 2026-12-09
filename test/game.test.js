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
    hostLines: { final_out: ['{name} odpada'], final_winner: ['{name} wygrywa'], final_nobody: ['nikt'], risk_allin_win: ['va banque {name}'], risk_allin_lose: ['pudło va banque {name} {points}'], bomb_pass: ['{name}→{target}'], bomb_pass_auto: ['auto→{target}'], bomb_choose: ['{name} wybiera'], bomb_keep: ['{name} trzyma'], bomb_boom: ['bum {name} {points}'], bomb_end: ['koniec {name}'], steal_wait: ['{thief} kradnie'], steal: ['{thief} okrada {victim} na {points}'], steal_auto: ['auto {victim}'], steal_nobody: ['{thief} pusto'], none: ['nikt'], all: ['wszyscy'], some: ['część'], fast: ['{name} {time}'], leader: ['{name} lider'], lonely: ['{name} sam'], solo_correct: ['ok'], solo_wrong: ['źle'] },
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

test('bank: pytania z tej samej grupy (flaga w obie strony) nie trafiają do jednej gry', () => {
  const qs = [];
  for (let i = 0; i < 10; i++) {
    qs.push({ id: 'a' + i, group: 'g' + i, category: 'flagi', question: 'A' + i, answers: ['a', 'b', 'c', 'd'], correct: 0 });
    qs.push({ id: 'b' + i, group: 'g' + i, category: 'flagi', question: 'B' + i, answers: ['a', 'b', 'c', 'd'], correct: 0 });
  }
  const out = new QuestionBank(qs).pick(20, []);
  assert.strictEqual(out.length, 10);
  assert.strictEqual(new Set(out.map(q => q.group)).size, 10);
});

test('odpowiedzi-obrazki: nazwy ukryte do odsłonięcia', async () => {
  const { room, game } = setup(1);
  game.bank = new QuestionBank([{ id: 'fla-o-cl', category: 'flagi', question: 'Wskaż flagę: Chile', answers: ['Chile', 'Peru', 'Kuba', 'Haiti'],
    answerImages: ['flags/cl.svg', 'flags/pe.svg', 'flags/cu.svg', 'flags/ht.svg'], correct: 0 }]);
  assert.ok(game.start({ length: 'short', categories: [] }).ok);
  for (let i = 0; i < 50 && game.phase !== 'question'; i++) await wait(10);
  let q = game.publicState().question;
  assert.deepStrictEqual(q.answers, ['', '', '', '']);
  assert.strictEqual(q.answerImages.length, 4);
  game.answer(room.players[0].id, 0);
  for (let i = 0; i < 50 && game.phase !== 'reveal'; i++) await wait(10);
  q = game.publicState().question;
  assert.ok(q.answers.indexOf('Chile') >= 0);
  assert.strictEqual(q.answerImages[q.answers.indexOf('Chile')], 'flags/cl.svg');
  game.stop && game.stop();
});

test('pełna gra: intro → pytania → odsłonięcie → ranking → finał', async () => {
  const { room, game } = setup(2);
  assert.ok(game.start({ length: 'short', categories: [] }).ok);
  assert.strictEqual(game.phase, 'intro');
  assert.deepStrictEqual(game.rounds.map(r => r.type), ['warmup', 'fastest', 'steal', 'bomb', 'risk', 'final']);
  assert.strictEqual(game.rounds[0].questions.length, 3);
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
  for (let i = 1; i < 3; i++) {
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
  for (let i = 1; i < 3; i++) { game.next(); game.reveal(); }
  game.next();
  assert.strictEqual(game.phase, 'ranking');
  assert.ok(!game.publicState().isLastRound);
  // rundy 3–6 bez odpowiedzi
  for (const type of ['steal', 'bomb', 'risk', 'final']) {
    game.next(); assert.strictEqual(game.publicState().round.type, type);
    game.next();
    for (let i = 0; i < 3; i++) {
      if (game.phase === 'bet') game.next();
      game.reveal(); game.next();
    }
    assert.strictEqual(game.phase, 'ranking');
  }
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

test('solo: podsumowanie zamiast tytułów', () => {
  const { room, game } = setup(1);
  game.start({ length: 'short' });
  game.next();
  game.answer(room.players[0].id, game.current.correct);
  game.reveal();
  game.finish();
  const aw = game.publicState().awards;
  assert.deepStrictEqual(aw.map(a => a.title), ['Trafienia', 'Najszybsza dobra odpowiedź']);
  assert.strictEqual(aw[0].detail, '1 z 1');
});

test('solo: bez rundy złodzieja', () => {
  const { game } = setup(1);
  game.start({ length: 'short' });
  assert.deepStrictEqual(game.rounds.map(r => r.type), ['warmup', 'fastest', 'risk', 'final']);
  assert.deepStrictEqual(require('../src/game').planFor(1), ['warmup', 'fastest', 'uncover', 'risk', 'final']);
});

test('odsłanianie: tylko pytania z obrazkiem, bez nich runda odpada', () => {
  const { game } = setup(2);
  const qs = [];
  for (let i = 0; i < 40; i++) qs.push({ id: 'q' + i, category: 'muzyka', question: 'P' + i, answers: ['a', 'b', 'c', 'd'], correct: 0 });
  for (let i = 0; i < 6; i++) {
    qs.push({ id: 'f' + i, group: 'g' + i, category: 'flagi', image: 'flags/x' + i + '.svg', question: 'Flaga ' + i, answers: ['a', 'b', 'c', 'd'], correct: 0 });
    qs.push({ id: 'o' + i, group: 'g' + i, category: 'flagi', answerImages: ['a', 'b', 'c', 'd'], question: 'Wskaż ' + i, answers: ['a', 'b', 'c', 'd'], correct: 0 });
  }
  game.bank = new QuestionBank(qs);
  game.start({ length: 'short', uncover: true, categories: [] });
  const types = game.rounds.map(r => r.type);
  assert.deepStrictEqual(types, ['warmup', 'fastest', 'uncover', 'steal', 'bomb', 'risk', 'final']);
  const unc = game.rounds[2].questions;
  assert.strictEqual(unc.length, 3);
  assert.ok(unc.every(q => q.image && !q.answerImages));
  const groups = new Set(unc.map(q => q.group));
  const rest = [].concat.apply([], game.rounds.filter(r => r.type !== 'uncover').map(r => r.questions));
  assert.ok(rest.every(q => !groups.has(q.group)), 'ta sama flaga nie wraca w innej rundzie');
  game.stop();
  game.start({ length: 'short', uncover: true, categories: ['muzyka'] });
  assert.ok(game.rounds.every(r => r.type !== 'uncover'));
  game.stop();
  game.start({ length: 'short', categories: [] });
  assert.ok(game.rounds.every(r => r.type !== 'uncover'), 'bez opcji hosta nie ma Odsłaniania');
  game.stop();
});

test('odsłanianie: pytania z noUncover (mapy) nie są zakrywane', () => {
  const { isUncoverable } = require('../src/questions');
  assert.ok(isUncoverable({ image: 'flags/cl.svg' }));
  assert.ok(!isUncoverable({ image: 'mapy/pl.svg', noUncover: true }));
  const bank = new QuestionBank([{ id: 'm1', category: 'mapy', image: 'mapy/pl.svg', noUncover: true, question: 'M?', answers: ['a', 'b', 'c', 'd'], correct: 0 }]);
  assert.strictEqual(bank.categories()[0].images, 0);
});

test('odsłanianie: kafelki w stanie pytania', async () => {
  const { game } = setup(1);
  game.bank = new QuestionBank([{ id: 'f1', category: 'flagi', image: 'flags/cl.svg', question: 'Flaga?', answers: ['a', 'b', 'c', 'd'], correct: 0 }]);
  game.start({ length: 'short', uncover: true, categories: [] });
  assert.strictEqual(game.round.type, 'uncover');
  for (let i = 0; i < 50 && game.phase !== 'question'; i++) await wait(10);
  const t = game.publicState().question.tiles;
  assert.strictEqual(t.order.length, 12);
  assert.deepStrictEqual(t.order.slice().sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.ok(t.stepMs > 0 && t.stepMs * 12 < game.current.limitMs);
  game.stop();
});

function toRound(game, type, len) {
  game.start({ length: len || 'short' });
  game.roundIdx = game.rounds.findIndex(r => r.type === type);
  game.startRound();
  game.next();
  assert.strictEqual(game.round.type, type);
  assert.strictEqual(game.phase, type === 'risk' ? 'bet' : 'question');
}
const toStealRound = game => toRound(game, 'steal');

test('złodziej: najszybszy z dobrą odpowiedzią wybiera ofiarę', async () => {
  const { room, game } = setup(3, { stealMs: 5000 });
  toStealRound(game);
  const [p0, p1, p2] = room.players;
  p1.score = 300; p2.score = 1200;
  const ok = game.current.correct;
  game.answer(p0.id, ok);
  await wait(5);
  game.answer(p1.id, ok);
  game.answer(p2.id, (ok + 1) % 4);
  game.reveal();
  assert.strictEqual(p0.score, 250);
  const st = game.publicState().question.steal;
  assert.ok(st.pending);
  assert.strictEqual(st.thiefId, p0.id);
  assert.deepStrictEqual(st.options, [p2.id, p1.id], 'ofiary od najbogatszej');
  assert.ok(game.steal(p1.id, p2.id).error, 'kradnie tylko najszybszy');
  assert.ok(game.steal(p0.id, p0.id).error, 'nie można okraść siebie');
  assert.ok(game.steal(p0.id, p1.id).ok);
  assert.strictEqual(p1.score, 50);
  assert.strictEqual(p0.score, 250 + 500);
  const done = game.publicState().question.steal;
  assert.strictEqual(done.pending, false);
  assert.strictEqual(done.amount, 500);
  assert.ok(game.publicState().question.comment.indexOf('okrada') >= 0);
  assert.ok(game.steal(p0.id, p2.id).error, 'drugi raz nie');
  game.finish();
  assert.ok(game.publicState().awards.some(a => a.title === 'Król złodziei'));
});

test('złodziej: kradzież nie schodzi poniżej zera, „Dalej” i czas kradną liderowi', async () => {
  const { room, game } = setup(3, { stealMs: 30 });
  toStealRound(game);
  const [p0, p1, p2] = room.players;
  p1.score = 100; p2.score = 900;
  game.answer(p0.id, game.current.correct);
  game.reveal();
  assert.ok(game.next(), 'Dalej rozstrzyga kradzież');
  assert.strictEqual(game.phase, 'reveal');
  assert.strictEqual(p2.score, 400);
  assert.strictEqual(game.current.steal.auto, true);
  // następne pytanie: kradzież po czasie, ofiara ma mniej niż 500
  p2.score = 0; p1.score = 120;
  game.next();
  game.answer(p0.id, game.current.correct);
  game.reveal();
  await wait(60);
  assert.strictEqual(p1.score, 0);
  assert.strictEqual(game.current.steal.amount, 120);
});

test('złodziej: nikt nie ma punktów albo nikt nie trafił', () => {
  const { room, game } = setup(2);
  toStealRound(game);
  game.answer(room.players[0].id, game.current.correct);
  game.reveal();
  assert.strictEqual(game.current.steal.pending, false);
  assert.strictEqual(game.current.comment, 'P0 pusto');
  game.next();
  game.reveal();
  assert.strictEqual(game.current.steal, undefined);
});

test('bomba: odpowiada tylko trzymający, po dobrej odpowiedzi sam wybiera, komu podać', () => {
  const { room, game } = setup(3, { passMs: 5000 });
  toRound(game, 'bomb', 'long');
  const [p0, p1, p2] = room.players;
  game.bomb.holderId = p0.id;
  game.bomb.fuseMs = 1e9;
  const pub = game.publicState();
  assert.strictEqual(pub.bombHolderId, p0.id);
  assert.ok(JSON.stringify(pub).indexOf('fuse') < 0, 'lont nie wycieka do klientów');
  const ok = game.current.correct;
  assert.ok(game.answer(p1.id, ok).error, 'bez bomby się nie odpowiada');
  assert.ok(game.answer(p0.id, ok).ok);
  assert.ok(game.everyoneAnswered(), 'odpowiedź trzymającego kończy pytanie');
  game.reveal();
  assert.strictEqual(p0.score, 250);
  assert.strictEqual(p1.score, 0);
  let b = game.publicState().question.bomb;
  assert.ok(b.pending);
  assert.deepStrictEqual(b.options.slice().sort(), [p1.id, p2.id].sort());
  assert.ok(b.remainingMs > 0);
  assert.strictEqual(game.current.comment, 'P0 wybiera');
  assert.ok(game.pass(p1.id, p2.id).error, 'podaje tylko trzymający');
  assert.ok(game.pass(p0.id, p0.id).error, 'nie sobie');
  assert.ok(game.pass(p0.id, p2.id).ok);
  b = game.publicState().question.bomb;
  assert.strictEqual(b.passed, true);
  assert.strictEqual(b.pending, false);
  assert.strictEqual(b.holderId, p2.id);
  assert.strictEqual(game.publicState().bombHolderId, p2.id);
  assert.strictEqual(game.current.comment, 'P0→P2');
  assert.ok(game.pass(p0.id, p1.id).error, 'drugi raz nie');
  // trzymający źle → bomba zostaje
  game.next();
  game.answer(p2.id, (game.current.correct + 1) % 4);
  game.reveal();
  assert.strictEqual(game.current.bomb.passed, false);
  assert.strictEqual(game.current.bomb.pending, false);
  assert.strictEqual(game.bomb.holderId, p2.id);
  assert.strictEqual(game.current.comment, 'P2 trzyma');
});

test('bomba: „Dalej” i czas podają bombę losowo', async () => {
  const { room, game } = setup(3, { passMs: 30 });
  toRound(game, 'bomb', 'long');
  const [p0] = room.players;
  game.bomb.holderId = p0.id;
  game.bomb.fuseMs = 1e9;
  game.answer(p0.id, game.current.correct);
  game.reveal();
  assert.ok(game.next(), 'Dalej rozstrzyga podanie');
  assert.strictEqual(game.phase, 'reveal');
  assert.strictEqual(game.current.bomb.auto, true);
  assert.notStrictEqual(game.bomb.holderId, p0.id);
  const h = game.bomb.holderId;
  game.next();
  game.answer(h, game.current.correct);
  game.reveal();
  await wait(60);
  assert.strictEqual(game.current.bomb.pending, false);
  assert.notStrictEqual(game.bomb.holderId, h);
  assert.ok(game.current.comment.indexOf('auto→') === 0);
});

test('bomba: wybuch po lontcie zabiera punkty i daje nową bombę liderowi', async () => {
  const { room, game } = setup(3);
  toRound(game, 'bomb', 'long');
  const [p0, p1, p2] = room.players;
  p0.score = 2000; p1.score = 300; p2.score = 1000;
  game.bomb.holderId = p1.id;
  game.bomb.fuseMs = 20;
  game.armQuestionTimer();
  await wait(60);
  assert.strictEqual(game.phase, 'reveal', 'wybuch kończy pytanie');
  const b = game.current.bomb;
  assert.ok(b.exploded);
  assert.strictEqual(b.victimId, p1.id);
  assert.strictEqual(b.amount, 300, 'nie schodzimy poniżej zera');
  assert.strictEqual(p1.score, 0);
  assert.strictEqual(b.holderId, p0.id, 'nowa bomba u lidera');
  assert.ok(game.current.comment.indexOf('bum') === 0);
  game.finish();
  assert.ok(game.publicState().awards.some(a => a.title === 'Saper amator'));
});

test('bomba: na koniec rundy wybucha u trzymającego (także u tego, komu ją podano)', () => {
  const { room, game } = setup(2, { passMs: 5000 });
  toRound(game, 'bomb');
  game.bomb.fuseMs = 1e9;
  const holder = room.findById(game.bomb.holderId);
  holder.score = 800;
  for (let i = 0; i < 2; i++) { game.reveal(); game.next(); }
  game.reveal();
  let b = game.current.bomb;
  assert.ok(b.exploded && b.roundEnd);
  assert.strictEqual(holder.score, 300);
  assert.strictEqual(game.publicState().bombHolderId, undefined);
  game.next();
  assert.strictEqual(game.phase, 'ranking');
  assert.strictEqual(game.bomb, null);

  // ostatnie pytanie trafione: najpierw podanie, potem wybuch u odbiorcy
  const g2 = setup(2, { passMs: 5000 });
  toRound(g2.game, 'bomb');
  g2.game.bomb.fuseMs = 1e9;
  const [a, z] = g2.room.players;
  g2.game.bomb.holderId = a.id;
  z.score = 700;
  for (let i = 0; i < 2; i++) { g2.game.reveal(); g2.game.next(); }
  g2.game.answer(a.id, g2.game.current.correct);
  g2.game.reveal();
  assert.ok(g2.game.current.bomb.pending && !g2.game.current.bomb.exploded);
  g2.game.pass(a.id, z.id);
  b = g2.game.current.bomb;
  assert.ok(b.passed && b.exploded && b.roundEnd);
  assert.strictEqual(b.victimId, z.id);
  assert.strictEqual(z.score, 200);
  assert.strictEqual(a.score, 250);
});

test('ryzyko: obstawianie przed pytaniem, wygrana i przegrana stawki', async () => {
  const { room, game } = setup(3, { betMs: 5000 });
  toRound(game, 'risk');
  const [p0, p1, p2] = room.players;
  p0.score = 1000; p1.score = 800; p2.score = 400;
  const pub = game.publicState();
  assert.ok(pub.bet && pub.bet.category, 'widać kategorię');
  assert.strictEqual(pub.question, undefined, 'treść pytania jeszcze ukryta');
  assert.ok(game.answer(p0.id, 0).error, 'w obstawianiu nie można odpowiadać');
  assert.ok(game.placeBet(p0.id, 33).error, 'tylko stawki 0/250/500/750/1000');
  assert.ok(game.placeBet(p0.id, 1000).ok);
  assert.ok(game.placeBet(p0.id, 500).error, 'drugi raz nie');
  assert.ok(game.placeBet(p1.id, 500).ok);
  assert.deepStrictEqual(game.publicState().bet.done.sort(), [p0.id, p1.id].sort());
  game.next();   // host zamyka obstawianie (p2 bez wyboru = 0)
  assert.strictEqual(game.phase, 'question');
  const st = game.publicState().question.stakes;
  assert.deepStrictEqual(st[p0.id], { amount: 1000, stake: 1000, allIn: true });
  assert.deepStrictEqual(st[p1.id], { amount: 500, stake: 500, allIn: false });
  assert.deepStrictEqual(st[p2.id], { amount: 0, stake: 0, allIn: false });
  const ok = game.current.correct;
  game.answer(p0.id, ok);
  game.answer(p1.id, (ok + 1) % 4);
  game.reveal();
  assert.strictEqual(p0.score, 2100, 'dobrze: stawka + 100');
  assert.strictEqual(p1.score, 300, 'źle: minus stawka');
  assert.strictEqual(p2.score, 400, '0 i brak odpowiedzi: bez zmian');
});

test('ryzyko: stawka najwyżej 1000 pkt i nie więcej, niż gracz ma', () => {
  const { room, game } = setup(2);
  toRound(game, 'risk');
  const [p0, p1] = room.players;
  p0.score = 5000; p1.score = 800;
  game.placeBet(p0.id, 1000);
  game.placeBet(p1.id, 1000);
  game.closeBets();
  assert.strictEqual(game.current.stakes[p0.id].stake, 1000);
  assert.strictEqual(game.current.stakes[p1.id].stake, 800);
  game.answer(p0.id, game.current.correct);
  game.answer(p1.id, (game.current.correct + 1) % 4);
  game.reveal();
  assert.strictEqual(p0.score, 6100);
  assert.strictEqual(p1.score, 0);
});

test('ryzyko: brak odpowiedzi traci stawkę, wszyscy obstawili = start pytania', async () => {
  const { room, game } = setup(2, { betMs: 5000 });
  toRound(game, 'risk');
  const [p0, p1] = room.players;
  p0.score = 600; p1.score = 200;
  game.placeBet(p0.id, 250);
  game.placeBet(p1.id, 0);
  await wait(30);
  assert.strictEqual(game.phase, 'question', 'wszyscy obstawili → pytanie');
  game.reveal();
  assert.strictEqual(p0.score, 350);
  const r = game.current.results.filter(x => x.playerId === p0.id)[0];
  assert.strictEqual(r.choice, null);
  assert.strictEqual(r.points, -250);
});

test('finał: minimum 500 na start, topnienie do odpowiedzi, bonus za dobrą', async () => {
  const { room, game } = setup(3);
  const [p0, p1, p2] = room.players;
  game.start({ length: 'short' });
  p0.score = 3000; p1.score = 100; p2.score = 2000;
  game.roundIdx = game.rounds.findIndex(r => r.type === 'final');
  game.startRound();
  assert.strictEqual(p1.score, 500, 'kto miał mniej, startuje z 500');
  const m = game.melt;
  assert.ok(m.rate >= 20 && m.bonus === m.rate * 5);
  game.next();
  // symulacja czasu: p0 odpowiada dobrze po 1 s, p2 źle po 2 s, p1 milczy do końca (limit)
  const lim = game.current.limitMs;
  game.current.answers[p0.id] = { choice: game.current.correct, ms: 1000 };
  game.current.answers[p2.id] = { choice: (game.current.correct + 1) % 4, ms: 2000 };
  game.current.startedAt = Date.now() - lim;
  game.reveal();
  assert.strictEqual(p0.score, 3000 - m.rate + m.bonus);
  assert.strictEqual(p2.score, 2000 - 2 * m.rate);
  const expectP1 = 500 - Math.round(lim * m.rate / 1000);
  if (expectP1 <= 0) {
    assert.strictEqual(p1.score, 0);
    assert.ok(game.publicState().melt.out.indexOf(p1.id) >= 0);
  } else assert.strictEqual(p1.score, expectP1);
  const r0 = game.current.results.filter(x => x.playerId === p0.id)[0];
  assert.strictEqual(r0.melted, m.rate);
  assert.strictEqual(r0.bonus, m.bonus);
});

test('finał: wolna dobra odpowiedź nie daje minusa', () => {
  const { room, game } = setup(2);
  const [p0, p1] = room.players;
  game.start({ length: 'short' });
  p0.score = 3000; p1.score = 3000;
  game.roundIdx = game.rounds.findIndex(r => r.type === 'final');
  game.startRound();
  const m = game.melt;
  game.next();
  // dobrze po 8 s (stopiło się więcej niż 5 s bonusu), źle po 8 s
  game.current.answers[p0.id] = { choice: game.current.correct, ms: 8000 };
  game.current.answers[p1.id] = { choice: (game.current.correct + 1) % 4, ms: 8000 };
  game.reveal();
  assert.strictEqual(p0.score, 3000, 'dobra odpowiedź: najwyżej zero');
  assert.strictEqual(p1.score, 3000 - 8 * m.rate);
  const r0 = game.current.results.filter(x => x.playerId === p0.id)[0];
  assert.deepStrictEqual([r0.points, r0.melted, r0.bonus], [0, 8 * m.rate, 8 * m.rate]);
});

test('finał: kto spadnie do zera, odpada; ostatni gracz kończy finał', () => {
  const { room, game } = setup(3);
  const [p0, p1, p2] = room.players;
  game.start({ length: 'long' });
  game.roundIdx = game.rounds.findIndex(r => r.type === 'final');
  game.startRound();
  game.next();
  p0.score = 5000; p1.score = 1; p2.score = 1;
  game.current.startedAt = Date.now() - 2000;
  game.reveal();
  assert.ok(game.melt.out[p1.id] && game.melt.out[p2.id]);
  assert.strictEqual(game.current.finalOver, true);
  assert.strictEqual(game.current.comment, 'P0 wygrywa');
  game.next();
  assert.strictEqual(game.phase, 'ranking', 'finał kończy się przed końcem pytań');
});

test('finał: odpadnięty nie może odpowiadać i nie blokuje odsłonięcia', async () => {
  const { room, game } = setup(3);
  const [p0, p1, p2] = room.players;
  game.start({ length: 'long' });
  game.roundIdx = game.rounds.findIndex(r => r.type === 'final');
  game.startRound();
  game.next();
  game.melt.out[p2.id] = true;
  assert.ok(game.answer(p2.id, 0).error);
  game.answer(p0.id, 0);
  game.answer(p1.id, 0);
  await wait(30);
  assert.strictEqual(game.phase, 'reveal');
});

test('liczba pytań na rundę: wpisana przez hosta (1–15)', () => {
  const { perRoundOf, lengthKeyOf } = require('../src/game');
  assert.strictEqual(perRoundOf({ perRound: 9 }), 9);
  assert.strictEqual(perRoundOf({ perRound: 0 }), 1);
  assert.strictEqual(perRoundOf({ perRound: 99 }), 15);
  assert.strictEqual(perRoundOf({ length: 'long' }), 7);
  assert.strictEqual(perRoundOf({}), 5);
  assert.strictEqual(lengthKeyOf(3), 'short');
  assert.strictEqual(lengthKeyOf(4), 'custom');
  const { game } = setup(2);
  game.bank = bankOf(60, ['muzyka', 'sport', 'film']);
  game.start({ perRound: 2, categories: [] });
  assert.ok(game.rounds.every(r => r.questions.length === 2));
  assert.strictEqual(game.settings.perRound, 2);
  game.stop();
});
