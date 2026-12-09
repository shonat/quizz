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
  var choice = { emoji: null, color: null, remote: false };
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
  function renderWhere(el, remote) {
    var bs = el.getElementsByTagName('button');
    for (var i = 0; i < bs.length; i++) bs[i].classList.toggle('on', (bs[i].getAttribute('data-w') === '1') === !!remote);
  }
  $('where').addEventListener('click', function (ev) {
    var w = ev.target.getAttribute('data-w');
    if (w === null) return;
    choice.remote = w === '1';
    renderWhere($('where'), choice.remote);
    unlockAudio(); vibrate(15);
  });
  function setRemote(remote) {
    choice.remote = remote;
    var prof = getJSON(localStorage, KEY_PROFILE) || {};
    prof.remote = remote;
    setJSON(localStorage, KEY_PROFILE, prof);
    unlockAudio(); vibrate(20);
    if (!remote) stopAudio();
    socket.emit('player:remote', { remote: remote }, function () {});
  }
  $('where-lobby').addEventListener('click', function (ev) {
    var w = ev.target.getAttribute('data-w');
    if (w !== null) setRemote(w === '1');
  });
  $('g-where').addEventListener('click', function () {
    var p = myPlayer();
    if (!p) return;
    if (!p.remote && !confirm('Przełączyć na grę zdalną? Pytanie i odpowiedzi pojawią się na telefonie.')) return;
    setRemote(!p.remote);
  });
  $('invite-btn').addEventListener('click', function () {
    if (!me.code) return;
    var url = location.origin + '/?r=' + me.code;
    var text = 'Zagraj ze mną w TomGizz! Wybierz „🌍 Zdalnie” przy dołączaniu.';
    function showLink(msg) {
      $('invite-info').textContent = msg + ' ' + url;
      $('invite-info').classList.remove('hidden');
    }
    if (navigator.share) {
      navigator.share({ title: 'TomGizz', text: text, url: url }).catch(function () {});
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text + ' ' + url).then(function () { showLink('Skopiowano link:'); },
        function () { showLink('Wyślij ten link:'); });
    } else {
      showLink('Wyślij ten link:');
    }
  });

  // ---------- dźwięk na telefonie (lektor dla grających zdalnie) ----------
  var SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
  var audioReady = false, lastSound = null;
  function unlockAudio() {
    if (window.Sfx) Sfx.unlock();
    if (audioReady) return;
    var a = $('g-audio');
    try {
      a.src = SILENT;
      var pr = a.play();
      audioReady = true;
      if (pr && pr.catch) pr.catch(function () { audioReady = false; });
    } catch (e) {}
  }
  function playSound(key, url) {
    if (!url || lastSound === key) return;
    lastSound = key;
    var a = $('g-audio');
    try {
      a.src = url;
      var pr = a.play();
      if (pr && pr.catch) pr.catch(function () {});
    } catch (e) {}
  }
  function stopAudio() {
    try { $('g-audio').pause(); } catch (e) {}
  }
  document.addEventListener('click', unlockAudio, true);

  $('code').addEventListener('input', function () {
    this.value = this.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  });

  function showError(msg) {
    $('join-error').textContent = msg;
    $('join-error').classList.toggle('hidden', !msg);
  }

  var cats = [], lengths = {}, voiceAvailable = false, roundCounts = { solo: 2, multi: 2 };
  var myAnswer = { qid: null, choice: null };
  var myBet = { key: null, amount: null };
  var buzzedFor = null;   // wibracja po odsłonięciu tylko raz na pytanie
  var stealBuzz = null, bombBuzz = null, introSnd = null, finalSnd = false;
  function sfxOn(s) { return !!(window.Sfx && s.settings && s.settings.sfx !== false); }
  document.addEventListener('click', function () { if (window.Sfx) Sfx.unlock(); });
  var LETTERS = ['A', 'B', 'C', 'D'];
  var COLORS_A = ['#1e63c4', '#f07d00', '#2e9e44', '#f5c400'];

  function enterRoom(res) {
    me.playerId = res.playerId;
    me.code = res.code;
    if (res.categories) cats = res.categories;
    if (res.lengths) lengths = res.lengths;
    if (res.roundCounts) roundCounts = res.roundCounts;
    voiceAvailable = !!res.voiceAvailable;
    setSession({ code: res.code, token: res.token });
    var g = res.state.game;
    if (g && g.question && res.myChoice !== null && res.myChoice !== undefined) myAnswer = { qid: g.question.id, choice: res.myChoice };
    if (g && g.bet && res.myBet !== null && res.myBet !== undefined) myBet = { key: betKey(g), amount: res.myBet };
    renderState(res.state);
  }

  function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  function myPlayer() {
    var p = null;
    if (lastState) lastState.players.forEach(function (x) { if (x.id === me.playerId) p = x; });
    return p;
  }
  function isHost() { return lastState && lastState.hostId === me.playerId; }
  function betKey(g) { return g.round.index + '-' + g.questionNo; }

  function playerOf(s, id) {
    for (var i = 0; i < s.players.length; i++) if (s.players[i].id === id) return s.players[i];
    return null;
  }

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
    if (host) renderSettings(st, s.players.length);
    var names = [];
    cats.forEach(function (c) { if (st.categories.indexOf(c.id) >= 0) names.push(c.icon + ' ' + c.name); });
    $('guest-settings').textContent = host ? '' : 'Kategorie: ' + (names.length ? names.join(', ') : 'wszystkie') +
      ' · pytań na rundę: ' + perOf(st);
    renderWhere($('where-lobby'), p.remote);
    $('where-lobby-box').classList.toggle('hidden', !!s.solo);
    $('me-sub').textContent = s.solo ? 'Gra solo na telefonie' + (p.device ? ' · ' + p.device : '') : $('me-sub').textContent;
    $('lobby-info').textContent = s.solo ? 'Wybierz kategorie i długość, potem naciśnij Start.' :
      'Jesteś w grze! Graczy: ' + s.players.length + '. ' +
      (host ? 'Gdy wszyscy dołączą, naciśnij Start.' : 'Czekamy, aż host wystartuje grę.');
  }

  // ---------- ustawienia hosta ----------
  /** Liczba rund: „Odsłanianie” (opcja hosta) odpada też, gdy w wybranych kategoriach nie ma pytań z obrazkiem. */
  function roundCount(n, selected, uncover) {
    var r = n > 1 ? roundCounts.multi : roundCounts.solo;
    var imgs = cats.some(function (c) { return c.images > 0 && (!selected || !selected.length || selected.indexOf(c.id) >= 0); });
    return imgs && uncover ? r : r - 1;
  }
  var PER_MIN = 1, PER_MAX = 15;
  function perOf(st) { return st && st.perRound ? st.perRound : ((lengths[st && st.length] || {}).perRound || 5); }
  function renderSettings(st, nPlayers) {
    $('cat-list').innerHTML = cats.map(function (c) {
      return '<button type="button" class="chip' + (st.categories.indexOf(c.id) >= 0 ? ' on' : '') + '" data-cat="' + c.id + '">' +
        c.icon + ' ' + esc(c.name) + ' <small>(' + c.count + ')</small></button>';
    }).join('');
    var html = '';
    Object.keys(lengths).forEach(function (k) {
      html += '<button type="button" data-len="' + k + '" class="' + (perOf(st) === lengths[k].perRound ? 'on' : '') + '">' +
        esc(lengths[k].name) + '<br><small>' + lengths[k].perRound + ' na rundę</small></button>';
    });
    $('len-list').innerHTML = html;
    var per = perOf(st), rc = roundCount(nPlayers, st.categories, st.uncover);
    if (document.activeElement !== $('per-input')) $('per-input').value = per;
    $('per-minus').disabled = per <= PER_MIN;
    $('per-plus').disabled = per >= PER_MAX;
    $('per-total').textContent = rc + (rc >= 2 && rc <= 4 ? ' rundy' : ' rund') + ' × ' + per + ' = ' + rc * per + ' pytań';
    $('voice-box').classList.toggle('hidden', !voiceAvailable);
    $('voice-btn').textContent = st.voice ? '🔊 Lektor czyta pytania: TAK' : '🔇 Lektor czyta pytania: NIE';
    $('voice-btn').classList.toggle('on', !!st.voice);
    $('sfx-btn').textContent = st.sfx !== false ? '🔔 Efekty dźwiękowe: TAK' : '🔕 Efekty dźwiękowe: NIE';
    $('sfx-btn').classList.toggle('on', st.sfx !== false);
    $('uncover-btn').textContent = st.uncover ? '🧩 Runda „Odsłanianie”: TAK' : '🧩 Runda „Odsłanianie”: NIE';
    $('uncover-btn').classList.toggle('on', !!st.uncover);
  }
  function sendSettings(change) {
    var st = lastState.settings;
    var next = { categories: st.categories.slice(), perRound: perOf(st), voice: st.voice, sfx: st.sfx !== false, uncover: !!st.uncover };
    if (change.voice) next.voice = !st.voice;
    if (change.sfx) next.sfx = !next.sfx;
    if (change.uncover) next.uncover = !next.uncover;
    if (change.cat) {
      var i = next.categories.indexOf(change.cat);
      if (i >= 0) next.categories.splice(i, 1); else next.categories.push(change.cat);
    }
    if (change.len) next.perRound = lengths[change.len].perRound;
    if (change.per !== undefined) next.perRound = Math.max(PER_MIN, Math.min(PER_MAX, change.per));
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
  $('per-minus').addEventListener('click', function () { sendSettings({ per: perOf(lastState.settings) - 1 }); });
  $('per-plus').addEventListener('click', function () { sendSettings({ per: perOf(lastState.settings) + 1 }); });
  $('per-input').addEventListener('change', function () {
    var n = parseInt($('per-input').value, 10);
    if (isNaN(n)) { $('per-input').value = perOf(lastState.settings); return; }
    sendSettings({ per: n });
  });
  $('per-input').addEventListener('keydown', function (ev) { if (ev.keyCode === 13) $('per-input').blur(); });
  $('voice-btn').addEventListener('click', function () { sendSettings({ voice: true }); });
  $('sfx-btn').addEventListener('click', function () { sendSettings({ sfx: true }); });
  $('uncover-btn').addEventListener('click', function () { sendSettings({ uncover: true }); });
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

  // Pasek czasu na telefonie (tylko zdalnie): CSS transition do zera.
  var timerKey = null;

  // runda „Odsłanianie”: kafelki nad obrazkiem (gracz zdalny)
  var tilesFor = null, tilesTick = null;
  function renderTiles(q, reveal, paused) {
    var t = q.tiles;
    clearInterval(tilesTick);
    if (!t) { $('g-tiles').innerHTML = ''; tilesFor = null; return; }
    if (tilesFor !== q.id) {
      tilesFor = q.id;
      var html = '';
      for (var i = 0; i < t.cols * t.rows; i++) {
        var x = i % t.cols, y = Math.floor(i / t.cols);
        html += '<div class="tile' + ((x + y) % 2 ? ' alt' : '') + '" id="gt' + i + '" style="left:' + (100 * x / t.cols) + '%;top:' +
          (100 * y / t.rows) + '%">?</div>';
      }
      $('g-tiles').innerHTML = html;
    }
    var start = Date.now() - (q.limitMs - q.remainingMs);
    function upd() {
      var el = reveal ? Infinity : (q.reading || paused ? q.limitMs - q.remainingMs : Date.now() - start);
      for (var j = 0; j < t.order.length; j++) {
        var d = $('gt' + t.order[j]);
        if (d) d.classList.toggle('off', el >= (j + 1) * t.stepMs);
      }
    }
    upd();
    if (!reveal && !paused && !q.reading) tilesTick = setInterval(upd, 250);
  }
  function renderTimer(q, paused) {
    var bar = $('g-bar');
    var key = q.id + '|' + q.reading + '|' + paused + '|' + q.remainingMs;
    if (timerKey === key) return;
    timerKey = key;
    var frac = q.limitMs ? Math.max(0, Math.min(1, q.remainingMs / q.limitMs)) : 0;
    bar.style.transition = 'none';
    bar.style.transform = 'scaleX(' + frac + ')';
    if (q.reading || paused || !q.remainingMs) return;
    bar.offsetWidth; // wymuś przeliczenie przed animacją
    bar.style.transition = 'transform ' + q.remainingMs + 'ms linear';
    bar.style.transform = 'scaleX(0)';
  }
  function answerLabel(q, c) {
    return LETTERS[c] + (q.answers && q.answers[c] ? ' – ' + q.answers[c] : '');
  }
  function scoreList(s) {
    var list = s.players.slice().sort(function (a, b) { return b.score - a.score; });
    return '<ol class="g-list">' + list.map(function (x) {
      return '<li' + (x.id === me.playerId ? ' class="mine"' : '') + '><span>' + esc(x.emoji + ' ' + x.name) +
        (x.remote ? ' 🌍' : '') + '</span><b>' + fmt(x.score) + '</b></li>';
    }).join('') + '</ol>';
  }

  function renderGame(s, p) {
    show('s-game');
    var g = s.game;
    var host = s.hostId === me.playerId;
    var remote = !!p.remote;
    $('g-me').textContent = p.emoji + ' ' + p.name;
    $('g-score').textContent = fmt(p.score) + ' pkt';
    $('g-where').textContent = remote ? '🌍 zdalnie' : '📺 przy ekranie';
    $('g-where').classList.toggle('on', remote);
    $('g-where').classList.toggle('hidden', !!s.solo);
    var answering = false;
    var look = remote ? '' : 'Patrz na ekran. ';
    var extra = '';

    if (g.phase === 'intro') {
      finalSnd = false;
      if (remote && sfxOn(s) && introSnd !== g.round.index) { introSnd = g.round.index; Sfx.play('intro'); }
      setMsg(g.round.icon, 'Runda ' + (g.round.index + 1) + ': ' + g.round.name, g.round.desc +
        (g.melt ? ' Topnienie: ' + fmt(g.melt.rate) + ' pkt/s, dobra odpowiedź: +' + fmt(g.melt.bonus) + ' pkt.' : ''));
    } else if (g.phase === 'bet') {
      var bt = g.bet;
      var mine = bt.done.indexOf(me.playerId) >= 0;
      var myAmt = myBet.key === betKey(g) ? myBet.amount : null;
      var have = Math.max(0, p.score);
      if (mine || myAmt !== null) {
        setMsg('🎲', 'Obstawione!',
          (myAmt !== null ? 'Stawka: ' + fmt(Math.min(myAmt, have)) + ' pkt. ' : '') + 'Czekaj na pytanie… ' + look);
      } else {
        setMsg('🎲', 'Ile ryzykujesz?', 'Następne pytanie: ' + bt.categoryIcon + ' ' + bt.category + '. Masz ' + fmt(have) + ' pkt.' +
          (have ? '' : ' Nie masz punktów do obstawienia.'));
        // stałe kwoty; gdy masz mniej, ostatni przycisk to „Va banque!” za wszystko, a większe kwoty znikają
        var html = '';
        for (var bi = 0; bi < bt.steps.length; bi++) {
          var amt = bt.steps[bi];
          if (amt === 0) { html += '<button class="btn g-betbtn" type="button" data-bet="0"><b>0 pkt</b> · bez ryzyka</button>'; if (!have) break; continue; }
          if (amt >= have) { html += '<button class="btn g-betbtn" type="button" data-bet="' + amt + '"><b>Va banque!</b> · ' + fmt(have) + ' pkt</button>'; break; }
          html += '<button class="btn g-betbtn" type="button" data-bet="' + amt + '"><b>' + fmt(amt) + ' pkt</b></button>';
        }
        extra = '<div class="g-bets">' + html + '</div>';
      }
    } else if (g.phase === 'question') {
      var q = g.question;
      var done = q.answered.indexOf(me.playerId) >= 0;
      var iAmOut = g.melt && g.melt.out.indexOf(me.playerId) >= 0;
      var bh = g.bombHolderId ? playerOf(s, g.bombHolderId) : null;
      if (iAmOut) {
        setMsg('💀', 'Odpadasz z finału', 'Kibicuj reszcie! ' + look);
      } else if (bh && g.bombHolderId !== me.playerId) {
        setMsg('💣', 'Odpowiada: ' + bh.emoji + ' ' + bh.name, 'Bombę ma ktoś inny, więc teraz kibicujesz. ' + look);
      } else if (q.reading) {
        setMsg('🔊', remote ? 'Lektor czyta…' : 'Słuchaj pytania…', look + 'Przyciski pojawią się po przeczytaniu.');
        if (remote) playSound('q' + q.id, q.readUrl);
      } else if (!done) {
        answering = !g.paused;
        if (g.paused) setMsg('⏸', 'Pauza', 'Za chwilę gramy dalej.');
      } else {
        var c = myAnswer.qid === q.id ? myAnswer.choice : null;
        setMsg(c !== null ? '<span class="g-chosen" style="background:' + COLORS_A[c] + '">' + LETTERS[c] + '</span>' : '✔',
          'Odpowiedź wysłana!', remote && c !== null ? answerLabel(q, c) : 'Czekaj na resztę… ' + look);
      }
    } else if (g.phase === 'reveal') {
      var r = null;
      (g.question.results || []).forEach(function (x) { if (x.playerId === me.playerId) r = x; });
      var place = placeOf(s, me.playerId) + '. miejsce z ' + s.players.length;
      var minus = r && r.points < 0 ? ' −' + fmt(-r.points) : '';
      if (r && r.out) setMsg('💀', 'Odpadasz z finału!', 'Twoje punkty się roztopiły. ' + place);
      else if (g.melt && g.melt.out.indexOf(me.playerId) >= 0) setMsg('💀', 'Poza finałem', place);
      else if (r && g.melt) setMsg(r.correct ? '✅' : r.choice === null ? '⌛' : '❌', (r.correct ? 'Dobrze! ' : r.choice === null ? 'Brak odpowiedzi ' : 'Źle! ') + (r.points >= 0 ? '+' : '−') + fmt(Math.abs(r.points)) +
        (r.melted !== undefined ? ' (⏱ −' + fmt(r.melted) + (r.bonus ? ', ✅ +' + fmt(r.bonus) : '') + ')' : ''), place);
      else if (!r && g.question.bomb && g.question.bomb.fromId !== me.playerId) setMsg('👀', fmt(p.score) + ' pkt', place);
      else if (!r || r.choice === null) setMsg('⌛', 'Brak odpowiedzi' + minus, 'Czas minął. ' + place);
      else if (r.correct) setMsg('✅', 'Dobrze! +' + fmt(r.points), place);
      else setMsg('❌', 'Źle!' + minus, 'Poprawna: ' + answerLabel(g.question, g.question.correct) + '. ' + place);
      if (remote) {
        if (r && r.correct) extra += '<p class="g-good">' + esc(answerLabel(g.question, g.question.correct)) + '</p>';
        if (g.question.comment) extra += '<p class="g-comment">„' + esc(g.question.comment) + '”</p>';
        if (g.question.fact) extra += '<p class="g-fact">💡 ' + esc(g.question.fact) + '</p>';
        playSound('c' + g.question.id, g.question.commentUrl);
      }
      var bm = g.question.bomb;
      if (bm) {
        var bv = playerOf(s, bm.victimId), bfrom = playerOf(s, bm.fromId);
        var bfn = bfrom ? bfrom.emoji + ' ' + bfrom.name : '';
        if (bm.pending && bm.fromId === me.playerId) {
          setMsg('💣', 'Dobrze! +' + fmt(r ? r.points : 0) + '. Komu podać bombę?', 'Wybierz gracza:');
          extra = '<div class="g-steal">' + bm.options.map(function (id) {
            var v = playerOf(s, id);
            return v ? '<button class="btn g-victim" type="button" data-p="' + esc(id) + '">' + esc(v.emoji + ' ' + v.name) + ' · ' + fmt(v.score) + ' pkt</button>' : '';
          }).join('') + '</div>' + extra;
        } else if (bm.pending) {
          extra = '<p class="g-comment">💣 ' + esc(bfn) + ' wybiera, komu podać bombę…</p>' + extra;
        } else if (bm.exploded && bm.victimId === me.playerId) {
          setMsg('💥', 'BUM! Bomba wybuchła u ciebie', '−' + fmt(bm.amount) + ' pkt. ' + place);
        } else {
          if (bm.passed && bm.fromId === me.playerId) extra = '<p class="g-good">💣 Bomba podana dalej. Uff!</p>' + extra;
          if (bm.exploded && bv) extra = '<p class="g-comment">💥 Bomba wybuchła u: ' + esc(bv.emoji + ' ' + bv.name) + '</p>' + extra;
          if (bm.exploded && !bm.roundEnd && bm.holderId === me.playerId) extra = '<p class="g-comment">💣 Nowa bomba trafia do ciebie! W następnym pytaniu odpowiadasz tylko ty.</p>' + extra;
          else if (bm.passed && bm.holderId === me.playerId) setMsg('💣', bfn + ' podaje ci bombę!', 'W następnym pytaniu odpowiadasz tylko ty. ' + place);
          else if (bm.holderId === me.playerId && !(bm.exploded && bm.roundEnd)) extra = '<p class="g-comment">💣 Bomba nadal u ciebie. W następnym pytaniu znowu odpowiadasz.</p>' + extra;
        }
        var bkey = g.question.id + ':' + (bm.pending ? 'p' : bm.holderId);
        if (bombBuzz !== bkey && ((bm.pending && bm.fromId === me.playerId) || (!bm.pending && (bm.holderId === me.playerId || bm.victimId === me.playerId)))) {
          bombBuzz = bkey; vibrate([300, 100, 300]);
        }
      }
      var st = g.question.steal;
      if (st) {
        var thief = playerOf(s, st.thiefId), victim = playerOf(s, st.victimId);
        var tn = thief ? thief.emoji + ' ' + thief.name : '';
        if (st.pending && st.thiefId === me.playerId) {
          setMsg('🦹', 'Kradniesz!', 'Wybierz, komu zabrać 500 punktów:');
          extra = '<div class="g-steal">' + st.options.map(function (id) {
            var v = playerOf(s, id);
            return v ? '<button class="btn g-victim" type="button" data-v="' + esc(id) + '">' + esc(v.emoji + ' ' + v.name) + ' · ' + fmt(v.score) + ' pkt</button>' : '';
          }).join('') + '</div>' + extra;
          if (stealBuzz !== g.question.id) { stealBuzz = g.question.id; vibrate([60, 40, 60, 40, 60]); }
        } else if (st.pending) {
          extra = '<p class="g-comment">🦹 ' + esc(tn) + ' wybiera, komu ukraść punkty…</p>' + extra;
        } else if (victim && st.victimId === me.playerId) {
          setMsg('😱', 'Okradziono cię!', tn + ' zabiera ci ' + fmt(st.amount) + ' pkt. ' + place);
        } else if (victim && st.thiefId === me.playerId) {
          setMsg('💰', 'Łup: +' + fmt(st.amount) + ' pkt', 'Okradasz: ' + victim.emoji + ' ' + victim.name + '. ' + place);
        } else if (victim) {
          extra = '<p class="g-comment">🦹 ' + esc(tn) + ' okrada: ' + esc(victim.emoji + ' ' + victim.name) + '</p>' + extra;
        }
      }
      if (buzzedFor !== g.question.id) {
        buzzedFor = g.question.id;
        if (r) vibrate(r.correct ? [40, 60, 40] : 200);
        if (remote && sfxOn(s)) Sfx.play(bm && bm.exploded ? 'boom' : r && r.out ? 'out' : r && r.correct ? 'good' : 'bad');
      }
    } else if (g.phase === 'ranking') {
      setMsg('📊', placeOf(s, me.playerId) + '. miejsce', fmt(p.score) + ' punktów. ' + (remote ? '' : 'Patrz na ekran!'));
      if (remote) extra = scoreList(s);
    } else if (g.phase === 'final') {
      var pl = placeOf(s, me.playerId);
      if (remote && sfxOn(s) && !finalSnd) { finalSnd = true; Sfx.play('fanfare'); }
      setMsg(pl === 1 ? '🏆' : pl === 2 ? '🥈' : pl === 3 ? '🥉' : '🎉', 'Koniec gry! ' + pl + '. miejsce', fmt(p.score) + ' punktów');
      var mine = (g.awards || []).filter(function (a) { return a.playerId === me.playerId; });
      if (mine.length && !remote) extra = '<div class="g-titles">' + mine.map(function (a) {
        return '<p>🏅 ' + esc(a.title) + (a.detail ? ' · ' + esc(a.detail) : '') + '</p>';
      }).join('') + '</div>';
      if (remote) extra = scoreList(s) + (g.awards || []).map(function (a) {
        var ap = null;
        s.players.forEach(function (x) { if (x.id === a.playerId) ap = x; });
        // solo: sam wynik („8 z 10”), przy kilku graczach: kto i wynik
        var who = s.players.length > 1 ? ap.emoji + ' ' + ap.name + (a.detail ? ' · ' + a.detail : '') : (a.detail || ap.name);
        return ap ? '<p class="g-fact"><b>' + esc(a.title) + ':</b> ' + esc(who) + '</p>' : '';
      }).join('');
    }
    $('g-extra').innerHTML = extra;
    $('g-bomb').classList.toggle('hidden', g.bombHolderId !== me.playerId || g.phase === 'reveal');

    // treść pytania i odpowiedzi na telefonie (gra zdalna)
    var q2 = g.question;
    var showQ = remote && q2 && (g.phase === 'question' || g.phase === 'reveal');
    $('g-q').classList.toggle('hidden', !showQ);
    $('s-game').classList.toggle('remote', remote);
    if (showQ) {
      $('g-cat').textContent = (q2.categoryIcon || '') + ' ' + (q2.category || '');
      $('g-qtext').textContent = q2.text;
      var qi = $('g-qimg');
      if (q2.image) { var src = '/img/' + q2.image; if (qi.getAttribute('src') !== src) qi.setAttribute('src', src); }
      $('g-qimgbox').classList.toggle('hidden', !q2.image);
      renderTiles(q2, g.phase === 'reveal', g.paused);
      $('g-timer').classList.toggle('hidden', g.phase !== 'question');
      if (g.phase === 'question') renderTimer(q2, g.paused);
    } else clearInterval(tilesTick);
    var texts = $('g-answer').querySelectorAll('.atext');
    for (var k = 0; k < texts.length; k++) {
      var aimg = remote && q2 && q2.answerImages ? q2.answerImages[k] : '';
      if (aimg) { if (texts[k].getAttribute('data-img') !== aimg) texts[k].innerHTML = '<img src="/img/' + esc(aimg) + '" alt="">'; }
      else texts[k].textContent = remote && q2 && q2.answers ? q2.answers[k] : '';
      texts[k].setAttribute('data-img', aimg);
    }
    $('g-answer').classList.toggle('hidden', !answering);
    $('g-msg').classList.toggle('hidden', answering);

    // pasek hosta
    $('host-bar').classList.toggle('hidden', !host);
    if (host) {
      var canNext = g.phase === 'intro' || g.phase === 'bet' || g.phase === 'reveal' || g.phase === 'ranking' || g.phase === 'final';
      $('h-next').disabled = !canNext;
      $('h-next').textContent = g.phase === 'final' ? '🔁 Nowa gra' :
        g.phase === 'ranking' && g.isLastRound ? 'Wyniki końcowe ▶' : 'Dalej ▶';
      $('h-pause').disabled = !(g.phase === 'question' || g.phase === 'intro');
      $('h-pause').textContent = g.paused ? '▶ Wznów' : '⏸ Pauza';
      $('h-end').textContent = g.phase === 'final' ? '⏹ Do lobby' : '⏹ Zakończ';
    }
  }

  $('g-answer').addEventListener('click', function (ev) {
    var b = ev.target.closest ? ev.target.closest('[data-c]') : ev.target;
    var c = b ? b.getAttribute('data-c') : null;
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
    var mp = myPlayer();
    setMsg('<span class="g-chosen" style="background:' + COLORS_A[myAnswer.choice] + '">' + LETTERS[myAnswer.choice] + '</span>',
      'Odpowiedź wysłana!', mp && mp.remote ? answerLabel(lastState.game.question, myAnswer.choice) : 'Czekaj na resztę… Patrz na ekran.');
  });

  $('g-extra').addEventListener('click', function (ev) {
    var bb = ev.target.closest ? ev.target.closest('[data-bet]') : null;
    if (bb && lastState && lastState.game && lastState.game.bet) {
      var amount = parseInt(bb.getAttribute('data-bet'), 10);
      myBet = { key: betKey(lastState.game), amount: amount };
      vibrate(50);
      socket.emit('player:bet', { amount: amount }, function (res) {
        if (res && res.error) myBet = { key: null, amount: null };
        if (lastState) renderState(lastState);
      });
      renderState(lastState);
      return;
    }
    var pb = ev.target.closest ? ev.target.closest('[data-p]') : null;
    if (pb) {
      vibrate(50);
      var pbs = $('g-extra').querySelectorAll('[data-p]');
      for (var k = 0; k < pbs.length; k++) pbs[k].disabled = true;
      socket.emit('player:pass', { targetId: pb.getAttribute('data-p') }, function (res) {
        if (res && res.error) { for (var j = 0; j < pbs.length; j++) pbs[j].disabled = false; }
      });
      return;
    }
    var b = ev.target.closest ? ev.target.closest('[data-v]') : null;
    if (!b) return;
    vibrate(50);
    var bs = $('g-extra').querySelectorAll('[data-v]');
    for (var i = 0; i < bs.length; i++) bs[i].disabled = true;
    socket.emit('player:steal', { victimId: b.getAttribute('data-v') }, function (res) {
      if (res && res.error) { for (var j = 0; j < bs.length; j++) bs[j].disabled = false; }
    });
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
    socket.emit('player:join', { code: code, name: name, emoji: choice.emoji, color: choice.color, remote: choice.remote, model: model }, function (res) {
      $('join-btn').disabled = false;
      if (res.error) return showError(res.error);
      setJSON(localStorage, KEY_PROFILE, { name: name, emoji: choice.emoji, color: choice.color, remote: choice.remote });
      vibrate(60);
      enterRoom(res);
    });
  });

  $('solo-btn').addEventListener('click', function () {
    var name = $('name').value.trim();
    if (!name) return showError('Wpisz swoje imię.');
    showError('');
    $('solo-btn').disabled = true;
    socket.emit('player:solo', { name: name, emoji: choice.emoji, color: choice.color, model: model }, function (res) {
      $('solo-btn').disabled = false;
      if (res.error) return showError(res.error);
      setJSON(localStorage, KEY_PROFILE, { name: name, emoji: choice.emoji, color: choice.color, remote: choice.remote });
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
      choice.remote = !!local.remote;
      renderWhere($('where'), choice.remote);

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
  // nowa wersja na serwerze (po wdrożeniu) → wczytaj świeży kod strony
  var bootVersion = null;
  socket.on('version', function (v) {
    if (bootVersion && v && v !== bootVersion) location.reload();
    else bootVersion = v;
  });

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
