// Panel pytań /admin (telefon, iPad, komputer).
(function () {
  'use strict';
  var COLORS = ['#1e63c4', '#f07d00', '#2e9e44', '#f5c400'];
  var LETTERS = ['A', 'B', 'C', 'D'];
  var PAGE = 60;
  var all = [], cats = [], catById = {}, shown = PAGE, editing = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function prettyUrl(u) {
    var t = String(u).replace(/^https?:\/\//, '');
    try { t = decodeURI(t); } catch (e) {}
    return t;
  }
  function today() { return new Date().toISOString().slice(0, 10); }
  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l');
  }
  function show(el, on) { $(el).classList.toggle('hidden', !on); }

  function api(method, url, body) {
    return fetch('/admin/api' + url, {
      method: method, credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.status === 401 && url !== '/login') { showLogin(); }
        data._status = res.status;
        return data;
      });
    });
  }

  var toastTimer = null;
  function toast(text) {
    $('toast').textContent = text;
    show('toast', true);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { show('toast', false); }, 2500);
  }

  function msgHtml(errors, warnings) {
    var h = '';
    if (errors && errors.length) h += '<div class="msg-err">❌ Do poprawy:<ul><li>' + errors.map(esc).join('</li><li>') + '</li></ul></div>';
    if (warnings && warnings.length) h += '<div class="msg-warn">⚠ Uwagi:<ul><li>' + warnings.map(esc).join('</li><li>') + '</li></ul></div>';
    return h;
  }

  // ---------- logowanie ----------
  function showLogin() {
    show('login', true); show('panel', false); show('logout', false);
    show('editor', false); show('importer', false);
    setTimeout(function () { $('pass').focus(); }, 50);
  }
  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    $('login-err').textContent = '';
    api('POST', '/login', { password: $('pass').value }).then(function (r) {
      if (r.ok) { $('pass').value = ''; load(); }
      else $('login-err').textContent = r.error || 'Nie udało się.';
    });
  });
  $('logout').addEventListener('click', function () {
    api('POST', '/logout', {}).then(showLogin);
  });

  // ---------- lista ----------
  function load() {
    api('GET', '/questions').then(function (r) {
      if (!r.questions) return;
      all = r.questions; cats = r.categories;
      catById = {};
      cats.forEach(function (c) { catById[c.id] = c; });
      fillCats();
      show('login', false); show('panel', true); show('logout', true);
      render();
    });
  }

  function fillCats() {
    var f = $('f-cat'), cur = f.value;
    var counts = {};
    all.forEach(function (q) { counts[q.category] = (counts[q.category] || 0) + 1; });
    f.innerHTML = '<option value="">Wszystkie kategorie</option>' + cats.map(function (c) {
      return '<option value="' + c.id + '">' + c.icon + ' ' + esc(c.name) + ' (' + (counts[c.id] || 0) + ')</option>';
    }).join('');
    f.value = cur;
    $('ed-cat').innerHTML = cats.map(function (c) {
      return '<option value="' + c.id + '">' + c.icon + ' ' + esc(c.name) + '</option>';
    }).join('');
  }

  function filtered() {
    var words = norm($('q').value).split(/\s+/).filter(Boolean);
    var cat = $('f-cat').value, origin = $('f-origin').value, diff = $('f-diff').value;
    return all.filter(function (q) {
      if (cat && q.category !== cat) return false;
      if (origin === 'custom' && !q.custom) return false;
      if (origin === 'repo' && q.custom) return false;
      if (diff && String(q.difficulty) !== diff) return false;
      if (!words.length) return true;
      var hay = norm([q.id, q.question, (q.answers || []).join(' '), q.fact].join(' '));
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    });
  }

  function card(q) {
    var c = catById[q.category] || { icon: '❓', name: q.category };
    var ans = (q.answers || []).map(function (a, i) {
      return '<span class="' + (i === q.correct ? 'ok' : '') + '">' + LETTERS[i] + '. ' + esc(a) + '</span>';
    }).join('');
    return '<div class="q">' +
      '<div class="q-top"><span>' + c.icon + ' ' + esc(c.name) + '</span>' +
      '<span>' + ['', '●', '●●', '●●●'][q.difficulty || 0] + '</span>' +
      '<span class="badge' + (q.custom ? ' mine' : '') + '">' + (q.custom ? 'własne' : esc(q.origin)) + '</span>' +
      '<span>' + esc(q.id) + '</span></div>' +
      '<div class="q-text">' + esc(q.question) + '</div>' +
      '<div class="q-ans">' + ans + '</div>' +
      (q.fact ? '<div class="q-fact">💡 ' + esc(q.fact) + '</div>' : '') +
      '<div class="q-foot">' +
      (q.source ? '<a href="' + esc(q.source) + '" target="_blank" rel="noopener noreferrer">🔗 ' + esc(prettyUrl(q.source)) + '</a>' : '') +
      '<span class="sp"></span>' +
      (q.custom ? '<button type="button" data-edit="' + esc(q.id) + '">✏️ Edytuj</button>' : '') +
      '<button type="button" class="ghost" data-copy="' + esc(q.id) + '">📄 Kopiuj jako własne</button>' +
      '</div></div>';
  }

  function render() {
    var list = filtered();
    // najpierw własne (najnowsze na górze), potem pytania z repo w kolejności kategorii
    var catOrder = {};
    cats.forEach(function (c, i) { catOrder[c.id] = i; });
    list = list.map(function (q, i) { return { q: q, i: i }; }).sort(function (a, b) {
      if (a.q.custom !== b.q.custom) return a.q.custom ? -1 : 1;
      if (a.q.custom) return b.i - a.i;
      return (catOrder[a.q.category] - catOrder[b.q.category]) || (a.i - b.i);
    }).map(function (x) { return x.q; });
    var mine = all.filter(function (q) { return q.custom; }).length;
    $('summary').textContent = 'Pytań: ' + all.length + ' (własnych: ' + mine + '). Pasuje: ' + list.length + '.';
    $('list').innerHTML = list.slice(0, shown).map(card).join('') ||
      '<p class="muted">Nic nie pasuje do wyszukiwania.</p>';
    show('more', list.length > shown);
    var cat = $('f-cat').value;
    $('exp-custom').href = '/admin/api/export?scope=custom' + (cat ? '&category=' + cat : '');
    $('exp-all').href = '/admin/api/export?scope=all' + (cat ? '&category=' + cat : '');
  }

  var searchTimer = null;
  $('q').addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () { shown = PAGE; render(); }, 150);
  });
  ['f-cat', 'f-origin', 'f-diff'].forEach(function (id) {
    $(id).addEventListener('change', function () { shown = PAGE; render(); });
  });
  $('more').addEventListener('click', function () { shown += PAGE; render(); });
  $('list').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var id = b.getAttribute('data-edit') || b.getAttribute('data-copy');
    var q = all.filter(function (x) { return x.id === id; })[0];
    if (q) openEditor(q, !!b.getAttribute('data-copy'));
  });

  // ---------- edytor ----------
  function buildAnswers() {
    var h = '';
    for (var i = 0; i < 4; i++) {
      h += '<div class="ans"><input type="radio" name="ed-correct" value="' + i + '" aria-label="Poprawna ' + LETTERS[i] + '">' +
        '<span class="dot" style="background:' + COLORS[i] + (i === 3 ? ';color:#241a00' : '') + '">' + LETTERS[i] + '</span>' +
        '<input type="text" id="ed-a' + i + '" maxlength="60" required></div>';
    }
    $('ed-answers').innerHTML = h;
  }
  buildAnswers();

  function qcount() {
    var n = $('ed-question').value.length;
    $('ed-qcount').textContent = n + ' znaków' + (n > 160 ? ' (na TV może się nie zmieścić)' : '');
  }
  $('ed-question').addEventListener('input', qcount);

  function openEditor(q, copy) {
    editing = q && !copy ? q.id : null;
    $('ed-title').textContent = editing ? '✏️ Edycja pytania' : copy ? '📄 Kopia jako nowe pytanie' : '➕ Nowe pytanie';
    $('ed-id').textContent = editing ? 'id: ' + editing : 'id nada się samo po zapisaniu';
    $('ed-cat').value = q ? q.category : ($('f-cat').value || cats[0].id);
    $('ed-cat').disabled = !!editing;
    $('ed-diff').value = String(q ? q.difficulty : 2);
    $('ed-question').value = q ? q.question : '';
    for (var i = 0; i < 4; i++) $('ed-a' + i).value = q && q.answers ? q.answers[i] || '' : '';
    var radios = document.getElementsByName('ed-correct');
    for (var k = 0; k < radios.length; k++) radios[k].checked = q ? q.correct === k : false;
    $('ed-fact').value = q && q.fact ? q.fact : '';
    $('ed-source').value = q && q.source ? q.source : '';
    $('ed-verified').value = q && q.verified && !copy ? q.verified : today();
    $('ed-msg').innerHTML = '';
    show('ed-delete', !!editing);
    $('ed-save').disabled = false;
    qcount();
    show('editor', true);
    $('editor').scrollTop = 0;
    setTimeout(function () { $('ed-question').focus(); }, 50);
  }
  $('add').addEventListener('click', function () { openEditor(null, false); });
  $('ed-cancel').addEventListener('click', function () { show('editor', false); });

  $('ed-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var correct = null;
    var radios = document.getElementsByName('ed-correct');
    for (var k = 0; k < radios.length; k++) if (radios[k].checked) correct = k;
    if (correct === null) { $('ed-msg').innerHTML = msgHtml(['Zaznacz poprawną odpowiedź (kółko przy literze).']); return; }
    var body = {
      category: $('ed-cat').value,
      difficulty: parseInt($('ed-diff').value, 10),
      question: $('ed-question').value,
      answers: [0, 1, 2, 3].map(function (i) { return $('ed-a' + i).value; }),
      correct: correct,
      fact: $('ed-fact').value,
      source: $('ed-source').value,
      verified: $('ed-verified').value
    };
    $('ed-save').disabled = true;
    var req = editing ? api('PUT', '/questions/' + encodeURIComponent(editing), body) : api('POST', '/questions', body);
    req.then(function (r) {
      $('ed-save').disabled = false;
      if (!r.ok) { $('ed-msg').innerHTML = msgHtml(r.errors || [r.error || 'Nie udało się zapisać.']); return; }
      var i = all.findIndex(function (x) { return x.id === r.question.id; });
      if (i >= 0) all[i] = r.question; else all.push(r.question);
      fillCats(); render();
      if (r.warnings && r.warnings.length) {
        editing = r.question.id;
        $('ed-title').textContent = '✏️ Edycja pytania';
        $('ed-id').textContent = 'id: ' + editing;
        $('ed-cat').disabled = true;
        show('ed-delete', true);
        $('ed-msg').innerHTML = '<div class="msg-ok">✔ Zapisane jako ' + esc(r.question.id) + '.</div>' + msgHtml(null, r.warnings);
      } else {
        show('editor', false);
        toast('✔ Zapisane: ' + r.question.id);
      }
    });
  });

  $('ed-delete').addEventListener('click', function () {
    if (!editing || !confirm('Usunąć pytanie ' + editing + '?')) return;
    api('DELETE', '/questions/' + encodeURIComponent(editing)).then(function (r) {
      if (!r.ok) { $('ed-msg').innerHTML = msgHtml([r.error || 'Nie udało się usunąć.']); return; }
      var id = editing;
      all = all.filter(function (x) { return x.id !== id; });
      show('editor', false); fillCats(); render();
      toast('🗑 Usunięte: ' + id);
    });
  });

  // ---------- import ----------
  $('import-btn').addEventListener('click', function () {
    $('imp-file').value = ''; $('imp-text').value = ''; $('imp-msg').innerHTML = '';
    show('importer', true);
  });
  $('imp-close').addEventListener('click', function () { show('importer', false); });
  $('imp-file').addEventListener('change', function () {
    var f = this.files && this.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () { $('imp-text').value = rd.result; };
    rd.readAsText(f);
  });
  $('imp-go').addEventListener('click', function () {
    var data;
    try { data = JSON.parse($('imp-text').value); } catch (e) {
      $('imp-msg').innerHTML = msgHtml(['To nie jest poprawny JSON: ' + e.message]); return;
    }
    $('imp-go').disabled = true;
    api('POST', '/import', data).then(function (r) {
      $('imp-go').disabled = false;
      if (r.error) { $('imp-msg').innerHTML = msgHtml([r.error]); return; }
      var h = '<div class="msg-ok">✔ Dodane: ' + r.added + ', podmienione: ' + r.updated + ', pominięte: ' + r.rejected.length + '.</div>';
      if (r.rejected.length) {
        h += msgHtml(r.rejected.map(function (x) {
          return x.id + (x.question ? ' („' + String(x.question).slice(0, 50) + '…”)' : '') + ': ' + x.errors.join('; ');
        }));
      }
      h += msgHtml(null, r.warnings);
      $('imp-msg').innerHTML = h;
      if (r.added || r.updated) load();
    });
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { show('editor', false); show('importer', false); }
  });

  // start
  api('GET', '/status').then(function (s) {
    if (!s.configured) {
      showLogin();
      $('login-err').textContent = 'Hasło nie jest ustawione na serwerze (ADMIN_PASSWORD w pliku .env).';
      return;
    }
    if (s.loggedIn) load(); else showLogin();
  });
})();
