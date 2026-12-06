/* Telefon gracza: dołączanie, zapamiętywanie urządzenia i profilu, powrót po odświeżeniu. */
(function () {
  'use strict';
  var KEY_PROFILE = 'quiz.profile';   // { name, emoji, color }
  var KEY_SESSION = 'quiz.session';   // { code, token }
  var KEY_DEVICE = 'quiz.deviceId';
  var KEY_ROLE = 'quiz.role';         // 'player' | 'screen' – co robi to urządzenie

  var $ = function (id) { return document.getElementById(id); };
  var socket = io({ autoConnect: false });
  var me = { playerId: null, code: null };
  var choice = { emoji: null, color: null };
  var opts = { emojis: [], colors: [] };
  var model = '';
  var lastState = null;

  // ---------- pamięć ----------
  function getJSON(storage, key) {
    try { return JSON.parse(storage.getItem(key)); } catch (e) { return null; }
  }
  function setJSON(storage, key, val) {
    try { if (val === null) storage.removeItem(key); else storage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }
  function getSession() { return getJSON(sessionStorage, KEY_SESSION) || getJSON(localStorage, KEY_SESSION); }
  function setSession(val) { setJSON(sessionStorage, KEY_SESSION, val); setJSON(localStorage, KEY_SESSION, val); }

  function readCookie(name) {
    var m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : null;
  }
  // Identyfikator urządzenia: ciasteczko z serwera, kopia w localStorage (gdyby ciasteczko zginęło).
  function deviceId() {
    var c = readCookie('qd');
    var saved = null;
    try { saved = localStorage.getItem(KEY_DEVICE); } catch (e) {}
    if (saved && /^[a-f0-9]{32}$/.test(saved) && saved !== c) {
      document.cookie = 'qd=' + saved + '; Max-Age=63072000; Path=/; SameSite=Lax';
      return saved;
    }
    if (c) { try { localStorage.setItem(KEY_DEVICE, c); } catch (e) {} }
    return c;
  }

  // ---------- ekrany ----------
  function show(id) {
    ['s-loading', 's-choose', 's-join', 's-lobby', 's-game'].forEach(function (s) { $(s).classList.toggle('hidden', s !== id); });
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function vibrate(ms) { if (navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) {} } }

  function renderPickers() {
    var taken = lastState ? lastState.players.map(function (p) { return p.color; }) : [];
    $('emojis').innerHTML = opts.emojis.map(function (e) {
      return '<button type="button" data-e="' + e + '" class="' + (e === choice.emoji ? 'sel' : '') + '">' + e + '</button>';
    }).join('');
    $('colors').innerHTML = opts.colors.map(function (c) {
      var cls = (c === choice.color ? 'sel' : '') + (taken.indexOf(c) >= 0 ? ' taken' : '');
      return '<button type="button" data-c="' + c + '" class="' + cls + '" style="background:' + c + '"></button>';
    }).join('');
  }

  $('emojis').addEventListener('click', function (ev) {
    var e = ev.target.getAttribute('data-e');
    if (e) { choice.emoji = e; renderPickers(); vibrate(15); }
  });
  $('colors').addEventListener('click', function (ev) {
    var c = ev.target.getAttribute('data-c');
    if (c) { choice.color = c; renderPickers(); vibrate(15); }
  });
  $('code').addEventListener('input', function () {
    this.value = this.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  });

  function showError(msg) {
    $('join-error').textContent = msg;
    $('join-error').classList.toggle('hidden', !msg);
  }

  var cats = [], lengths = {}, voiceAvailable = false;
  var myAnswer = { qid: null, choice: null };
  var buzzedFor = null;   // wibracja po odsłonięciu tylko raz na pytanie
  var LETTERS = ['A', 'B', 'C', 'D'];
  var COLORS_A = ['#1e63c4', '#f07d00', '#2e9e44', '#f5c400'];

  function enterRoom(res) {
    me.playerId = res.playerId;
    me.code = res.code;
    if (res.categories) cats = res.categories;
    if (res.lengths) lengths = res.lengths;
    voiceAvailable = !!res.voiceAvailable;
    setSession({ code: res.code, token: res.token });
    var g = res.state.game;
    if (g && g.question && res.myChoice !== null && res.myChoice !== undefined) myAnswer = { qid: g.question.id, choice: res.myChoice };
    renderState(res.state);
  }

  function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  function isHost() { return lastState && lastState.hostId === me.playerId; }
  function placeOf(s, id) {
    var list = s.players.slice().sort(function (a, b) { return b.score - a.score; });
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return i + 1;
    return 0;
  }

  function renderState(s) {
    lastState = s;
    if (!me.playerId) { renderPickers(); return; }
    var p = null;
    s.players.forEach(function (x) { if (x.id === me.playerId) p = x; });
    if (!p) { // ktoś nas usunął albo pokój się zmienił
      me.playerId = null; setSession(null); show('s-join'); return;
    }
    if (s.game) { renderGame(s, p); return; }
    show('s-lobby');
    $('me').textContent = p.emoji;
    $('me').style.borderColor = p.color;
    $('me-name').textContent = p.name;
    $('me-sub').textContent = 'Pokój ' + s.code + (p.device ? ' · ' + p.device : '');
    var host = s.hostId === me.playerId;
    $('host-box').classList.toggle('hidden', !host);
    var st = s.settings || { categories: [], length: 'normal' };
    if (host) renderSettings(st);
    var names = [];
    cats.forEach(function (c) { if (st.categories.indexOf(c.id) >= 0) names.push(c.icon + ' ' + c.name); });
    $('guest-settings').textContent = host ? '' : 'Kategorie: ' + (names.length ? names.join(', ') : 'wszystkie') +
      ' · długość: ' + ((lengths[st.length] || {}).name || '').toLowerCase();
    $('lobby-info').textContent = 'Jesteś w grze! Graczy: ' + s.players.length + '. ' +
      (host ? 'Gdy wszyscy dołączą, naciśnij Start.' : 'Czekamy, aż host wystartuje grę.');
  }

  // ---------- ustawienia hosta ----------
  function renderSettings(st) {
    $('cat-list').innerHTML = cats.map(function (c) {
      return '<button type="button" class="chip' + (st.categories.indexOf(c.id) >= 0 ? ' on' : '') + '" data-cat="' + c.id + '">' +
        c.icon + ' ' + esc(c.name) + ' <small>(' + c.count + ')</small></button>';
    }).join('');
    var html = '';
    Object.keys(lengths).forEach(function (k) {
      html += '<button type="button" data-len="' + k + '" class="' + (st.length === k ? 'on' : '') + '">' +
        esc(lengths[k].name) + '<br><small>' + (lengths[k].perRound * 2) + ' pyt.</small></button>';
    });
    $('len-list').innerHTML = html;
    $('voice-box').classList.toggle('hidden', !voiceAvailable);
    $('voice-btn').textContent = st.voice ? '🔊 Lektor czyta pytania: TAK' : '🔇 Lektor czyta pytania: NIE';
    $('voice-btn').classList.toggle('on', !!st.voice);
  }
  function sendSettings(change) {
    var st = lastState.settings;
    var next = { categories: st.categories.slice(), length: st.length, voice: st.voice };
    if (change.voice) next.voice = !st.voice;
    if (change.cat) {
      var i = next.categories.indexOf(change.cat);
      if (i >= 0) next.categories.splice(i, 1); else next.categories.push(change.cat);
    }
    if (change.len) next.length = change.len;
    vibrate(15);
    socket.emit('host:settings', next, function (res) { if (res && res.error) hostError(res.error); });
  }
  function hostError(msg) {
    $('host-error').textContent = msg || '';
    $('host-error').classList.toggle('hidden', !msg);
  }
  $('cat-list').addEventListener('click', function (ev) {
    var b = ev.target.closest ? ev.target.closest('[data-cat]') : ev.target;
    if (b && b.getAttribute('data-cat')) sendSettings({ cat: b.getAttribute('data-cat') });
  });
  $('len-list').addEventListener('click', function (ev) {
    var b = ev.target.closest ? ev.target.closest('[data-len]') : ev.target;
    if (b && b.getAttribute('data-len')) sendSettings({ len: b.getAttribute('data-len') });
  });
  $('voice-btn').addEventListener('click', function () { sendSettings({ voice: true }); });
  $('start-btn').addEventListener('click', function () {
    hostError('');
    vibrate(40);
    socket.emit('host:start', {}, function (res) { if (res && res.error) hostError(res.error); });
  });

  // ---------- gra ----------
  function setMsg(big, title, sub) {
    $('g-big').innerHTML = big || '';
    $('g-title').textContent = title || '';
    $('g-sub').textContent = sub || '';
  }

  function renderGame(s, p) {
    show('s-game');
    var g = s.game;
    var host = s.hostId === me.playerId;
    $('g-me').textContent = p.emoji + ' ' + p.name;
    $('g-score').textContent = fmt(p.score) + ' pkt';
    var answering = false;

    if (g.phase === 'intro') {
      setMsg(g.round.icon, 'Runda ' + (g.round.index + 1) + ': ' + g.round.name, g.round.desc);
    } else if (g.phase === 'question') {
      var q = g.question;
      var done = q.answered.indexOf(me.playerId) >= 0;
      if (q.reading) {
        setMsg('🔊', 'Słuchaj pytania…', 'Patrz na ekran. Przyciski pojawią się po przeczytaniu.');
      } else if (!done) {
        answering = !g.paused;
        if (g.paused) setMsg('⏸', 'Pauza', 'Za chwilę gramy dalej.');
      } else {
        var c = myAnswer.qid === q.id ? myAnswer.choice : null;
        setMsg(c !== null ? '<span class="g-chosen" style="background:' + COLORS_A[c] + '">' + LETTERS[c] + '</span>' : '✔',
          'Odpowiedź wysłana!', 'Czekaj na resztę… Patrz na ekran.');
      }
    } else if (g.phase === 'reveal') {
      var r = null;
      (g.question.results || []).forEach(function (x) { if (x.playerId === me.playerId) r = x; });
      var place = placeOf(s, me.playerId) + '. miejsce z ' + s.players.length;
      if (!r) setMsg('⌛', 'Brak odpowiedzi', 'Czas minął. ' + place);
      else if (r.correct) setMsg('✅', 'Dobrze! +' + fmt(r.points), place);
      else setMsg('❌', 'Źle!', 'Poprawna: ' + LETTERS[g.question.correct] + ' – ' + g.question.answers[g.question.correct] + '. ' + place);
      if (r && buzzedFor !== g.question.id) { buzzedFor = g.question.id; vibrate(r.correct ? [40, 60, 40] : 200); }
    } else if (g.phase === 'ranking') {
      setMsg('📊', placeOf(s, me.playerId) + '. miejsce', fmt(p.score) + ' punktów. Patrz na ekran!');
    } else if (g.phase === 'final') {
      var pl = placeOf(s, me.playerId);
      setMsg(pl === 1 ? '🏆' : pl === 2 ? '🥈' : pl === 3 ? '🥉' : '🎉', 'Koniec gry! ' + pl + '. miejsce', fmt(p.score) + ' punktów');
    }
    $('g-answer').classList.toggle('hidden', !answering);
    $('g-msg').classList.toggle('hidden', answering);

    // pasek hosta
    $('host-bar').classList.toggle('hidden', !host);
    if (host) {
      var canNext = g.phase === 'intro' || g.phase === 'reveal' || g.phase === 'ranking' || g.phase === 'final';
      $('h-next').disabled = !canNext;
      $('h-next').textContent = g.phase === 'final' ? '🔁 Nowa gra' :
        g.phase === 'ranking' && g.isLastRound ? 'Wyniki końcowe ▶' : 'Dalej ▶';
      $('h-pause').disabled = !(g.phase === 'question' || g.phase === 'intro');
      $('h-pause').textContent = g.paused ? '▶ Wznów' : '⏸ Pauza';
      $('h-end').textContent = g.phase === 'final' ? '⏹ Do lobby' : '⏹ Zakończ';
    }
  }

  $('g-answer').addEventListener('click', function (ev) {
    var c = ev.target.getAttribute('data-c');
    if (c === null || !lastState || !lastState.game || !lastState.game.question) return;
    var qid = lastState.game.question.id;
    if (myAnswer.qid === qid) return;
    myAnswer = { qid: qid, choice: parseInt(c, 10) };
    vibrate(50);
    socket.emit('player:answer', { choice: myAnswer.choice }, function (res) {
      if (res && res.error) { myAnswer = { qid: null, choice: null }; }
      if (lastState) renderState(lastState);
    });
    // od razu pokaż „wysłane”, nie czekając na serwer
    $('g-answer').classList.add('hidden');
    $('g-msg').classList.remove('hidden');
    setMsg('<span class="g-chosen" style="background:' + COLORS_A[myAnswer.choice] + '">' + LETTERS[myAnswer.choice] + '</span>',
      'Odpowiedź wysłana!', 'Czekaj na resztę… Patrz na ekran.');
  });

  function hostCmd(ev) { vibrate(30); socket.emit(ev, {}, function () {}); }
  $('h-next').addEventListener('click', function () { hostCmd('host:next'); });
  $('h-pause').addEventListener('click', function () { hostCmd('host:pause'); });
  $('h-end').addEventListener('click', function () {
    var g = lastState && lastState.game;
    if (g && g.phase !== 'final' && !confirm('Zakończyć grę teraz? Pokażemy wyniki końcowe.')) return;
    hostCmd('host:end');
  });

  $('join-btn').addEventListener('click', function () {
    var name = $('name').value.trim();
    var code = $('code').value.trim();
    if (code.length !== 4) return showError('Kod pokoju ma 4 litery, znajdziesz go na telewizorze.');
    if (!name) return showError('Wpisz swoje imię.');
    showError('');
    $('join-btn').disabled = true;
    socket.emit('player:join', { code: code, name: name, emoji: choice.emoji, color: choice.color, model: model }, function (res) {
      $('join-btn').disabled = false;
      if (res.error) return showError(res.error);
      setJSON(localStorage, KEY_PROFILE, { name: name, emoji: choice.emoji, color: choice.color });
      vibrate(60);
      enterRoom(res);
    });
  });

  $('rejoin').addEventListener('click', function () {
    socket.emit('player:rejoin', { code: this.getAttribute('data-code') }, function (res) {
      if (res.error) return showError(res.error);
      vibrate(60);
      enterRoom(res);
    });
  });

  $('leave-btn').addEventListener('click', function () {
    if (!confirm('Na pewno wyjść z pokoju? Stracisz swoje punkty.')) return;
    socket.emit('player:leave', {}, function () {
      me.playerId = null; setSession(null); show('s-join');
    });
  });

  // ---------- połączenie ----------
  function hello() {
    var sess = getSession();
    socket.emit('phone:hello', { deviceId: deviceId(), token: sess ? sess.token : null, model: model }, function (res) {
      if (res.resumed) { enterRoom(res.resumed); return; }
      me.playerId = null;
      opts.emojis = res.emojis; opts.colors = res.colors;
      var local = getJSON(localStorage, KEY_PROFILE) || {};
      var prof = res.profile || {};
      var name = local.name || prof.name || '';
      if (!$('name').value) $('name').value = name;
      choice.emoji = choice.emoji || local.emoji || prof.emoji || opts.emojis[Math.floor(Math.random() * opts.emojis.length)];
      choice.color = choice.color || local.color || prof.color || null;

      var urlCode = (location.search.match(/[?&]r=([A-Za-z]{4})/) || [])[1];
      if (!$('code').value) {
        if (urlCode) $('code').value = urlCode.toUpperCase();
        else if (res.openRooms.length === 1) $('code').value = res.openRooms[0];
      }
      $('welcome').textContent = name ? 'Cześć ' + name + '! Pamiętamy Cię 👋' : '';
      $('welcome').classList.toggle('hidden', !name);
      if (res.rejoin) {
        $('rejoin').textContent = 'Wróć do gry ' + res.rejoin.code + ' jako ' + res.rejoin.name;
        $('rejoin').setAttribute('data-code', res.rejoin.code);
      }
      $('rejoin').classList.toggle('hidden', !res.rejoin);
      $('device-label').textContent = 'Twoje urządzenie: ' + res.device;
      renderPickers();
      show('s-join');
    });
  }


  // Połączenie: najpierw HTTP (long-polling), potem przejście na WebSocket – działa nawet gdy WS jest blokowany.
  var connTimer = null;
  function watchConnecting() {
    clearTimeout(connTimer);
    connTimer = setTimeout(function () {
      if (!socket.connected) Diag.show('Połączenie', 'nadal łączę z ' + location.host + '…');
    }, 6000);
  }
  socket.on('connect_error', function (err) {
    Diag.show('Połączenie', 'błąd: ' + (err && err.message ? err.message : err) + (err && err.description ? ' / ' + err.description : ''));
  });
  socket.on('connect', function () { clearTimeout(connTimer); Diag.clear('Połączenie'); });
  socket.io.on('reconnect_attempt', watchConnecting);
  socket.on('connect', function () { $('offline').classList.add('hidden'); hello(); });
  socket.on('disconnect', function () { $('offline').classList.remove('hidden'); });
  socket.on('room:state', renderState);

  // Model telefonu (Chrome na Androidzie podaje go przez Client Hints), potem łączymy.
  function boot() {
    function start() { watchConnecting(); socket.connect(); }
    if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
      var done = false;
      var t = setTimeout(function () { if (!done) { done = true; start(); } }, 800);
      navigator.userAgentData.getHighEntropyValues(['model']).then(function (v) {
        model = (v && v.model) || '';
      }).catch(function () {}).then(function () {
        if (!done) { done = true; clearTimeout(t); start(); }
      });
    } else {
      start();
    }
  }

  // ---------- wybór: gracz czy ekran gry ----------
  function setRole(r) { try { localStorage.setItem(KEY_ROLE, r); } catch (e) {} }
  function getRole() { try { return localStorage.getItem(KEY_ROLE); } catch (e) { return null; } }

  $('choose-player').addEventListener('click', function () {
    setRole('player'); vibrate(30); show('s-loading'); boot();
  });
  $('choose-screen').addEventListener('click', function () {
    setRole('screen'); location.href = '/tv';
  });

  var q = location.search;
  if (/[?&]wybor=/.test(q)) {                       // „Zmień wybór”
    setRole('');
    show('s-choose'); $('choose-player').focus();
  } else if (/[?&]r=/.test(q) || location.pathname === '/join' || getSession()) {
    setRole('player'); boot();                       // z kodu QR albo gracz w trakcie gry
  } else if (getRole() === 'player') {
    boot();
  } else if (getRole() === 'screen') {
    location.replace('/tv');
  } else {
    show('s-choose'); $('choose-player').focus();
  }
})();
