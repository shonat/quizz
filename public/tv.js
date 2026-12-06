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
      $('qr').innerHTML = res.qr;
      render(res.state);
    });
  }

  function render(s) {
    state = s;
    var list = $('players');
    var html = '';
    var i;
    for (i = 0; i < s.maxPlayers; i++) {
      var p = s.players[i];
      if (!p) { html += '<li class="player empty"></li>'; continue; }
      var sub = p.id === s.hostId ? '<span class="crown">👑 host</span>' : '';
      if (!p.connected) sub += (sub ? ' · ' : '') + 'rozłączony';
      else if (p.device) sub += (sub ? ' · ' : '') + esc(p.device);
      html += '<li class="player' + (p.connected ? '' : ' offline') + '" style="border-left-color:' + esc(p.color) + '">' +
        '<div class="emoji">' + esc(p.emoji) + '</div>' +
        '<div class="info"><div class="name">' + esc(p.name) + '</div><div class="sub">' + sub + '</div></div></li>';
    }
    list.innerHTML = html;
    $('count').textContent = s.players.length + '/' + s.maxPlayers;
    $('lobby-hint').textContent = s.players.length === 0 ? 'Czekamy na graczy…' :
      'Host (👑) rozpocznie grę ze swojego telefonu.';
  }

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
  socket.connect();
})();
