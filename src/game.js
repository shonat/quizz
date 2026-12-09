'use strict';
// Silnik gry: rundy, pytania, odpowiedzi, punkty, odsłonięcie, ranking, finał.
const { shuffle, isUncoverable } = require('./questions');
const { categoryInfo } = require('./categories');

const ROUND_TYPES = {
  warmup: {
    name: 'Rozgrzewka',
    desc: 'Każda dobra odpowiedź to 500 punktów. Czas na odpowiedź: 20 s.',
    icon: '🔥',
    limitMs: 20000,
    score: (ok) => (ok ? 500 : 0)
  },
  fastest: {
    name: 'Kto pierwszy, ten lepszy',
    desc: 'Im szybciej dobrze odpowiesz, tym więcej punktów: od 1000 do 200.',
    icon: '⚡',
    limitMs: 15000,
    score: (ok, ms, limit) => (ok ? Math.max(200, Math.round(1000 - 800 * Math.min(1, ms / limit))) : 0)
  },
  uncover: {
    name: 'Odsłanianie',
    desc: 'Obrazek jest zakryty kafelkami, które znikają po kolei. Im szybciej dobrze odpowiesz, tym więcej punktów: od 1000 do 200.',
    icon: '🧩',
    limitMs: 20000,
    uncover: true,           // tylko pytania z obrazkiem; bez nich runda jest pomijana
    tiles: 12,               // siatka 4×3
    uncoverShare: 0.75,      // wszystkie kafelki znikają po 75% czasu
    score: (ok, ms, limit) => (ok ? Math.max(200, Math.round(1000 - 800 * Math.min(1, ms / limit))) : 0)
  },
  steal: {
    name: 'Złodziej punktów',
    desc: 'Dobra odpowiedź to 250 punktów. Najszybszy z dobrą odpowiedzią kradnie 500 punktów wybranemu rywalowi!',
    icon: '🦹',
    limitMs: 20000,
    multi: true,             // tylko przy 2+ graczach
    stealPoints: 500,
    score: (ok) => (ok ? 250 : 0)
  },
  bomb: {
    name: 'Gorący ziemniak',
    desc: 'Odpowiada tylko osoba z bombą 💣. Dobrze: +250 punktów i sama wybiera, komu podać bombę. Źle: bomba zostaje. Lont jest ukryty, a przy wybuchu trzymający traci 500 punktów!',
    icon: '💣',
    limitMs: 10000,
    multi: true,
    bombPenalty: 500,
    fuseMinMs: 10000,       // lont: łączny czas odpowiadania trzymających do wybuchu (losowo)
    fuseMaxMs: 30000,
    score: (ok) => (ok ? 250 : 0)
  },
  risk: {
    name: 'Ryzyko',
    desc: 'Przed pytaniem widzisz tylko kategorię i obstawiasz 0, 250, 500, 750 albo 1000 pkt (nie więcej, niż masz). Dobrze: wygrywasz stawkę + 100. Źle: tracisz stawkę!',
    icon: '🎲',
    limitMs: 20000,
    bet: true,
    maxStake: 1000,          // stawka najwyżej 1000 pkt, żeby jedna runda nie rozstrzygała gry
    score: (ok) => (ok ? 100 : 0)
  },
  final: {
    name: 'Finał na czas',
    desc: 'Punkty topnieją co sekundę, dopóki nie odpowiesz. Dobra odpowiedź dodaje bonus i nigdy nie daje minusa. Kto spadnie do zera, odpada!',
    icon: '⏱',
    limitMs: 15000,
    melt: true,
    minStart: 500,          // kto ma mniej, startuje z tylu punktami
    score: () => 0          // liczone w meltReveal()
  }
};
// stawki w „Ryzyku”: stałe kwoty (najwyżej tyle, ile gracz ma); ostatnia = maxStake
const BET_STEPS = [0, 250, 500, 750, 1000];

const LENGTHS = {
  short: { name: 'Krótka', perRound: 3 },
  normal: { name: 'Średnia', perRound: 5 },
  long: { name: 'Długa', perRound: 7 }
};
const PER_ROUND_MIN = 1, PER_ROUND_MAX = 15;
/** Liczba pytań na rundę: wpisana przez hosta (1–15) albo z gotowej długości. */
function perRoundOf(settings) {
  const n = Number(settings && settings.perRound);
  if (Number.isInteger(n)) return Math.max(PER_ROUND_MIN, Math.min(PER_ROUND_MAX, n));
  return (LENGTHS[settings && settings.length] || LENGTHS.normal).perRound;
}
/** Nazwa długości: „Krótka/Średnia/Długa”, gdy liczba pasuje, inaczej „custom”. */
function lengthKeyOf(perRound) {
  return Object.keys(LENGTHS).filter(k => LENGTHS[k].perRound === perRound)[0] || 'custom';
}
const ROUND_PLAN = ['warmup', 'fastest', 'uncover', 'steal', 'bomb', 'risk', 'final'];
/** Rundy dla danej liczby graczy (solo bez rund „multi”). */
function planFor(nPlayers) { return ROUND_PLAN.filter(t => !(nPlayers < 2 && ROUND_TYPES[t].multi)); }
const FAST_MS = 1500;   // „błyskawiczna” odpowiedź do komentarza

/** Polska odmiana: plural(5, 'pudło', 'pudła', 'pudeł') → '5 pudeł'. */
function plural(n, one, few, many) {
  const d = n % 10, h = n % 100;
  const w = n === 1 ? one : (d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many);
  return n + ' ' + w;
}

function pickLine(lines, key, vars, rng) {
  const arr = (lines && lines[key]) || [];
  if (!arr.length) return '';
  let s = arr[Math.floor((rng || Math.random)() * arr.length)];
  Object.keys(vars || {}).forEach(k => { s = s.split('{' + k + '}').join(vars[k]); });
  return s;
}

class Game {
  /**
   * @param {object} room   pokój (players, hostId)
   * @param {object} opts   { bank, hostLines, onChange, timing: { introMs, limitScale, allAnsweredDelayMs }, rng }
   */
  constructor(room, opts) {
    this.room = room;
    this.bank = opts.bank;
    this.voice = opts.voice || null;     // lektor (src/tts.js) albo null
    this.lines = opts.hostLines || {};
    this.onChange = opts.onChange || function () {};
    this.timing = Object.assign({ introMs: 5000, limitScale: 1, allAnsweredDelayMs: 700, readPadMs: 500, voiceWaitMs: 3000, stealMs: 15000, betMs: 15000, passMs: 10000 }, opts.timing || {});
    this.rng = opts.rng || Math.random;
    this.timer = null;
    this.phase = 'idle';
  }

  // ---------- start ----------
  start(settings) {
    settings = settings || {};
    const len = { perRound: perRoundOf(settings) };
    const cats = Array.isArray(settings.categories) ? settings.categories : [];
    let plan = planFor(this.room.players.length);
    // „Odsłanianie” jest opcją hosta (domyślnie wyłączona)
    if (!settings.uncover) plan = plan.filter(t => t !== 'uncover');
    // „Odsłanianie”: osobno pytania z obrazkiem; gdy w wybranych kategoriach ich nie ma, runda odpada
    const groups = {};
    const imgQs = plan.indexOf('uncover') >= 0 ? this.bank.pick(len.perRound, cats, this.rng, { filter: isUncoverable, groups }) : [];
    if (!imgQs.length) plan = plan.filter(t => t !== 'uncover');
    const imgIds = {};
    imgQs.forEach(q => { imgIds[q.id] = true; });
    const normal = plan.filter(t => t !== 'uncover');
    const qs = this.bank.pick(len.perRound * normal.length, cats, this.rng, { filter: q => !imgIds[q.id], groups });
    if (!qs.length && !imgQs.length) return { error: 'Brak pytań w wybranych kategoriach.' };
    const perRound = Math.ceil(qs.length / normal.length);
    let k = 0;
    this.rounds = plan.map(type => {
      if (type === 'uncover') return { type, questions: imgQs };
      const r = { type, questions: qs.slice(k * perRound, (k + 1) * perRound) };
      k++;
      return r;
    }).filter(r => r.questions.length);
    const allQs = [].concat.apply([], this.rounds.map(r => r.questions));
    this.settings = { length: lengthKeyOf(len.perRound), perRound: len.perRound, categories: cats, voice: settings.voice !== false };
    if (this.voiceOn()) {
      // nagrania pytań po kolei (pierwsze pytanie będzie gotowe w trakcie wstępu rundy)
      // kolejność: 2 pierwsze pytania, stałe komentarze (raz na serwer), reszta pytań
      this.voice.prefetch(allQs.slice(0, 2).map(q => q.question));
      if (!this.voice.linesDone) {
        this.voice.linesDone = true;
        const fixed = [];
        Object.keys(this.lines).forEach(k => {
          if (Array.isArray(this.lines[k])) this.lines[k].forEach(l => { if (l.indexOf('{') < 0) fixed.push(l); });
        });
        this.voice.prefetch(fixed);
      }
      this.voice.prefetch(allQs.slice(2).map(q => q.question));
    }
    this.room.players.forEach(p => { p.score = 0; p.prevScore = 0; p.stats = { correct: 0, answered: 0, fastestMs: null, stolen: 0, booms: 0 }; });
    this.roundIdx = 0;
    this.qIdx = -1;
    this.leaderId = null;
    this.paused = false;
    this.startRound();
    return { ok: true };
  }

  voiceOn() { return !!(this.voice && this.voice.available && this.settings && this.settings.voice); }

  get round() { return this.rounds[this.roundIdx]; }
  get roundType() { return ROUND_TYPES[this.round.type]; }
  limitMs() { return Math.round(this.roundType.limitMs * this.timing.limitScale); }

  clearTimer() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } }
  setTimer(ms, fn) {
    this.clearTimer();
    this.timer = setTimeout(() => { this.timer = null; fn(); }, ms);
    if (this.timer.unref) this.timer.unref();
  }

  startRound() {
    this.bomb = this.roundType.bombPenalty ? { holderId: this.bombStarter(), fuseMs: this.newFuse() } : null;
    this.melt = this.roundType.melt ? this.startMelt() : null;
    this.phase = 'intro';
    this.qIdx = -1;
    this.phaseEndsAt = Date.now() + this.timing.introMs;
    this.setTimer(this.timing.introMs, () => this.nextQuestion());
    this.onChange();
  }

  nextQuestion() {
    this.qIdx++;
    const q = this.round.questions[this.qIdx];
    const order = shuffle([0, 1, 2, 3], this.rng);   // order[i] = indeks oryginalnej odpowiedzi na pozycji i
    this.current = {
      q, order,
      correct: order.indexOf(q.correct),
      answers: {},          // playerId → { choice, ms }
      startedAt: null,
      limitMs: this.limitMs(),
      pausedTotal: 0,
      reading: false,
      readUrl: null,
      tileOrder: this.roundType.uncover ? shuffle(Array.from({ length: this.roundType.tiles }, (_, i) => i), this.rng) : null
    };
    this.paused = false;
    if (this.roundType.bet) { this.openBets(); return; }
    this.askQuestion();
  }

  askQuestion() {
    const q = this.current.q;
    this.phase = 'question';
    if (!this.voiceOn()) { this.beginAnswering(); return; }

    // Lektor czyta pytanie, odpowiedzi i czas pojawiają się po przeczytaniu.
    const c = this.current;
    c.reading = true;
    const ready = this.voice.get(q.question);
    if (ready) { this.startReading(ready); return; }
    this.onChange();
    let done = false;
    this.setTimer(this.timing.voiceWaitMs, () => { done = true; if (this.current === c && c.reading) this.beginAnswering(); });
    this.voice.request(q.question, true).then(v => {
      if (done || this.current !== c || !c.reading || this.phase !== 'question') return;
      if (v) this.startReading(v); else this.beginAnswering();
    });
  }

  startReading(v) {
    const c = this.current;
    c.reading = true;
    c.readUrl = v.url;
    c.readMs = v.durationMs;
    if (!this.paused) this.setTimer(v.durationMs + this.timing.readPadMs, () => this.beginAnswering());
    this.onChange();
  }

  /** Następne pytanie (także z kolejnej rundy) albo null. */
  upcoming() {
    if (this.qIdx + 1 < this.round.questions.length) return this.round.questions[this.qIdx + 1];
    const nr = this.rounds[this.roundIdx + 1];
    return nr ? nr.questions[0] : null;
  }

  beginAnswering() {
    const c = this.current;
    const nq = this.upcoming();
    if (nq && this.voiceOn()) this.voice.request(nq.question, true);   // następne pytanie przed resztą kolejki
    c.reading = false;
    c.startedAt = Date.now();
    c.pausedTotal = 0;
    this.armQuestionTimer();
    this.onChange();
    this.playersChanged();
  }

  /** Zegar pytania: koniec czasu albo wcześniejszy wybuch bomby. */
  armQuestionTimer(minMs) {
    const c = this.current;
    const left = Math.max(minMs || 0, c.limitMs - this.elapsed());
    if (this.bomb && this.bomb.fuseMs - this.elapsed() < left) {
      this.setTimer(Math.max(0, this.bomb.fuseMs - this.elapsed()), () => { c.exploded = true; this.reveal(); });
    } else this.setTimer(left, () => this.reveal());
  }

  elapsed() {
    const c = this.current;
    if (!c.startedAt) return 0;
    const now = this.paused ? this.pausedAt : Date.now();
    return now - c.startedAt - c.pausedTotal;
  }

  // ---------- odpowiedzi ----------
  answer(playerId, choice) {
    if (this.phase !== 'question' || this.paused || this.current.reading) return { error: 'Teraz nie można odpowiadać.' };
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) return { error: 'Zła odpowiedź.' };
    const player = this.room.findById(playerId);
    if (!player) return { error: 'Nie ma takiego gracza.' };
    if (this.current.answers[playerId]) return { error: 'Odpowiedź już wysłana.' };
    if (this.bomb && this.bomb.holderId !== playerId) return { error: 'Odpowiada tylko osoba z bombą 💣.' };
    if (this.melt && (this.melt.out[playerId] || this.meltedScore(player) <= 0)) return { error: 'Odpadasz z finału.' };
    this.current.answers[playerId] = { choice, ms: Math.max(0, this.elapsed()) };
    this.onChange();
    if (this.everyoneAnswered()) this.setTimer(this.timing.allAnsweredDelayMs, () => this.reveal());
    return { ok: true };
  }

  everyoneAnswered() {
    if (this.bomb) return !!this.current.answers[this.bomb.holderId];
    const active = this.room.players.filter(p => p.connected && !(this.melt && this.melt.out[p.id]));
    return active.length > 0 && active.every(p => this.current.answers[p.id]);
  }

  /** Wywoływane, gdy ktoś się rozłączy/dołączy – może się okazać, że reszta już odpowiedziała. */
  playersChanged() {
    if (this.phase === 'bet') {
      const c = this.current;
      const active = this.room.players.filter(p => p.connected);
      if (active.length && active.every(p => c.bets[p.id] !== undefined)) this.setTimer(this.timing.allAnsweredDelayMs, () => this.closeBets());
      return;
    }
    if (this.phase === 'question' && !this.paused && !this.current.reading && this.everyoneAnswered()) {
      this.setTimer(this.timing.allAnsweredDelayMs, () => this.reveal());
    }
  }

  // ---------- odsłonięcie ----------
  reveal() {
    if (this.phase !== 'question') return;
    this.clearTimer();
    const c = this.current;
    const rt = this.roundType;
    const results = [];
    const prevLeader = this.leaderId;
    if (this.melt) this.meltReveal(results);
    else this.room.players.forEach(p => {
      p.prevScore = p.score;
      const a = c.answers[p.id];
      const stake = c.stakes && c.stakes[p.id] ? c.stakes[p.id].stake : 0;
      if (!a) {
        if (stake > 0) {
          p.score -= stake;
          results.push({ playerId: p.id, choice: null, correct: false, ms: null, points: -stake });
        }
        return;
      }
      const ok = a.choice === c.correct;
      const pts = rt.score(ok, a.ms, c.limitMs) + (ok ? stake : -stake);
      p.score += pts;
      p.stats = p.stats || { correct: 0, answered: 0, fastestMs: null };
      p.stats.answered++;
      if (ok) {
        p.stats.correct++;
        if (p.stats.fastestMs === null || a.ms < p.stats.fastestMs) p.stats.fastestMs = a.ms;
      }
      results.push({ playerId: p.id, choice: a.choice, correct: ok, ms: a.ms, points: pts });
    });
    const leader = this.updateLeader();
    c.results = results;
    this.phase = 'reveal';
    let text = this.comment(results, prevLeader, leader);
    if (rt.stealPoints) text = this.prepareSteal(results) || text;
    if (this.bomb) text = this.bombAfterQuestion(results) || text;
    if (c.stakes) text = this.riskComment(results) || text;
    if (this.melt) text = this.meltComment(results) || text;
    this.setComment(text);
    this.onChange();
  }

  updateLeader() {
    const standings = this.standings();
    const leader = standings.length && standings[0].score > 0 ? standings[0] : null;
    this.leaderId = leader ? leader.id : null;
    return leader;
  }

  /** Komentarz prowadzącego (+ nagranie lektora, gdy jest). */
  setComment(text) {
    const c = this.current;
    c.comment = text;
    c.commentUrl = null;
    if (!this.voiceOn() || !text) return;
    const v = this.voice.get(text);
    if (v) c.commentUrl = v.url;
    else this.voice.request(text, true).then(r => {
      if (r && this.current === c && c.comment === text && this.phase === 'reveal') { c.commentUrl = r.url; this.onChange(); }
    });
  }

  // ---------- finał na czas ----------
  startMelt() {
    const rt = this.roundType;
    const ps = this.room.players;
    ps.forEach(p => { if (p.score < rt.minStart) p.score = rt.minStart; });
    const mean = ps.reduce((a, p) => a + p.score, 0) / Math.max(1, ps.length);
    // tempo: gracz ze średnim wynikiem bez odpowiedzi topnieje do zera w ok. 40% czasu finału;
    // bonus = 5 s topnienia, więc opłaca się tylko szybka dobra odpowiedź
    const secs = this.round.questions.length * rt.limitMs / 1000 * 0.4;
    const rate = Math.max(20, Math.round(mean / secs / 10) * 10);
    return { rate, bonus: rate * 5, out: {}, outOrder: [] };
  }

  /** Wynik gracza w tej chwili pytania (topnieje, dopóki nie odpowie). */
  meltedScore(p) {
    const c = this.current;
    const a = c && c.answers[p.id];
    const ms = a ? a.ms : Math.min(this.elapsed(), c ? c.limitMs : 0);
    return p.score - Math.round(ms * this.melt.rate / 1000);
  }

  meltReveal(results) {
    const c = this.current;
    const m = this.melt;
    this.room.players.forEach(p => {
      p.prevScore = p.score;
      if (m.out[p.id]) return;
      const a = c.answers[p.id];
      const before = p.score;
      const left = this.meltedScore(p);
      const ok = !!a && a.choice === c.correct;
      p.stats = p.stats || { correct: 0, answered: 0, fastestMs: null };
      if (a) {
        p.stats.answered++;
        if (ok) {
          p.stats.correct++;
          if (p.stats.fastestMs === null || a.ms < p.stats.fastestMs) p.stats.fastestMs = a.ms;
        }
      }
      let bonus = 0;
      if (left <= 0) {
        p.score = 0;
        m.out[p.id] = true;
        m.outOrder.push(p.id);
      } else {
        // dobra odpowiedź nigdy nie daje minusa: bonus odrabia co najmniej całe topnienie
        if (ok) bonus = Math.max(m.bonus, before - left);
        p.score = left + bonus;
      }
      results.push({ playerId: p.id, choice: a ? a.choice : null, correct: ok, ms: a ? a.ms : null, points: p.score - before,
        melted: before - Math.max(0, left), bonus, out: !!m.out[p.id] });
    });
    const alive = this.room.players.filter(p => !m.out[p.id]);
    c.finalOver = this.room.players.length > 1 ? alive.length <= 1 : alive.length === 0;
  }

  meltComment(results) {
    const c = this.current;
    const name = id => { const p = this.room.findById(id); return p ? p.name : ''; };
    const out = results.filter(r => r.out);
    if (c.finalOver && this.room.players.length > 1) {
      const alive = this.room.players.filter(p => !this.melt.out[p.id]);
      if (alive.length === 1) return pickLine(this.lines, 'final_winner', { name: alive[0].name }, this.rng);
      return pickLine(this.lines, 'final_nobody', {}, this.rng);
    }
    if (out.length) return pickLine(this.lines, 'final_out', { name: out.map(r => name(r.playerId)).join(', ') }, this.rng);
    return '';
  }

  // ---------- ryzyko ----------
  openBets() {
    const c = this.current;
    c.bets = {};
    c.betEndsAt = Date.now() + this.timing.betMs;
    this.phase = 'bet';
    this.setTimer(this.timing.betMs, () => this.closeBets());
    this.onChange();
  }

  placeBet(playerId, amount) {
    const c = this.current;
    if (this.phase !== 'bet') return { error: 'Teraz nie można obstawiać.' };
    if (BET_STEPS.indexOf(amount) < 0) return { error: 'Zła stawka.' };
    if (!this.room.findById(playerId)) return { error: 'Nie ma takiego gracza.' };
    if (c.bets[playerId] !== undefined) return { error: 'Już obstawione.' };
    c.bets[playerId] = amount;
    this.onChange();
    const active = this.room.players.filter(p => p.connected);
    if (active.length && active.every(p => c.bets[p.id] !== undefined)) this.setTimer(this.timing.allAnsweredDelayMs, () => this.closeBets());
    return { ok: true };
  }

  /** Koniec obstawiania: stawka = wybrana kwota, ale nie więcej, niż gracz ma; brak wyboru = 0. */
  closeBets() {
    if (this.phase !== 'bet') return;
    this.clearTimer();
    const c = this.current;
    c.stakes = {};
    this.room.players.forEach(p => {
      const amount = c.bets[p.id] !== undefined ? c.bets[p.id] : 0;
      const have = Math.max(0, p.score);
      const stake = Math.min(this.roundType.maxStake, amount, have);
      c.stakes[p.id] = { amount, stake, allIn: stake > 0 && stake === have };
    });
    this.askQuestion();
  }

  riskComment(results) {
    const c = this.current;
    const allIn = results.filter(r => c.stakes[r.playerId] && c.stakes[r.playerId].allIn);
    if (!allIn.length || this.rng() > 0.7) return '';
    const r = allIn[Math.floor(this.rng() * allIn.length)];
    const p = this.room.findById(r.playerId);
    return pickLine(this.lines, r.correct ? 'risk_allin_win' : 'risk_allin_lose',
      { name: p ? p.name : '', points: Math.abs(c.stakes[r.playerId].stake) }, this.rng);
  }

  // ---------- gorący ziemniak ----------
  newFuse() {
    const rt = this.roundType;
    const ms = rt.fuseMinMs + this.rng() * (rt.fuseMaxMs - rt.fuseMinMs);
    return Math.round(ms * this.timing.limitScale);
  }

  /** Bomba na start (i po wybuchu): lider, a przy remisie/zerach losowy gracz. */
  bombStarter(exceptId) {
    const ps = this.room.players.filter(p => p.id !== exceptId);
    const pool = ps.length ? ps : this.room.players;
    const top = Math.max.apply(null, pool.map(p => p.score));
    const best = pool.filter(p => p.score === top);
    return best[Math.floor(this.rng() * best.length)].id;
  }

  /** Po pytaniu w rundzie bomby: wybuch, zatrzymanie albo wybór, komu podać. Zwraca komentarz. */
  bombAfterQuestion(results) {
    const c = this.current;
    const b = this.bomb;
    if (!this.room.findById(b.holderId)) b.holderId = this.bombStarter();
    const holder = this.room.findById(b.holderId);
    const holderRes = results.filter(r => r.playerId === b.holderId)[0];
    // lont pali się tylko, gdy trzymający odpowiada
    const used = holderRes && holderRes.ms !== null ? holderRes.ms : Math.min(this.elapsed(), c.limitMs);
    b.fuseMs -= Math.max(0, used);
    const last = this.qIdx + 1 >= this.round.questions.length;
    const info = { fromId: b.holderId, holderId: b.holderId, passed: false, exploded: false, pending: false };
    c.bomb = info;
    if (c.exploded || b.fuseMs <= 0) {
      info.roundEnd = last;
      this.explode(info);
      return pickLine(this.lines, last ? 'bomb_end' : 'bomb_boom', { name: info.victimName, points: info.amount }, this.rng);
    }
    const options = this.room.players.filter(p => p.id !== b.holderId)
      .sort((x, y) => (y.connected ? 1 : 0) - (x.connected ? 1 : 0)).map(p => p.id);
    if (holderRes && holderRes.correct && options.length) {
      info.pending = true;
      info.options = options;
      info.last = last;
      info.endsAt = Date.now() + this.timing.passMs;
      this.setTimer(this.timing.passMs, () => this.autoPass());
      return pickLine(this.lines, 'bomb_choose', { name: holder ? holder.name : '' }, this.rng);
    }
    if (last) {
      info.roundEnd = true;
      this.explode(info);
      return pickLine(this.lines, 'bomb_end', { name: info.victimName, points: info.amount }, this.rng);
    }
    return pickLine(this.lines, 'bomb_keep', { name: holder ? holder.name : '' }, this.rng);
  }

  /** Trzymający bombę wybiera na telefonie, komu ją podać. */
  pass(playerId, targetId) {
    const c = this.current;
    if (this.phase !== 'reveal' || !c || !c.bomb || !c.bomb.pending) return { error: 'Teraz nie można podać bomby.' };
    if (c.bomb.fromId !== playerId) return { error: 'Bombę podaje ktoś inny.' };
    if (c.bomb.options.indexOf(targetId) < 0) return { error: 'Temu graczowi nie można podać bomby.' };
    this.doPass(targetId, false);
    return { ok: true };
  }

  /** Czas minął albo host dał „Dalej”: bomba do losowego gracza (najpierw obecni). */
  autoPass() {
    const c = this.current;
    if (this.phase !== 'reveal' || !c || !c.bomb || !c.bomb.pending) return;
    const ids = c.bomb.options.filter(id => { const p = this.room.findById(id); return p && p.connected; });
    const pool = ids.length ? ids : c.bomb.options;
    this.doPass(pool[Math.floor(this.rng() * pool.length)], true);
  }

  doPass(targetId, auto) {
    this.clearTimer();
    const info = this.current.bomb;
    const from = this.room.findById(info.fromId), to = this.room.findById(targetId);
    this.bomb.holderId = targetId;
    info.holderId = targetId;
    info.passed = true;
    info.pending = false;
    info.auto = !!auto;
    delete info.options;
    delete info.endsAt;
    let text;
    if (info.last) {
      // ostatnie pytanie rundy: bomba wybucha u tego, kto ją dostał
      info.roundEnd = true;
      this.explode(info);
      text = pickLine(this.lines, 'bomb_end', { name: info.victimName, points: info.amount }, this.rng);
    } else {
      text = pickLine(this.lines, auto ? 'bomb_pass_auto' : 'bomb_pass', { name: from ? from.name : '', target: to ? to.name : '' }, this.rng);
    }
    delete info.last;
    this.updateLeader();
    this.setComment(text);
    this.onChange();
  }

  explode(info) {
    const b = this.bomb;
    const victim = this.room.findById(b.holderId);
    const amount = victim ? Math.min(this.roundType.bombPenalty, victim.score) : 0;
    if (victim) {
      victim.score -= amount;
      victim.stats = victim.stats || { correct: 0, answered: 0, fastestMs: null, stolen: 0, booms: 0 };
      victim.stats.booms = (victim.stats.booms || 0) + 1;
    }
    info.exploded = true;
    info.victimId = b.holderId;
    info.victimName = victim ? victim.name : '';
    info.amount = amount;
    // nowa bomba: lider (ale nie ten, komu właśnie wybuchła); na koniec rundy już bez bomby
    b.holderId = info.roundEnd ? null : this.bombStarter(info.victimId);
    b.fuseMs = this.newFuse();
    info.holderId = b.holderId;
  }

  // ---------- złodziej punktów ----------
  /** Po odsłonięciu: najszybszy z dobrą odpowiedzią wybiera ofiarę. Zwraca komentarz albo ''. */
  prepareSteal(results) {
    const c = this.current;
    const good = results.filter(r => r.correct).sort((a, b) => a.ms - b.ms);
    if (!good.length || this.room.players.length < 2) return '';
    const thief = this.room.findById(good[0].playerId);
    const options = this.room.players.filter(p => p.id !== thief.id && p.score > 0)
      .sort((a, b) => b.score - a.score).map(p => p.id);
    if (!options.length) {
      c.steal = { thiefId: thief.id, victimId: null, amount: 0, pending: false };
      return pickLine(this.lines, 'steal_nobody', { thief: thief.name }, this.rng);
    }
    c.steal = { thiefId: thief.id, options, pending: true, endsAt: Date.now() + this.timing.stealMs };
    this.setTimer(this.timing.stealMs, () => this.autoSteal());
    return pickLine(this.lines, 'steal_wait', { thief: thief.name }, this.rng);
  }

  /** Wybór złodzieja z telefonu. */
  steal(playerId, victimId) {
    const c = this.current;
    if (this.phase !== 'reveal' || !c || !c.steal || !c.steal.pending) return { error: 'Teraz nie można kraść.' };
    if (c.steal.thiefId !== playerId) return { error: 'Kradnie ktoś inny.' };
    if (c.steal.options.indexOf(victimId) < 0) return { error: 'Temu graczowi nie można nic zabrać.' };
    this.doSteal(victimId, false);
    return { ok: true };
  }

  /** Czas minął (albo host klika „Dalej”): kradniemy liderowi. */
  autoSteal() {
    const c = this.current;
    if (this.phase !== 'reveal' || !c || !c.steal || !c.steal.pending) return;
    const ids = c.steal.options.slice().sort((a, b) => this.room.findById(b).score - this.room.findById(a).score);
    this.doSteal(ids[0], true);
  }

  doSteal(victimId, auto) {
    this.clearTimer();
    const c = this.current;
    const thief = this.room.findById(c.steal.thiefId);
    const victim = this.room.findById(victimId);
    const amount = Math.min(this.roundType.stealPoints, victim.score);
    victim.score -= amount;
    if (thief) {
      thief.score += amount;
      thief.stats = thief.stats || { correct: 0, answered: 0, fastestMs: null, stolen: 0 };
      thief.stats.stolen = (thief.stats.stolen || 0) + amount;
    }
    c.steal = { thiefId: c.steal.thiefId, victimId, amount, auto: !!auto, pending: false };
    this.updateLeader();
    this.setComment(pickLine(this.lines, auto ? 'steal_auto' : 'steal',
      { thief: thief ? thief.name : '', victim: victim.name, points: amount }, this.rng));
    this.onChange();
  }

  comment(results, prevLeader, leader) {
    const name = id => { const p = this.room.findById(id); return p ? p.name : ''; };
    const good = results.filter(r => r.correct);
    const many = this.room.players.length > 1;
    const rng = this.rng;
    if (!many) return pickLine(this.lines, good.length ? 'solo_correct' : 'solo_wrong', {}, rng);
    if (!good.length) return pickLine(this.lines, 'none', {}, rng);
    const fastest = good.slice().sort((a, b) => a.ms - b.ms)[0];
    if (fastest.ms < FAST_MS && rng() < 0.7) {
      return pickLine(this.lines, 'fast', { name: name(fastest.playerId), time: (fastest.ms / 1000).toFixed(1).replace('.', ',') }, rng);
    }
    if (leader && prevLeader && leader.id !== prevLeader) return pickLine(this.lines, 'leader', { name: leader.name }, rng);
    const answered = this.room.players.filter(p => this.current.answers[p.id]).length;
    if (good.length === this.room.players.length) return pickLine(this.lines, 'all', {}, rng);
    if (good.length === 1 && answered > 2) return pickLine(this.lines, 'lonely', { name: name(good[0].playerId) }, rng);
    return pickLine(this.lines, 'some', {}, rng);
  }

  standings() {
    const order = this.melt ? this.melt.outOrder : [];
    return this.room.players.slice().sort((a, b) => b.score - a.score || order.indexOf(b.id) - order.indexOf(a.id))
      .map(p => ({ id: p.id, name: p.name, score: p.score }));
  }

  // ---------- sterowanie hosta ----------
  next() {
    if (this.phase === 'intro') { this.clearTimer(); this.nextQuestion(); return true; }
    if (this.phase === 'bet') { this.closeBets(); return true; }
    if (this.phase === 'reveal') {
      if (this.current.steal && this.current.steal.pending) { this.autoSteal(); return true; }
      if (this.current.bomb && this.current.bomb.pending) { this.autoPass(); return true; }
      if (this.bomb && this.qIdx + 1 >= this.round.questions.length) this.bomb = null;
      if (this.qIdx + 1 < this.round.questions.length && !this.current.finalOver) this.nextQuestion();
      else { this.phase = 'ranking'; this.room.players.forEach(p => { p.prevScore = p.roundStartScore || 0; }); this.onChange(); }
      return true;
    }
    if (this.phase === 'ranking') {
      if (this.roundIdx + 1 < this.rounds.length) {
        this.roundIdx++;
        this.room.players.forEach(p => { p.roundStartScore = p.score; });
        this.startRound();
      } else this.finish();
      return true;
    }
    return false;
  }

  togglePause() {
    if (this.phase === 'question') {
      if (!this.paused) {
        this.paused = true;
        this.pausedAt = Date.now();
        this.clearTimer();
      } else if (this.current.reading) {
        this.paused = false;
        this.beginAnswering();          // po pauzie nie czytamy od nowa
        return true;
      } else {
        this.current.pausedTotal += Date.now() - this.pausedAt;
        this.paused = false;
        this.armQuestionTimer(500);
        this.playersChanged();
      }
    } else if (this.phase === 'intro') {
      if (!this.paused) { this.paused = true; this.clearTimer(); } else { this.paused = false; this.nextQuestion(); return true; }
    } else return false;
    this.onChange();
    return true;
  }

  finish() {
    this.clearTimer();
    this.phase = 'final';
    this.paused = false;
    this.onChange();
  }

  stop() { this.clearTimer(); this.phase = 'idle'; }

  // ---------- stan dla klientów (bez poprawnej odpowiedzi przed odsłonięciem!) ----------
  publicState() {
    const s = { phase: this.phase, paused: !!this.paused };
    if (!this.rounds) return s;
    const rt = this.roundType;
    s.round = { index: this.roundIdx, total: this.rounds.length, type: this.round.type, name: rt.name, desc: rt.desc, icon: rt.icon };
    s.questionNo = this.qIdx + 1;
    if (this.melt && this.phase !== 'final') {
      s.melt = { rate: this.melt.rate, bonus: this.melt.bonus, out: Object.keys(this.melt.out) };
    }
    if (this.bomb && this.bomb.holderId && this.phase !== 'ranking' && this.phase !== 'final') s.bombHolderId = this.bomb.holderId;
    s.questionsInRound = this.round.questions.length;
    if (this.phase === 'intro') s.remainingMs = this.paused ? null : Math.max(0, this.phaseEndsAt - Date.now());
    if (this.phase === 'bet' && this.current) {
      const c = this.current;
      const cat = categoryInfo(c.q.category);
      s.bet = {
        category: cat.name, categoryIcon: cat.icon, steps: BET_STEPS, maxStake: this.roundType.maxStake,
        remainingMs: Math.max(0, c.betEndsAt - Date.now()), limitMs: this.timing.betMs,
        done: Object.keys(c.bets)
      };
    }
    if ((this.phase === 'question' || this.phase === 'reveal') && this.current) {
      const c = this.current;
      const q = c.q;
      const cat = categoryInfo(q.category);
      s.question = {
        id: q.id,
        category: cat.name, categoryIcon: cat.icon,
        text: q.question,
        // przy odpowiedziach-obrazkach nazwy są ukryte aż do odsłonięcia (inaczej zdradzałyby odpowiedź)
        answers: c.reading ? null : c.order.map(i => q.answerImages && this.phase !== 'reveal' ? '' : q.answers[i]),
        answerImages: q.answerImages && !c.reading ? c.order.map(i => q.answerImages[i]) : null,
        reading: !!c.reading,
        readUrl: c.readUrl || null,
        image: q.image || null,
        limitMs: c.limitMs,
        remainingMs: Math.max(0, c.limitMs - this.elapsed()),
        answered: Object.keys(c.answers),
        stakes: c.stakes || null,
        // kafelki: i-ty w tileOrder znika po (i+1)·stepMs czasu odpowiadania
        tiles: c.tileOrder ? { order: c.tileOrder, cols: 4, rows: 3,
          stepMs: Math.round(c.limitMs * this.roundType.uncoverShare / c.tileOrder.length) } : null
      };
      if (this.phase === 'reveal') {
        s.question.correct = c.correct;
        s.question.results = c.results;
        s.question.comment = c.comment;
        s.question.commentUrl = c.commentUrl || null;
        s.question.fact = q.fact || '';
        if (c.steal) {
          s.question.steal = Object.assign({}, c.steal);
          if (c.steal.pending) s.question.steal.remainingMs = Math.max(0, c.steal.endsAt - Date.now());
          delete s.question.steal.endsAt;
        }
        if (c.bomb) {
          s.question.bomb = Object.assign({}, c.bomb);
          if (c.bomb.pending) s.question.bomb.remainingMs = Math.max(0, c.bomb.endsAt - Date.now());
          delete s.question.bomb.victimName;
          delete s.question.bomb.endsAt;
          delete s.question.bomb.last;
        }
        s.question.credit = q.credit || '';
        const nq = this.upcoming();
        s.nextImages = nq ? [].concat(nq.image ? [nq.image] : [], nq.answerImages || []) : [];
      }
    }
    if (this.phase === 'ranking' || this.phase === 'final') {
      s.isLastRound = this.roundIdx + 1 >= this.rounds.length;
    }
    if (this.phase === 'final') s.awards = this.awards();
    return s;
  }

  /** Tytuły na podium; w grze solo zamiast nich podsumowanie wyniku. */
  awards() {
    const ps = this.room.players.filter(p => p.stats);
    const out = [];
    if (this.room.players.length === 1) {
      const p = ps[0];
      if (!p) return out;
      out.push({ playerId: p.id, title: 'Trafienia', detail: p.stats.correct + ' z ' + p.stats.answered });
      if (p.stats.fastestMs !== null) out.push({ playerId: p.id, title: 'Najszybsza dobra odpowiedź', detail: (p.stats.fastestMs / 1000).toFixed(1).replace('.', ',') + ' s' });
      return out;
    }
    const fast = ps.filter(p => p.stats.fastestMs !== null).sort((a, b) => a.stats.fastestMs - b.stats.fastestMs)[0];
    if (fast && ps.length > 1) out.push({ playerId: fast.id, title: 'Najszybszy palec', detail: (fast.stats.fastestMs / 1000).toFixed(1).replace('.', ',') + ' s' });
    const acc = ps.filter(p => p.stats.answered > 0).sort((a, b) => b.stats.correct - a.stats.correct)[0];
    if (acc && ps.length > 1) out.push({ playerId: acc.id, title: 'Chodząca encyklopedia', detail: plural(acc.stats.correct, 'trafienie', 'trafienia', 'trafień') });
    const miss = ps.filter(p => p.stats.answered > 0).sort((a, b) => (b.stats.answered - b.stats.correct) - (a.stats.answered - a.stats.correct))[0];
    if (miss && ps.length > 2 && miss.stats.answered - miss.stats.correct > 0) out.push({ playerId: miss.id, title: 'Mistrz pudła', detail: plural(miss.stats.answered - miss.stats.correct, 'pudło', 'pudła', 'pudeł') });
    const thief = ps.filter(p => p.stats.stolen > 0).sort((a, b) => b.stats.stolen - a.stats.stolen)[0];
    const boom = ps.filter(p => p.stats.booms > 0).sort((a, b) => b.stats.booms - a.stats.booms)[0];
    if (boom) out.push({ playerId: boom.id, title: 'Saper amator', detail: plural(boom.stats.booms, 'wybuch', 'wybuchy', 'wybuchów') });
    if (thief) out.push({ playerId: thief.id, title: 'Król złodziei', detail: plural(thief.stats.stolen, 'punkt', 'punkty', 'punktów') + ' łupu' });
    return out;
  }
}

module.exports = { Game, ROUND_TYPES, LENGTHS, PER_ROUND_MIN, PER_ROUND_MAX, perRoundOf, lengthKeyOf, ROUND_PLAN, BET_STEPS, planFor, plural };
