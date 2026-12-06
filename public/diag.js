/* Diagnostyka na ekranie: błędy JS i problemy z połączeniem widać bez narzędzi deweloperskich (TV!). */
(function () {
  var box = null, lines = [];
  function ensure() {
    if (box || !document.body) return box;
    box = document.createElement('div');
    box.id = 'diag';
    box.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99;background:rgba(0,0,0,.85);color:#ffcc80;' +
      'font:16px/1.35 monospace;padding:8px 12px;white-space:pre-wrap;word-break:break-all;display:none';
    document.body.appendChild(box);
    return box;
  }
  function render() {
    if (!ensure()) return;
    box.textContent = lines.join('\n') + '\n' + navigator.userAgent;
    box.style.display = lines.length ? 'block' : 'none';
  }
  window.Diag = {
    show: function (key, msg) {
      var i, found = false;
      for (i = 0; i < lines.length; i++) if (lines[i].indexOf(key + ':') === 0) { lines[i] = key + ': ' + msg; found = true; }
      if (!found) lines.push(key + ': ' + msg);
      if (lines.length > 6) lines.shift();
      render();
    },
    clear: function (key) {
      var out = [], i;
      for (i = 0; i < lines.length; i++) if (lines[i].indexOf(key + ':') !== 0) out.push(lines[i]);
      lines = out; render();
    }
  };
  window.onerror = function (msg, src, line, col) {
    window.Diag.show('Błąd JS', msg + ' (' + String(src || '').split('/').pop() + ':' + line + ':' + col + ')');
  };
  window.addEventListener('DOMContentLoaded', render);
})();
