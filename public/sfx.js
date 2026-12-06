// Efekty dźwiękowe generowane w przeglądarce (Web Audio API, bez plików).
// ES5: działa też w starym Android WebView (TV Bro).
(function () {
  var Ctx = window.AudioContext || window.webkitAudioContext;
  var ctx = null, master = null, noiseBuf = null;
  var Sfx = { enabled: true, volume: 0.35 };

  function ensure() {
    if (!Ctx) return null;
    if (!ctx) {
      try {
        ctx = new Ctx();
        master = ctx.createGain();
        master.gain.value = Sfx.volume;
        master.connect(ctx.destination);
      } catch (e) { ctx = null; }
    }
    return ctx;
  }
  function start(n, t) { if (n.start) n.start(t); else n.noteOn(t); }
  function stop(n, t) { if (n.stop) n.stop(t); else n.noteOff(t); }

  /** Wywołać w obsłudze kliknięcia/klawisza: przeglądarki wymagają gestu, żeby zagrać dźwięk. */
  Sfx.unlock = function () {
    var c = ensure();
    if (!c) return;
    try {
      if (c.state === 'suspended' && c.resume) c.resume();
      var s = c.createBufferSource();
      s.buffer = c.createBuffer(1, 1, 22050);
      s.connect(c.destination);
      start(s, 0);
    } catch (e) {}
  };
  Sfx.ready = function () { return !!(ctx && ctx.state !== 'suspended'); };

  function tone(t0, freq, dur, type, vol, freqEnd) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.5, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master);
    start(o, t0); stop(o, t0 + dur + 0.05);
  }
  function noise(t0, dur, vol, fFrom, fTo) {
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    var s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf;
    f.type = 'lowpass';
    f.frequency.setValueAtTime(fFrom, t0);
    f.frequency.exponentialRampToValueAtTime(fTo, t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(master);
    start(s, t0); stop(s, t0 + dur + 0.05);
  }
  function notes(t, list, step, dur, type, vol) {
    for (var i = 0; i < list.length; i++) tone(t + i * step, list[i], dur, type, vol);
  }

  var SOUNDS = {
    click: function (t) { tone(t, 880, 0.07, 'square', 0.18); },
    tick: function (t) { tone(t, 1000, 0.05, 'square', 0.2); },
    bombtick: function (t) { tone(t, 1900, 0.025, 'square', 0.22); tone(t + 0.02, 950, 0.02, 'square', 0.12); },
    good: function (t) { notes(t, [523, 659, 784, 1047], 0.08, 0.25, 'triangle', 0.45); },
    bad: function (t) { tone(t, 196, 0.45, 'sawtooth', 0.25, 110); },
    intro: function (t) { notes(t, [392, 523, 659, 784], 0.11, 0.3, 'triangle', 0.4); tone(t + 0.45, 1047, 0.5, 'triangle', 0.35); },
    bet: function (t) { tone(t, 600, 0.06, 'square', 0.15); tone(t + 0.09, 800, 0.06, 'square', 0.15); tone(t + 0.18, 1000, 0.08, 'square', 0.15); },
    steal: function (t) { tone(t, 1400, 0.3, 'sawtooth', 0.15, 250); noise(t, 0.35, 0.25, 4000, 300); tone(t + 0.3, 330, 0.2, 'square', 0.15); },
    pass: function (t) { tone(t, 400, 0.18, 'triangle', 0.35, 1200); },
    boom: function (t) { noise(t, 1.4, 1.0, 2500, 50); tone(t, 90, 0.8, 'sine', 0.9, 30); },
    out: function (t) { tone(t, 700, 0.8, 'triangle', 0.35, 90); },
    fanfare: function (t) {
      notes(t, [523, 523, 523], 0.13, 0.12, 'square', 0.25);
      tone(t + 0.42, 659, 0.25, 'square', 0.25);
      tone(t + 0.7, 784, 0.6, 'square', 0.28);
      tone(t + 0.7, 523, 0.6, 'triangle', 0.25);
    }
  };

  Sfx.play = function (name) {
    if (!Sfx.enabled || !SOUNDS[name]) return;
    var c = ensure();
    if (!c || c.state === 'suspended') return;
    try { SOUNDS[name](c.currentTime + 0.02); } catch (e) {}
  };
  Sfx.names = function () { return Object.keys(SOUNDS); };

  window.Sfx = Sfx;
})();
