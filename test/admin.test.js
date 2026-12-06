'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');
const { QuestionBank } = require('../src/questions');
const { ProfileStore } = require('../src/profiles');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tomgizz-admin-'));
const customFile = path.join(dir, 'custom.json');
let ctx, url, cookie = '';

const base = {
  id: 'muz-0001', category: 'muzyka', difficulty: 2,
  question: 'Z jakiego kraju pochodzi zespół ABBA?',
  answers: ['Norwegia', 'Szwecja', 'Dania', 'Finlandia'], correct: 1,
  source: 'https://pl.wikipedia.org/wiki/ABBA', verified: '2026-12-06'
};
const mine = {
  category: 'sport', difficulty: 1, question: 'Ilu zawodników jednej drużyny gra na boisku w piłce nożnej?',
  answers: ['9', '10', '11', '12'], correct: 2, source: 'https://pl.wikipedia.org/wiki/Pi%C5%82ka_no%C5%BCna'
};

function req(method, p, body) {
  return fetch(url + p, {
    method, headers: Object.assign({ cookie }, body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    body: body !== undefined ? JSON.stringify(body) : undefined
  }).then(async r => ({ status: r.status, headers: r.headers, body: await r.json().catch(() => null) }));
}

test.before(async () => {
  const bank = new QuestionBank([base]);
  bank.origin[base.id] = 'muzyka.json';
  ctx = createApp({ bank, customFile, adminPassword: 'tajne-haslo', profiles: new ProfileStore(null) });
  await new Promise(r => ctx.server.listen(0, '127.0.0.1', r));
  url = 'http://127.0.0.1:' + ctx.server.address().port;
});
test.after(() => { ctx.io.close(); ctx.server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('panel: logowanie', async () => {
  assert.strictEqual((await fetch(url + '/admin')).status, 200);
  assert.strictEqual((await req('GET', '/admin/api/questions')).status, 401);
  assert.deepStrictEqual((await req('GET', '/admin/api/status')).body, { configured: true, loggedIn: false });
  assert.strictEqual((await req('POST', '/admin/api/login', { password: 'zle' })).status, 401);
  const ok = await req('POST', '/admin/api/login', { password: 'tajne-haslo' });
  assert.strictEqual(ok.status, 200);
  cookie = ok.headers.getSetCookie().map(c => c.split(';')[0]).find(c => c.indexOf('qa=') === 0);
  assert.match(cookie, /^qa=[a-f0-9]{48}$/);
  assert.strictEqual((await req('GET', '/admin/api/status')).body.loggedIn, true);
  const list = await req('GET', '/admin/api/questions');
  assert.strictEqual(list.body.questions.length, 1);
  assert.strictEqual(list.body.questions[0].custom, false);
});

test('panel: dodawanie, walidacja, edycja, usuwanie', async () => {
  // błędy: brak źródła, duplikat pytania z repo
  let r = await req('POST', '/admin/api/questions', Object.assign({}, mine, { source: '' }));
  assert.strictEqual(r.status, 400);
  assert.ok(r.body.errors.some(e => /źródła/.test(e)));
  r = await req('POST', '/admin/api/questions', Object.assign({}, base));
  assert.strictEqual(r.status, 400);
  assert.ok(r.body.errors.some(e => /duplikat/.test(e)));

  r = await req('POST', '/admin/api/questions', mine);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const id = r.body.question.id;
  assert.strictEqual(id, 'spo-w0001');
  assert.ok(ctx.bank.all.some(q => q.id === id), 'pytanie od razu w grze');
  assert.strictEqual(JSON.parse(fs.readFileSync(customFile, 'utf8')).length, 1);

  r = await req('PUT', '/admin/api/questions/' + id, Object.assign({}, mine, { difficulty: 3, fact: 'Razem z bramkarzem.' }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(ctx.bank.all.find(q => q.id === id).difficulty, 3);
  assert.strictEqual(JSON.parse(fs.readFileSync(customFile, 'utf8'))[0].fact, 'Razem z bramkarzem.');
  assert.ok(fs.existsSync(customFile + '.bak'), 'kopia zapasowa');

  // pytań z repo nie można edytować ani usuwać
  assert.strictEqual((await req('PUT', '/admin/api/questions/muz-0001', base)).status, 403);
  assert.strictEqual((await req('DELETE', '/admin/api/questions/muz-0001')).status, 403);

  r = await req('DELETE', '/admin/api/questions/' + id);
  assert.strictEqual(r.status, 200);
  assert.ok(!ctx.bank.all.some(q => q.id === id));
  assert.strictEqual(JSON.parse(fs.readFileSync(customFile, 'utf8')).length, 0);
});

test('panel: import i eksport', async () => {
  const r = await req('POST', '/admin/api/import', [
    mine,
    Object.assign({}, mine, { question: 'Ile minut trwa jedna połowa meczu piłki nożnej?', answers: ['30', '40', '45', '60'] }),
    Object.assign({}, base),                       // duplikat z repo → pominięty
    { category: 'nieznana', question: 'x' }
  ]);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.added, 2);
  assert.strictEqual(r.body.rejected.length, 2);

  const exp = await fetch(url + '/admin/api/export?scope=custom', { headers: { cookie } });
  assert.match(exp.headers.get('content-disposition'), /attachment/);
  const data = await exp.json();
  assert.strictEqual(data.length, 2);
  assert.deepStrictEqual(data.map(q => q.id), ['spo-w0001', 'spo-w0002']);

  // ponowny import tego samego = podmiana, nie duplikaty
  const again = await req('POST', '/admin/api/import', data);
  assert.strictEqual(again.body.updated, 2);
  assert.strictEqual(again.body.added, 0);

  const all = await (await fetch(url + '/admin/api/export?scope=all', { headers: { cookie } })).json();
  assert.strictEqual(all.length, 3);

  await req('POST', '/admin/api/logout', {});
  assert.strictEqual((await req('GET', '/admin/api/questions')).status, 401);
});

test('panel: bez ustawionego hasła logowanie jest wyłączone', async () => {
  const c2 = createApp({ bank: new QuestionBank([]), customFile: null, adminPassword: 'zmien-mnie', profiles: new ProfileStore(null) });
  await new Promise(r => c2.server.listen(0, '127.0.0.1', r));
  const u = 'http://127.0.0.1:' + c2.server.address().port;
  const st = await (await fetch(u + '/admin/api/status')).json();
  assert.strictEqual(st.configured, false);
  const lg = await fetch(u + '/admin/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"password":"zmien-mnie"}' });
  assert.strictEqual(lg.status, 503);
  c2.io.close(); c2.server.close();
});
