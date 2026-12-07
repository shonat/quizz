'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { io: ioc } = require('socket.io-client');
const { createApp } = require('../src/app');
const { ProfileStore } = require('../src/profiles');

function emit(sock, ev, data) {
  return new Promise(resolve => sock.emit(ev, data, resolve));
}
function waitFor(sock, ev, pred) {
  return new Promise(resolve => {
    const h = s => { if (!pred || pred(s)) { sock.off(ev, h); resolve(s); } };
    sock.on(ev, h);
  });
}

let ctx, url;
const clients = [];
function client(deviceId) {
  const c = ioc(url, {
    transports: ['websocket'], forceNew: true, reconnection: false,
    extraHeaders: deviceId ? { cookie: 'qd=' + deviceId } : {}
  });
  clients.push(c);
  return c;
}
const DEV = n => String(n).padStart(32, 'a').replace(/[^a-f0-9]/g, 'a');

test.before(async () => {
  ctx = createApp({ publicUrl: 'https://quiz.example', profiles: new ProfileStore(null), timing: { introMs: 30, limitScale: 0.02, allAnsweredDelayMs: 5 } });
  await new Promise(r => ctx.server.listen(0, '127.0.0.1', r));
  url = 'http://127.0.0.1:' + ctx.server.address().port;
});
test.after(() => {
  clients.forEach(c => c.close());
  ctx.io.close();
  ctx.server.close();
});

test('strony i ciasteczko urządzenia', async () => {
  const res = await fetch(url + '/');
  assert.strictEqual(res.status, 200);
  assert.match(res.headers.get('set-cookie'), /qd=[a-f0-9]{32}/);
  assert.strictEqual((await fetch(url + '/tv')).status, 200);
  assert.strictEqual((await fetch(url + '/ekran')).status, 200);
  const h = await (await fetch(url + '/health')).json();
  assert.strictEqual(h.ok, true);
  assert.strictEqual(h.busy, false);
  assert.strictEqual((await fetch(url + '/socket.io/socket.io.js')).status, 200);
});

test('pełny przebieg lobby', async () => {
  const tv = client();
  const room = await emit(tv, 'tv:hello', {});
  assert.match(room.code, /^[A-Z]{4}$/);
  assert.match(room.qr, /<svg/);
  assert.strictEqual(room.joinUrl, 'https://quiz.example/?r=' + room.code);

  // TV po odświeżeniu wraca do tego samego pokoju
  const tv2 = client();
  const again = await emit(tv2, 'tv:hello', { tvToken: room.tvToken });
  assert.strictEqual(again.code, room.code);

  // Pierwszy gracz zostaje hostem; telefon podpowiada otwarty pokój
  const a = client(DEV(1));
  const helloA = await emit(a, 'phone:hello', {});
  assert.ok(helloA.openRooms.includes(room.code));
  const tvUpdate = waitFor(tv, 'room:state', s => s.players.length === 1);
  const ja = await emit(a, 'player:join', { code: room.code.toLowerCase(), name: ' Tomek ', emoji: '🦊' });
  assert.ok(!ja.error, ja.error);
  assert.strictEqual(ja.state.hostId, ja.playerId);
  const s1 = await tvUpdate;
  assert.strictEqual(s1.players[0].name, 'Tomek');
  assert.strictEqual(s1.players[0].emoji, '🦊');
  assert.ok(!('token' in s1.players[0]), 'token nie może wyciec do innych');

  // Zajęte imię i zły kod
  const b = client(DEV(2));
  await emit(b, 'phone:hello', {});
  assert.ok((await emit(b, 'player:join', { code: room.code, name: 'tomek' })).error);
  assert.ok((await emit(b, 'player:join', { code: 'ZZZZ', name: 'Ala' })).error);
  const jb = await emit(b, 'player:join', { code: room.code, name: 'Ala', remote: true });
  assert.ok(!jb.error);
  assert.strictEqual(jb.state.players.find(p => p.name === 'Ala').remote, true);
  assert.strictEqual(jb.state.players.find(p => p.name === 'Tomek').remote, false);

  // Gracz przełącza tryb: zdalnie ↔ przy ekranie
  const sw = waitFor(tv, 'room:state', s => s.players.find(p => p.name === 'Tomek' && p.remote));
  assert.ok((await emit(a, 'player:remote', { remote: true })).ok);
  await sw;
  const sw2 = waitFor(tv, 'room:state', s => s.players.find(p => p.name === 'Tomek' && !p.remote));
  await emit(a, 'player:remote', { remote: false });
  await sw2;

  // Profil urządzenia jest zapamiętany
  const a2 = client(DEV(1));
  const prof = await emit(a2, 'phone:hello', {});
  assert.strictEqual(prof.profile.name, 'Tomek');
  a2.close();

  // Rozłączenie i powrót tokenem bez utraty miejsca
  const off = waitFor(tv, 'room:state', s => s.players.find(p => p.name === 'Ala' && !p.connected));
  b.close();
  await off;
  const b2 = client(DEV(2));
  const back = await emit(b2, 'phone:hello', { token: jb.token });
  assert.ok(back.resumed);
  assert.strictEqual(back.resumed.playerId, jb.playerId);

  // Powrót po urządzeniu, gdy token zginął
  const off2 = waitFor(tv, 'room:state', s => s.players.find(p => p.name === 'Ala' && !p.connected));
  b2.close();
  await off2;
  const b3 = client(DEV(2));
  const h3 = await emit(b3, 'phone:hello', {});
  assert.deepStrictEqual(h3.rejoin, { code: room.code, name: 'Ala' });
  const r3 = await emit(b3, 'player:rejoin', { code: room.code });
  assert.strictEqual(r3.playerId, jb.playerId);

  // Druga karta z tym samym tokenem, gdy pierwsza jest aktywna, nie przejmuje gracza
  const c = client(DEV(2));
  const hc = await emit(c, 'phone:hello', { token: r3.token });
  assert.ok(!hc.resumed);

  // Host wychodzi → hostem zostaje następny
  const left = waitFor(tv, 'room:state', s => s.players.length === 1);
  await emit(a, 'player:leave', {});
  const s2 = await left;
  assert.strictEqual(s2.hostId, jb.playerId);
});

test('limit 8 graczy', async () => {
  const tv = client();
  const room = await emit(tv, 'tv:hello', { fresh: true });
  for (let i = 0; i < 8; i++) {
    const p = client(DEV(100 + i));
    const r = await emit(p, 'player:join', { code: room.code, name: 'Gracz' + i });
    assert.ok(!r.error, r.error);
  }
  const extra = client(DEV(200));
  const r = await emit(extra, 'player:join', { code: room.code, name: 'Nadmiarowy' });
  assert.strictEqual((await (await fetch(url + '/health')).json()).busy, true);
  assert.match(r.error, /pełny/);
  // 8 graczy ma 8 różnych kolorów
  const st = ctx.rooms.get(room.code).publicState();
  assert.strictEqual(new Set(st.players.map(p => p.color)).size, 8);
});

test('gra przez sockety: ustawienia, start, odpowiedź, odsłonięcie, pilot TV', async () => {
  const tv = client();
  const room = await emit(tv, 'tv:hello', { fresh: true });
  assert.ok(room.categories.length > 0, 'są kategorie z pytaniami');
  const host = client(DEV(300));
  const guest = client(DEV(301));
  const h = await emit(host, 'player:join', { code: room.code, name: 'Host' });
  const g = await emit(guest, 'player:join', { code: room.code, name: 'Gość' });

  // tylko host zmienia ustawienia i startuje
  assert.ok((await emit(guest, 'host:start', {})).error);
  const cat = room.categories[0].id;
  assert.ok((await emit(host, 'host:settings', { categories: [cat, 'nie-ma'], length: 'short' })).ok);
  assert.deepStrictEqual(ctx.rooms.get(room.code).settings, { categories: [cat], length: 'short', perRound: 3, voice: true, sfx: true, uncover: false });
  assert.ok((await emit(host, 'host:settings', { perRound: 4 })).ok);
  assert.strictEqual(ctx.rooms.get(room.code).settings.perRound, 4);
  assert.strictEqual(ctx.rooms.get(room.code).settings.length, 'custom');
  assert.ok((await emit(host, 'host:settings', { perRound: 40 })).ok);
  assert.strictEqual(ctx.rooms.get(room.code).settings.perRound, 15);
  assert.ok((await emit(host, 'host:settings', { length: 'short' })).ok);

  const asked = waitFor(guest, 'room:state', s => s.game && s.game.phase === 'question');
  assert.ok((await emit(host, 'host:start', {})).ok);
  const qs = await asked;
  assert.strictEqual(qs.game.question.correct, undefined, 'telefon nie zna odpowiedzi');
  assert.strictEqual(qs.game.question.category, room.categories[0].name);

  const revealed = waitFor(tv, 'room:state', s => s.game && s.game.phase === 'reveal');
  assert.ok((await emit(guest, 'player:answer', { choice: 0 })).ok);
  assert.ok((await emit(guest, 'player:answer', { choice: 1 })).error);
  // powrót po odświeżeniu w trakcie pytania pamięta wybór
  const again = client(DEV(301));
  guest.close();
  const back = await emit(again, 'phone:hello', { token: g.token });
  assert.strictEqual(back.resumed.myChoice, 0);
  assert.ok((await emit(host, 'player:answer', { choice: 2 })).ok);
  const rs = await revealed;
  assert.strictEqual(typeof rs.game.question.correct, 'number');
  assert.strictEqual(rs.game.question.results.length, 2);

  // pilot TV: OK = Dalej
  const next = waitFor(tv, 'room:state', s => s.game && s.game.phase !== 'reveal');
  assert.ok((await emit(tv, 'tv:next', {})).ok);
  await next;

  // host kończy grę → finał → lobby
  assert.ok((await emit(host, 'host:end', {})).ok);
  assert.strictEqual(ctx.rooms.get(room.code).phase, 'final');
  assert.ok((await emit(host, 'host:next', {})).ok);
  assert.strictEqual(ctx.rooms.get(room.code).phase, 'lobby');
  assert.ok(ctx.rooms.get(room.code).players.every(p => p.score === 0));
});

test('host offline dłużej niż limit → host przechodzi na innego gracza, punkty zostają', async () => {
  const c2 = createApp({ publicUrl: 'https://quiz.example', profiles: new ProfileStore(null), hostHandoverMs: 80 });
  await new Promise(r => c2.server.listen(0, '127.0.0.1', r));
  const u = 'http://127.0.0.1:' + c2.server.address().port;
  const mk = d => ioc(u, { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { cookie: 'qd=' + d } });
  const tv = mk(DEV(400));
  const room = await emit(tv, 'tv:hello', { fresh: true });
  const a = mk(DEV(401)), b = mk(DEV(402));
  const ja = await emit(a, 'player:join', { code: room.code, name: 'Ala' });
  await emit(b, 'player:join', { code: room.code, name: 'Bob' });
  const r = c2.rooms.get(room.code);
  assert.strictEqual(r.hostId, ja.playerId);
  r.findById(ja.playerId).score = 1234;
  a.close();
  await new Promise(res => setTimeout(res, 300));
  assert.notStrictEqual(r.hostId, ja.playerId, 'nowy host');
  // Ala wraca tokenem: punkty te same, ale już nie jest hostem
  const a2 = mk(DEV(401));
  const back = await emit(a2, 'phone:hello', { token: ja.token });
  assert.ok(back.resumed);
  assert.strictEqual(r.findById(ja.playerId).score, 1234);
  assert.strictEqual(r.findById(ja.playerId).connected, true);
  [tv, a2, b].forEach(c => c.close());
  c2.io.close(); c2.server.close();
});

test('gra solo na telefonie: pokój bez ekranu, gracz zdalny, nikt nie dołączy', async () => {
  const ph = client(DEV(71));
  await emit(ph, 'phone:hello', {});
  const res = await emit(ph, 'player:solo', { name: 'Solo' });
  assert.ok(!res.error, res.error);
  const st = res.state;
  assert.strictEqual(st.solo, true);
  assert.strictEqual(st.hostId, res.playerId);
  assert.strictEqual(st.players[0].remote, true);
  // pokoju solo nie podpowiadamy i nie da się do niego dołączyć
  const other = client(DEV(72));
  const hi = await emit(other, 'phone:hello', {});
  assert.ok(hi.openRooms.indexOf(res.code) < 0);
  assert.match((await emit(other, 'player:join', { code: res.code, name: 'Obcy' })).error, /solo/);
  // przełącznik „przy ekranie” nie wyłącza trybu zdalnego
  await emit(ph, 'player:remote', { remote: false });
  assert.strictEqual(ctx.rooms.get(res.code).players[0].remote, true);
  // gra startuje bez ekranu
  assert.ok((await emit(ph, 'host:start', {})).ok);
  assert.ok(ctx.rooms.get(res.code).game);
  ctx.rooms.get(res.code).game.stop();
});
