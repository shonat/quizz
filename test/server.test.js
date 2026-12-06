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
  ctx = createApp({ publicUrl: 'https://quiz.example', profiles: new ProfileStore(null) });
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
  const jb = await emit(b, 'player:join', { code: room.code, name: 'Ala' });
  assert.ok(!jb.error);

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
