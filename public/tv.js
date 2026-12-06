/* Ekran TV. Pisane ostrożnie (ES2017, bez ?. i ??), bo TV Bro to stary WebView. */
(function () {
  'use strict';
  var TV_KEY = 'quiz.tvToken';
  var socket = io({ transports: ['websocket', 'polling'] });
  var $ = function (id) { return document.getElementById(id); };
  var state = null;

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

  socket.on('connect', function () { $('offline').classList.add('hidden'); hello(); });
  socket.on('disconnect', function () { $('offline').classList.remove('hidden'); });
  socket.on('room:state', render);
})();
