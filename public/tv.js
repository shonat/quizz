/* Ekran TV. Pisane ostrożnie (ES2017, bez ?. i ??), bo TV Bro to stary WebView. */
(function () {
  'use strict';
  var TV_KEY = 'quiz.tvToken';
  var socket = io({ autoConnect: false });
  var $ = function (id) { return document.getElementById(id); };
  var state = null;
  try { localStorage.setItem('quiz.role', 'screen'); } catch (e) {}

  function store(key, val) {
    try { if (val === null) localStorage.removeItem(key); else localStorage.setItem(key, val); } catch (e) {}
  }
  function load(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function hello() {
    socket.emit('tv:hello', { tvToken: load(TV_KEY) }, function (res) {
      store(TV_KEY, res.tvToken);
      $('code').textContent = res.code;
      $('addr').textContent = res.host;
      $('rules-addr').textContent = res.host + '/zasady';
      $('qr').innerHTML = res.qr;
      cats = res.categories || [];
      voiceAvailable = !!res.voiceAvailable;
      lengths = res.lengths || {};
      roundCounts = res.roundCounts || roundCounts;
      shownKey = '';
      render(res.state);
    });
  }

  var cats = [], lengths = {}, voiceAvailable = false, roundCounts = { solo: 2, multi: 2 };

  // ---------- lektor: odtwarzanie nagrań z serwera ----------
  var voice = $('voice');
  var soundOk = false, lastSound = '';
  function silentWav() {
    // 0,1 s ciszy (8 kHz, 8 bit) – do odblokowania dźwięku po pierwszym OK/kliknięciu
    var n = 800, bytes = [], i;
    function u32(v) { bytes.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255); }
    function u16(v) { bytes.push(v & 255, (v >> 8) & 255); }
    function str(t) { for (var k = 0; k < t.length; k++) bytes.push(t.charCodeAt(k)); }
    str('RIFF'); u32(36 + n); str('WAVE'); str('fmt '); u32(16); u16(1); u16(1); u32(8000); u32(8000); u16(1); u16(8);
    str('data'); u32(n);
    for (i = 0; i < n; i++) bytes.push(128);
    var bin = '';
    for (i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return 'data:audio/wav;base64,' + btoa(bin);
  }
  var SILENT = silentWav();
  function voiceWanted() { return voiceAvailable && state && state.settings && state.settings.voice; }
  function sfxWanted() { return !!(state && state.settings && state.settings.sfx !== false && window.Sfx); }
  function updateSoundHint() {
    var ready = soundOk && (!sfxWanted() || Sfx.ready());
    $('sound-hint').classList.toggle('hidden', ready || !(voiceWanted() || sfxWanted()));
  }
  function unlockSound() {
    if (window.Sfx) { Sfx.unlock(); setTimeout(updateSoundHint, 300); }
    if (soundOk) return;
    try {
      voice.src = SILENT;
      var r = voice.play();
      if (r && r.then) r.then(function () { soundOk = true; updateSoundHint(); }, function () { updateSoundHint(); });
      else { soundOk = true; updateSoundHint(); }
    } catch (e) {}
  }
  function playSound(url) {
    if (!url || url === lastSound) return;
    lastSound = url;
    try {
      voice.src = url;
      var r = voice.play();
      if (r && r.catch) r.catch(function () { soundOk = false; });
    } catch (e) {}
  }
  function stopSound() { try { voice.pause(); } catch (e) {} }
  document.addEventListener('click', unlockSound);
  unlockSound();
  var SCREENS = ['lobby', 'intro', 'question', 'ranking', 'final'];
  var LETTERS = ['A', 'B', 'C', 'D'];
  var shownKey = '';          // co jest aktualnie na ekranie (żeby nie restartować animacji)
  var countdown = null;

  function show(id) {
    for (var i = 0; i < SCREENS.length; i++) $(SCREENS[i]).classList.toggle('hidden', SCREENS[i] !== id);
    $('switch-btn').classList.toggle('hidden', id !== 'lobby');
  }
  function playerById(s, id) {
    for (var i = 0; i < s.players.length; i++) if (s.players[i].id === id) return s.players[i];
    return null;
  }
  function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }

  // ---------- efekty dźwiękowe (reakcja na zmiany stanu) ----------
  var snd = { key: '', answered: 0, steal: '', bomb: '' }, bombTimer = null;
  function sfxEvents(s) {
    var g = s.game;
    Sfx.enabled = sfxWanted();
    var q = g && g.question;
    var ticking = !!(g && g.phase === 'question' && g.bombHolderId && q && !q.reading && !g.paused);
    if (ticking && !bombTimer) bombTimer = setInterval(function () { Sfx.play('bombtick'); }, 520);
    if (!ticking && bombTimer) { clearInterval(bombTimer); bombTimer = null; }
    if (!g) { snd.key = ''; return; }
    var key = g.phase + ':' + (g.round ? g.round.index : '') + ':' + g.questionNo;
    if (key !== snd.key) {
      snd.key = key; snd.answered = 0; snd.steal = ''; snd.bomb = '';
      if (g.phase === 'intro') Sfx.play('intro');
      else if (g.phase === 'bet') Sfx.play('bet');
      else if (g.phase === 'final') Sfx.play('fanfare');
      else if (g.phase === 'reveal' && q) {
        var res = q.results || [], anyGood = false, anyOut = false;
        for (var i = 0; i < res.length; i++) { if (res[i].correct) anyGood = true; if (res[i].out) anyOut = true; }
        if (q.bomb && q.bomb.exploded && !q.bomb.passed) Sfx.play('boom');
        else Sfx.play(anyOut ? 'out' : anyGood ? 'good' : 'bad');
      }
    }
    if (g.phase === 'question' && q) {
      if (q.answered.length > snd.answered) Sfx.play('click');
      snd.answered = q.answered.length;
    }
    if (g.phase === 'reveal' && q && q.bomb) {
      var bs = q.bomb.pending ? 'p' : 'd';
      if (snd.bomb === 'p' && bs === 'd' && q.bomb.passed) {
        Sfx.play('pass');
        if (q.bomb.exploded) setTimeout(function () { Sfx.play('boom'); }, 450);
      }
      snd.bomb = bs;
    }
    if (g.phase === 'reveal' && q && q.steal) {
      var st = q.steal.pending ? 'p' : 'd';
      if (snd.steal === 'p' && st === 'd' && q.steal.victimId) Sfx.play('steal');
      snd.steal = st;
    }
  }

  // ruch myszy albo dotknięcie pokazuje na chwilę przyciski w rogu
  var pointerTimer = null;
  function showCorner() {
    if (!/\bpointer\b/.test(document.body.className)) document.body.className += ' pointer';
    clearTimeout(pointerTimer);
    pointerTimer = setTimeout(function () { document.body.className = document.body.className.replace(/\s*\bpointer\b/g, ''); }, 3000);
  }
  document.addEventListener('mousemove', showCorner);
  document.addEventListener('touchstart', showCorner);

  function render(s) {
    state = s;
    sfxEvents(s);
    var g = s.game;
    var phase = g ? g.phase : 'lobby';
    $('pause').classList.toggle('hidden', !(g && g.paused));
    if (g && g.paused) stopSound();
    updateSoundHint();
    var hint = '';
    if (phase === 'reveal' || phase === 'ranking') hint = 'Host: „Dalej” na telefonie (albo OK na pilocie)';
    if (phase === 'final') hint = 'Host: „Nowa gra” na telefonie (albo OK na pilocie)';
    $('next-hint').textContent = hint;
    document.body.className = document.body.className.replace(/\s*\bingame\b/g, '') + (phase !== 'lobby' ? ' ingame' : '');
    $('next-hint').classList.toggle('hidden', !hint);

    if (phase === 'lobby') { shownKey = 'lobby'; show('lobby'); renderLobby(s); return; }
    if (phase === 'intro') { renderIntro(s, g); return; }
    if (phase === 'bet') { renderBet(s, g); return; }
    if (phase === 'question' || phase === 'reveal') { renderQuestion(s, g); return; }
    if (phase === 'ranking') { renderRanking(s, g); return; }
    if (phase === 'final') { renderFinal(s, g); }
  }

  function renderLobby(s) {
    var html = '';
    var i;
    for (i = 0; i < s.maxPlayers; i++) {
      var p = s.players[i];
      if (!p) { html += '<li class="player empty"></li>'; continue; }
      var sub = p.id === s.hostId ? '<span class="crown">👑 host</span>' : '';
      if (!p.connected) sub += (sub ? ' · ' : '') + 'rozłączony';
      else if (p.device) sub += (sub ? ' · ' : '') + esc(p.device);
      if (p.remote) sub = '🌍 zdalnie' + (sub ? ' · ' + sub : '');
      html += '<li class="player' + (p.connected ? '' : ' offline') + '" style="border-left-color:' + esc(p.color) + '">' +
        '<div class="emoji">' + esc(p.emoji) + '</div>' +
        '<div class="info"><div class="name">' + esc(p.name) + '</div><div class="sub">' + sub + '</div></div></li>';
    }
    $('players').innerHTML = html;
    $('count').textContent = s.players.length + '/' + s.maxPlayers;
    var st = s.settings || {};
    var catNames = [];
    for (i = 0; i < cats.length; i++) if ((st.categories || []).indexOf(cats[i].id) >= 0) catNames.push(cats[i].icon + ' ' + cats[i].name);
    var per = st.perRound || (lengths[st.length] || {}).perRound || 5;
    var len = lengths[st.length] || { name: 'Własna', perRound: per };
    $('settings-line').innerHTML = 'Kategorie: <b>' + (catNames.length ? esc(catNames.join(', ')) : 'wszystkie') + '</b><br>' +
      'Długość: <b>' + esc(len.name) + '</b> (' + roundsText(s.players.length, st.categories, st.uncover) + ' po ' + len.perRound + ' pyt.)' +
      (st.uncover ? '<br>🧩 Z rundą „Odsłanianie”' : '') +
      (voiceAvailable ? '<br>Lektor: <b>' + (st.voice ? 'włączony 🔊' : 'wyłączony') + '</b>' : '');
    $('lobby-hint').textContent = s.players.length === 0 ? 'Czekamy na graczy…' :
      'Host (👑) wybiera ustawienia i startuje grę z telefonu.';
  }

  function renderIntro(s, g) {
    var key = 'intro' + g.round.index;
    if (shownKey === key) return;
    shownKey = key;
    $('intro-icon').textContent = g.round.icon;
    $('intro-no').textContent = 'Runda ' + (g.round.index + 1) + ' z ' + g.round.total;
    $('intro-name').textContent = g.round.name;
    $('intro-desc').textContent = g.round.desc + (g.melt ? ' Topnienie: ' + fmt(g.melt.rate) + ' pkt na sekundę, dobra odpowiedź: +' + fmt(g.melt.bonus) + ' pkt.' : '');
    show('intro');
  }

  // ----- pytanie i odsłonięcie -----
  // ---------- runda „Odsłanianie”: kafelki ----------
  var tilesFor = null;
  function buildTiles(t, qid) {
    if (!t) { $('tiles').innerHTML = ''; tilesFor = null; return; }
    if (tilesFor === qid) return;
    tilesFor = qid;
    var html = '';
    for (var i = 0; i < t.cols * t.rows; i++) {
      var x = i % t.cols, y = Math.floor(i / t.cols);
      html += '<div class="tile' + ((x + y) % 2 ? ' alt' : '') + '" id="tile' + i + '" style="left:' + (100 * x / t.cols) + '%;top:' +
        (100 * y / t.rows) + '%">?</div>';
    }
    $('tiles').innerHTML = html;
  }
  /** Kafelek order[i] znika po (i+1)·stepMs czasu odpowiadania. */
  function updateTiles(t, elapsed) {
    if (!t) return;
    for (var i = 0; i < t.order.length; i++) {
      var el = $('tile' + t.order[i]);
      if (el) el.classList.toggle('off', elapsed >= (i + 1) * t.stepMs);
    }
  }

  function startTimer(q, paused) {
    var bar = $('timer-bar');
    var frac = q.limitMs ? q.remainingMs / q.limitMs : 0;
    var end = Date.now() + q.remainingMs;
    bar.style.webkitTransition = 'none'; bar.style.transition = 'none';
    bar.style.webkitTransform = 'scaleX(' + frac + ')'; bar.style.transform = 'scaleX(' + frac + ')';
    bar.classList.toggle('low', q.remainingMs < 5000);
    clearInterval(countdown);
    var lastSec = null;
    function tick() {
      var left = Math.max(0, end - Date.now());
      var sec = Math.ceil(left / 1000);
      $('timer-num').textContent = sec;
      if (!paused && left > 0 && sec <= 5 && sec !== lastSec && !(state && state.game && state.game.bombHolderId)) Sfx.play('tick');
      lastSec = sec;
      updateTiles(q.tiles, q.limitMs - left);
      if (left < 5000) bar.classList.add('low');
      if (!left) clearInterval(countdown);
    }
    tick();
    if (paused || !q.remainingMs) return;
    bar.offsetWidth; // wymuszenie przeliczenia przed animacją
    var tr = 'transform ' + q.remainingMs + 'ms linear';
    bar.style.webkitTransition = '-webkit-' + tr; bar.style.transition = tr;
    bar.style.webkitTransform = 'scaleX(0)'; bar.style.transform = 'scaleX(0)';
    countdown = setInterval(tick, 250);
  }
  function stopTimer() { clearInterval(countdown); }

  function renderBet(s, g) {
    var b = g.bet;
    var key = 'b' + g.round.index + '-' + g.questionNo;
    if (shownKey !== key) {
      shownKey = key;
      show('question');
      $('q-round').textContent = g.round.icon + ' ' + g.round.name + ' · pytanie ' + g.questionNo + '/' + g.questionsInRound;
      $('q-cat').textContent = '';
      $('q-text').innerHTML = '🎲 Ile ryzykujecie?<div class="bet-cat">Kategoria: ' + esc(b.categoryIcon + ' ' + b.category) + '</div>' +
        '<div class="bet-sub">Obstawcie na telefonach 0, 250, 500, 750 albo ' + fmt(b.maxStake || 1000) + ' pkt (nie więcej, niż macie)</div>';
      $('q-text').classList.remove('long');
      $('q-imgbox').classList.add('hidden');
      $('q-body').classList.remove('has-img');
      $('question').classList.remove('has-img-q');
      $('question').classList.remove('ans-img-q');
      $('answers').innerHTML = '';
      $('reveal-box').classList.add('hidden');
      $('timer').classList.remove('hidden');
      startTimer(b, false);
    }
    var html = '';
    for (var i = 0; i < s.players.length; i++) {
      var p = s.players[i];
      var mark = b.done.indexOf(p.id) >= 0 ? '<div class="mark">✔</div>' : '';
      html += '<li class="chip' + (p.connected ? '' : ' offline') + '" style="border-bottom-color:' + esc(p.color) + '">' + mark +
        '<div class="e">' + esc(p.emoji) + '</div><div class="n">' + (p.remote ? '🌍' : '') + esc(p.name) + '</div><div class="sc">' + fmt(p.score) + '</div></li>';
    }
    $('strip').innerHTML = html;
  }

  function renderQuestion(s, g) {
    var q = g.question;
    var reveal = g.phase === 'reveal';
    var st = reveal && q.steal ? q.steal : null;
    var key = 'q' + q.id + (q.reading ? 'R' : '') + (reveal ? 'r' : '') + (g.paused ? 'p' : '') + (st ? (st.pending ? 's' : 'S') : '') +
      (reveal && q.bomb ? (q.bomb.pending ? 'b' : 'B') : '');
    var i;
    if (shownKey !== key) {
      shownKey = key;
      lastSound = '';
      show('question');
      var bh = !reveal && g.bombHolderId ? playerById(s, g.bombHolderId) : null;
      $('q-round').textContent = g.round.icon + ' ' + g.round.name + ' · pytanie ' + g.questionNo + '/' + g.questionsInRound +
        (bh ? '  ·  💣 odpowiada: ' + bh.emoji + ' ' + bh.name : '');
      $('q-cat').textContent = q.categoryIcon + ' ' + q.category;
      $('q-text').textContent = q.text;
      $('q-text').classList.toggle('long', q.text.length > 90);
      if (q.image) { $('q-img').src = '/img/' + q.image; $('q-imgbox').classList.remove('hidden'); }
      else $('q-imgbox').classList.add('hidden');
      $('q-body').classList.toggle('has-img', !!q.image);
      $('question').classList.toggle('has-img-q', !!q.image);
      $('question').classList.toggle('ans-img-q', !!q.answerImages);
      buildTiles(q.tiles, q.id);
      if (reveal) updateTiles(q.tiles, Infinity);
      var html = '';
      for (i = 0; i < 4 && q.answers; i++) {
        var img = q.answerImages && q.answerImages[i] ? '<img src="/img/' + esc(q.answerImages[i]) + '" alt="">' : '';
        html += '<div class="ans a' + i + (reveal && i === q.correct ? ' correct' : '') + '"><span class="badge">' + LETTERS[i] + '</span>' +
          img + '<span>' + esc(q.answers[i]) + '</span><span class="who" id="who' + i + '"></span></div>';
      }
      if (q.reading) html = '<div class="ans a0"></div><div class="ans a1"></div><div class="ans a2"></div><div class="ans a3"></div>';
      $('answers').innerHTML = html;
      $('answers').classList.toggle('revealed', reveal);
      $('answers').classList.toggle('reading', !!q.reading);
      $('reveal-box').classList.toggle('hidden', !reveal);
      $('timer').classList.toggle('hidden', reveal);
      if (reveal) {
        stopTimer();
        $('comment').textContent = q.comment || '';
        $('fact').textContent = q.fact ? '💡 ' + q.fact : '';
        if (q.credit) $('fact').textContent += (q.fact ? '  ·  ' : '') + q.credit;
        if (st) $('fact').textContent = stealText(s, st);
        if (q.bomb && bombText(s, q.bomb)) $('fact').textContent = bombText(s, q.bomb);
        $('reveal-box').classList.toggle('boom', !!(q.bomb && q.bomb.exploded));
        for (i = 0; i < (q.results || []).length; i++) {
          var r = q.results[i], p = playerById(s, r.playerId);
          if (p && r.choice !== null) $('who' + r.choice).textContent += p.emoji;
        }
        (g.nextImages || []).forEach(function (src) { var pre = new Image(); pre.src = '/img/' + src; });
      } else {
        startTimer(q, g.paused || q.reading);
        if (q.reading) $('timer-num').textContent = '🔊';
      }
    }
    if (!g.paused && q.reading && q.readUrl) playSound(q.readUrl);
    if (reveal && q.commentUrl) playSound(q.commentUrl);
    renderStrip(s, g);
  }

  /** Liczba rund: „Odsłanianie” (opcja hosta) odpada też, gdy w wybranych kategoriach nie ma pytań z obrazkiem. */
  function roundCount(n, selected, uncover) {
    var r = n > 1 ? roundCounts.multi : roundCounts.solo;
    var imgs = cats.some(function (c) { return c.images > 0 && (!selected || !selected.length || selected.indexOf(c.id) >= 0); });
    return imgs && uncover ? r : r - 1;
  }
  function roundsText(n, selected, uncover) {
    var r = roundCount(n, selected, uncover);
    return r + (r >= 2 && r <= 4 ? ' rundy' : ' rund');
  }

  function bombText(s, b) {
    var from = playerById(s, b.fromId), to = playerById(s, b.holderId), v = playerById(s, b.victimId);
    var name = function (p) { return p ? p.emoji + ' ' + p.name : ''; };
    if (b.pending) return '💣 ' + name(from) + ' wybiera na telefonie, komu podać bombę…';
    var t = b.passed ? '💣 ' + name(from) + ' podaje bombę: ' + name(b.exploded ? v : to) + (b.auto ? ' (los)' : '') : '';
    if (b.exploded) return (t ? t + '  ·  ' : '') + '💥 BUM! ' + name(v) + ' traci ' + fmt(b.amount) + ' pkt' +
      (b.roundEnd ? ' (koniec rundy)' : '  ·  nowa bomba: ' + name(to));
    if (!t) t = '💣 Bomba zostaje u: ' + name(from);
    return t;
  }

  function stealText(s, st) {
    var t = playerById(s, st.thiefId), v = playerById(s, st.victimId);
    var tn = t ? t.emoji + ' ' + t.name : '';
    if (st.pending) return '🦹 ' + tn + ' wybiera na telefonie, komu ukraść punkty…';
    if (!v) return '🦹 ' + tn + ' nie ma kogo okraść';
    return '🦹 ' + tn + ' zabiera ' + fmt(st.amount) + ' pkt: ' + v.emoji + ' ' + v.name;
  }

  function renderStrip(s, g) {
    var q = g.question;
    var reveal = g.phase === 'reveal';
    var res = {};
    var i;
    for (i = 0; reveal && i < (q.results || []).length; i++) res[q.results[i].playerId] = q.results[i];
    var html = '';
    for (i = 0; i < s.players.length; i++) {
      var p = s.players[i];
      var mark = '';
      if (reveal) {
        var r = res[p.id];
        var st = q.steal && !q.steal.pending ? q.steal : null;
        var extra = 0;
        if (st && st.thiefId === p.id) extra = st.amount;
        if (st && st.victimId === p.id) extra = -st.amount;
        var bm = q.bomb && q.bomb.exploded && q.bomb.victimId === p.id ? q.bomb : null;
        if (bm) extra -= bm.amount;
        if (extra < 0) mark = '<div class="pts bad">' + (bm ? '💥' : '🦹') + ' −' + fmt(-extra) + '</div>';
        else if (r && r.out) mark = '<div class="pts bad">💀 odpada</div>';
        else if (r && g.melt) mark = '<div class="pts ' + (r.points >= 0 ? 'good' : 'bad') + '">' + (r.points >= 0 ? '+' + fmt(r.points) : '−' + fmt(-r.points)) + '</div>';
        else if (r) mark = '<div class="pts ' + (r.correct ? 'good' : 'bad') + '">' + (r.correct ? '+' + fmt(r.points + extra) : r.points < 0 ? '−' + fmt(-r.points) : '✗') + '</div>';
      } else if (q.answered.indexOf(p.id) >= 0) mark = '<div class="mark">✔</div>';
      if (g.bombHolderId === p.id) mark += '<div class="bomb">💣</div>';
      var isOut = g.melt && g.melt.out.indexOf(p.id) >= 0;
      if (isOut && !(reveal && res[p.id] && res[p.id].out)) mark = '<div class="skull">💀</div>';
      var melting = g.melt && !reveal && !isOut && !q.reading && q.answered.indexOf(p.id) < 0;
      html += '<li class="chip' + (p.connected ? '' : ' offline') + (isOut ? ' out' : '') + (g.bombHolderId === p.id ? ' has-bomb' : '') + '" style="border-bottom-color:' + esc(p.color) + '">' + mark +
        '<div class="e">' + esc(p.emoji) + '</div><div class="n">' + (p.remote ? '🌍' : '') + esc(p.name) + '</div><div class="sc"' +
        (melting ? ' data-melt="' + p.score + '"' : '') + '>' + fmt(p.score) +
        (q.stakes && q.stakes[p.id] ? ' <span class="stake">🎲' + fmt(q.stakes[p.id].stake) + '</span>' : '') + '</div>' +
        (reveal && g.melt && res[p.id] && !res[p.id].out && res[p.id].melted !== undefined ? '<div class="br">⏱ −' + fmt(res[p.id].melted) +
          (res[p.id].bonus ? '<br>✅ +' + fmt(res[p.id].bonus) : '') + '</div>' : '') + '</li>';
    }
    $('strip').innerHTML = html;
    meltTick(g);
  }

  // Finał: punkty topnieją na żywo (serwer liczy dokładnie przy odsłonięciu)
  var meltTimer = null;
  function meltTick(g) {
    clearInterval(meltTimer);
    var q = g.question;
    if (!g.melt || g.phase !== 'question' || g.paused || q.reading) return;
    var startElapsed = q.limitMs - q.remainingMs, t0 = Date.now(), rate = g.melt.rate;
    function upd() {
      var els = $('strip').querySelectorAll('[data-melt]');
      var ms = Math.min(q.limitMs, startElapsed + Date.now() - t0);
      for (var i = 0; i < els.length; i++) {
        var v = Math.max(0, parseInt(els[i].getAttribute('data-melt'), 10) - Math.round(ms * rate / 1000));
        els[i].textContent = v ? fmt(v) : '💀 0';
      }
    }
    upd();
    meltTimer = setInterval(upd, 200);
  }

  // ----- ranking -----
  function sorted(players) {
    return players.slice().sort(function (a, b) { return b.score - a.score; });
  }
  function renderRanking(s, g) {
    var key = 'rank' + g.round.index;
    var list = sorted(s.players);
    var max = 1, i;
    for (i = 0; i < list.length; i++) max = Math.max(max, list[i].score);
    if (shownKey !== key) {
      shownKey = key;
      show('ranking');
      $('rank-title').textContent = g.isLastRound ? '📊 Ranking po ostatniej rundzie' : '📊 Ranking po rundzie ' + (g.round.index + 1);
      var html = '';
      for (i = 0; i < list.length; i++) {
        var p = list[i];
        html += '<li class="bar-row"><span class="pl">' + (i + 1) + '.</span><span class="em">' + esc(p.emoji) + '</span>' +
          '<span class="nm">' + esc(p.name) + '</span><span class="track"><span class="fill" data-to="' + (p.score / max) +
          '" style="background:' + esc(p.color) + ';-webkit-transform:scaleX(' + (p.prevScore / max) + ');transform:scaleX(' + (p.prevScore / max) + ')"></span></span>' +
          '<span class="val">' + fmt(p.score) + '</span></li>';
      }
      $('bars').innerHTML = html;
      $('rank-hint').textContent = g.isLastRound ? 'Następny ekran: wyniki końcowe!' : '';
      setTimeout(function () {
        var fills = document.querySelectorAll('#bars .fill');
        for (var k = 0; k < fills.length; k++) {
          var to = fills[k].getAttribute('data-to');
          fills[k].style.webkitTransform = 'scaleX(' + to + ')'; fills[k].style.transform = 'scaleX(' + to + ')';
        }
      }, 300);
    }
  }

  // ----- finał -----
  function renderFinal(s, g) {
    if (shownKey === 'final') return;
    shownKey = 'final';
    show('final');
    var list = sorted(s.players);
    var order = [1, 0, 2];        // podium: 2. – 1. – 3.
    var html = '', i;
    for (i = 0; i < order.length; i++) {
      var p = list[order[i]];
      if (!p) continue;
      html += '<div class="pod p' + (order[i] + 1) + '"><div class="em">' + esc(p.emoji) + '</div><div class="nm">' + esc(p.name) + '</div>' +
        '<div class="sc">' + fmt(p.score) + '</div><div class="block">' + (order[i] + 1) + '</div></div>';
    }
    $('podium').innerHTML = html;
    html = '';
    for (i = 0; i < (g.awards || []).length; i++) {
      var a = g.awards[i], ap = playerById(s, a.playerId);
      if (ap) html += '<div class="award"><b>' + esc(a.title) + '</b>' + esc(ap.emoji + ' ' + ap.name) + ' · ' + esc(a.detail) + '</div>';
    }
    $('awards').innerHTML = html;
    var rest = [];
    for (i = 3; i < list.length; i++) rest.push((i + 1) + '. ' + list[i].emoji + ' ' + list[i].name + ' (' + fmt(list[i].score) + ')');
    $('rest').innerHTML = rest.map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('');
  }

  // ---------- pilot: OK = Dalej ----------
  document.addEventListener('keydown', function (ev) {
    var k = ev.keyCode;
    if (!soundOk) unlockSound();
    if ((k === 13 || k === 23 || k === 32) && state && state.game) {
      var t = document.activeElement;
      if (t && (t.id === 'fs-btn' || t.id === 'switch-btn')) return;
      ev.preventDefault();
      socket.emit('tv:next', {}, function () {});
    }
  });

  // ---------- dopasowanie do ekranu (TV, iPad, komputer) ----------
  function fit() {
    var w = window.innerWidth, h = window.innerHeight;
    var k = Math.min(w / 1920, h / 1080);
    var x = Math.round((w - 1920 * k) / 2), y = Math.round((h - 1080 * k) / 2);
    var t = 'translate(' + x + 'px,' + y + 'px) scale(' + k + ')';
    var st = $('stage').style;
    st.webkitTransform = t; st.transform = t;
  }
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', function () { setTimeout(fit, 300); });
  try { fit(); } catch (e) { Diag.show('Ekran', e.message); }

  // ---------- pełny ekran i brak wygaszania (iPad, komputer) ----------
  var root = document.documentElement;
  var reqFs = root.requestFullscreen || root.webkitRequestFullscreen;
  function isFs() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function updateFsBtn() { $('fs-btn').classList.toggle('hidden', !reqFs || isFs()); }
  $('fs-btn').addEventListener('click', function () {
    try { var r = reqFs.call(root); if (r && r.catch) r.catch(function () {}); } catch (e) {}
    keepAwake();
  });
  document.addEventListener('fullscreenchange', updateFsBtn);
  document.addEventListener('webkitfullscreenchange', updateFsBtn);
  try { updateFsBtn(); } catch (e) {}

  var wakeLock = null;
  function keepAwake() {
    if (!navigator.wakeLock || wakeLock) return;
    try {
      navigator.wakeLock.request('screen').then(function (l) {
        wakeLock = l;
        l.addEventListener('release', function () { wakeLock = null; });
      }).catch(function () {});
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) keepAwake(); });
  document.addEventListener('click', keepAwake);
  keepAwake();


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
  socket.on('room:state', render);
  watchConnecting();
  // nowa wersja na serwerze (po wdrożeniu) → wczytaj świeży kod strony
  var bootVersion = null;
  socket.on('version', function (v) {
    if (bootVersion && v && v !== bootVersion) location.reload();
    else bootVersion = v;
  });
  socket.connect();
})();
