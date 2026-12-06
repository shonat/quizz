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
    ['s-loading', 's-choose', 's-join', 's-lobby'].forEach(function (s) { $(s).classList.toggle('hidden', s !== id); });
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

  function enterRoom(res) {
    me.playerId = res.playerId;
    me.code = res.code;
    setSession({ code: res.code, token: res.token });
    renderState(res.state);
    show('s-lobby');
  }

  function renderState(s) {
    lastState = s;
    if (!me.playerId) { renderPickers(); return; }
    var p = null;
    s.players.forEach(function (x) { if (x.id === me.playerId) p = x; });
    if (!p) { // ktoś nas usunął albo pokój się zmienił
      me.playerId = null; setSession(null); show('s-join'); return;
    }
    $('me').textContent = p.emoji;
    $('me').style.borderColor = p.color;
    $('me-name').textContent = p.name;
    $('me-sub').textContent = 'Pokój ' + s.code + (p.device ? ' · ' + p.device : '');
    $('host-box').classList.toggle('hidden', s.hostId !== me.playerId);
    var n = s.players.length;
    $('lobby-info').textContent = 'Jesteś w grze! Graczy: ' + n + '. Patrz na telewizor.';
  }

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
