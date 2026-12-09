'use strict';
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { RoomManager, COLORS, EMOJIS } = require('./rooms');
const { describeDevice } = require('./device');
const { ProfileStore } = require('./profiles');
const { QuestionBank } = require('./questions');
const { Game, LENGTHS, planFor, perRoundOf, lengthKeyOf } = require('./game');
const { Tts } = require('./tts');
const { createAdmin } = require('./admin');

const DEVICE_COOKIE = 'qd';
const VERSION = (() => {
  try {
    return require('child_process').execSync('git rev-parse --short HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch (e) { return 'dev'; }
})();
const HOST_HANDOVER_MS = 60 * 1000;     // host offline dłużej niż minutę → nowy host
const ROOM_IDLE_MS = 30 * 60 * 1000;    // pusty pokój znika po 30 min

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function validDeviceId(id) { return typeof id === 'string' && /^[a-f0-9]{32}$/.test(id); }

function createApp(opts) {
  opts = opts || {};
  const publicUrl = (opts.publicUrl || process.env.PUBLIC_URL || 'http://localhost:3100').replace(/\/+$/, '');
  const rooms = new RoomManager();
  const profiles = opts.profiles || new ProfileStore();
  const dataDir = path.join(__dirname, '..', 'data');
  const bank = opts.bank || QuestionBank.fromDir(path.join(dataDir, 'questions'), [path.join(dataDir, 'custom.json')]);
  let hostLines = {};
  try { hostLines = JSON.parse(require('fs').readFileSync(path.join(dataDir, 'host-lines.json'), 'utf8')); } catch (e) {}
  const timing = opts.timing || {};
  const handoverMs = opts.hostHandoverMs || HOST_HANDOVER_MS;
  const voice = opts.voice || new Tts();
  console.log('Pytań w banku: ' + bank.all.length + ', lektor: ' + (voice.available ? 'tak (' + path.basename(voice.model) + ')' : 'nie'));

  const app = express();
  app.set('trust proxy', 'loopback');
  app.disable('x-powered-by');

  // Każde urządzenie dostaje trwały identyfikator (ciasteczko na 2 lata).
  app.use((req, res, next) => {
    const id = parseCookies(req.headers.cookie)[DEVICE_COOKIE];
    if (!validDeviceId(id)) {
      const fresh = crypto.randomBytes(16).toString('hex');
      res.append('Set-Cookie', DEVICE_COOKIE + '=' + fresh + '; Max-Age=63072000; Path=/; SameSite=Lax' +
        (req.secure ? '; Secure' : ''));
    }
    next();
  });

  const pub = path.join(__dirname, '..', 'public');
  app.get(['/', '/join'], (req, res) => res.sendFile(path.join(pub, 'index.html')));
  app.get(['/tv', '/ekran'], (req, res) => res.sendFile(path.join(pub, 'tv.html')));
  app.get(['/zasady', '/rules'], (req, res) => res.sendFile(path.join(pub, 'zasady.html')));
  // panel pytań
  const admin = createAdmin({
    bank, password: opts.adminPassword,
    file: opts.customFile !== undefined ? opts.customFile : (opts.bank ? null : path.join(dataDir, 'custom.json'))
  });
  app.get(['/admin', '/admin/'], (req, res) => res.sendFile(path.join(pub, 'admin.html')));
  app.use('/admin/api', admin.router);
  // /health: stan dla autowdrażania (nie restartujemy, gdy ktoś gra)
  app.get('/api/categories', (req, res) => res.json(bank.categories()));
  app.get('/health', (req, res) => {
    let players = 0;
    for (const r of rooms.rooms.values()) players += r.players.filter(p => p.connected).length;
    res.json({ ok: true, version: VERSION, rooms: rooms.rooms.size, players, busy: players > 0 });
  });
  app.use(express.static(pub, { maxAge: 0, index: false }));
  // nagrania lektora: nazwa = hash treści, więc można je długo trzymać w pamięci przeglądarki
  app.use('/tts', express.static(voice.dir, { maxAge: '30d', immutable: true, fallthrough: false }));

  const server = http.createServer(app);
  const io = new Server(server, { pingInterval: 10000, pingTimeout: 8000 });

  function broadcast(room) {
    io.to('room:' + room.code).emit('room:state', room.publicState());
  }

  function joinUrl(code) { return publicUrl + '/?r=' + code; }

  async function tvPayload(room) {
    const url = joinUrl(room.code);
    const qr = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    return {
      code: room.code, tvToken: room.tvToken, joinUrl: url,
      host: publicUrl.replace(/^https?:\/\//, ''), qr, state: room.publicState(),
      categories: bank.categories(), lengths: LENGTHS, roundCounts: { solo: planFor(1).length, multi: planFor(2).length }, voiceAvailable: voice.available
    };
  }

  function playerPayload(room, player) {
    const g = room.game;
    const mine = g && g.current && g.current.answers[player.id];
    return {
      code: room.code, token: player.token, playerId: player.id,
      state: room.publicState(),
      myChoice: mine && (g.phase === 'question' || g.phase === 'reveal') ? mine.choice : null,
      myBet: g && g.phase === 'bet' && g.current.bets[player.id] !== undefined ? g.current.bets[player.id] : null,
      categories: bank.categories(), lengths: LENGTHS, roundCounts: { solo: planFor(1).length, multi: planFor(2).length }, voiceAvailable: voice.available
    };
  }

  function scheduleHostCheck(room) {
    setTimeout(() => {
      const host = room.findById(room.hostId);
      if (host && !host.connected && Date.now() - host.disconnectedAt >= handoverMs) {
        const other = room.players.find(p => p.connected);
        if (other) { room.hostId = other.id; broadcast(room); }
      }
    }, handoverMs + 100).unref();
  }

  // ---------- gra ----------
  function startGame(room) {
    if (room.game && room.game.phase !== 'final') return { error: 'Gra już trwa.' };
    if (!room.players.length) return { error: 'Brak graczy.' };
    if (room.game) room.game.stop();
    const game = new Game(room, { bank, hostLines, timing, voice, onChange: () => broadcast(room) });
    room.game = game;
    const res = game.start(room.settings);
    if (res.error) { room.game = null; broadcast(room); }
    return res;
  }

  function backToLobby(room) {
    if (room.game) room.game.stop();
    room.game = null;
    room.players.forEach(p => { p.score = 0; p.prevScore = 0; });
    broadcast(room);
  }

  /** Wspólne „Dalej” dla hosta i pilota TV. */
  function advance(room) {
    if (!room.game) return startGame(room);
    if (room.game.phase === 'final') { backToLobby(room); return { ok: true }; }
    return room.game.next() ? { ok: true } : { error: 'Teraz nie można przejść dalej.' };
  }

  io.on('connection', socket => {
    const cookieId = parseCookies(socket.handshake.headers.cookie)[DEVICE_COOKIE];
    const ua = socket.handshake.headers['user-agent'] || '';
    let deviceId = validDeviceId(cookieId) ? cookieId : null;
    let role = null;       // 'tv' | 'player'
    let room = null;
    let player = null;
    // wersja kodu: klient po restarcie serwera z nową wersją sam się przeładuje
    socket.emit('version', (opts && opts.version) || VERSION);

    function attachPlayer(r, p) {
      room = r; player = p; role = 'player';
      if (p.socketId && p.socketId !== socket.id) {
        const old = io.sockets.sockets.get(p.socketId);
        if (old) old.disconnect(true);
      }
      r.setConnected(p, socket.id);
      socket.join('room:' + r.code);
    }

    // ---------- TV ----------
    socket.on('tv:hello', async (data, ack) => {
      if (typeof ack !== 'function') return;
      data = data || {};
      let r = rooms.byTvToken(data.tvToken);
      if (!r || data.fresh) r = rooms.create();
      room = r; role = 'tv';
      r.tvSockets.add(socket.id);
      r.touch();
      socket.join('room:' + r.code);
      ack(await tvPayload(r));
    });

    // ---------- Telefon ----------
    socket.on('phone:hello', (data, ack) => {
      if (typeof ack !== 'function') return;
      data = data || {};
      if (!deviceId && validDeviceId(data.deviceId)) deviceId = data.deviceId;
      const device = describeDevice(ua, data.model);
      const found = rooms.findPlayer(data.token, deviceId);
      // Automatyczny powrót: ten sam token i gracz nie jest podłączony z innej karty.
      if (found && found.by === 'token') {
        const other = found.player.socketId && io.sockets.sockets.get(found.player.socketId);
        if (!found.player.connected || !other) {
          attachPlayer(found.room, found.player);
          broadcast(found.room);
          return ack({ resumed: playerPayload(found.room, found.player), device });
        }
      }
      ack({
        device,
        profile: profiles.get(deviceId),
        rejoin: found && found.by === 'device' ? { code: found.room.code, name: found.player.name } : null,
        openRooms: rooms.openLobbies(),
        colors: COLORS, emojis: EMOJIS
      });
    });

    socket.on('player:rejoin', (data, ack) => {
      if (typeof ack !== 'function') return;
      const r = rooms.get(data && data.code);
      const p = r && r.findByDevice(deviceId);
      if (!p) return ack({ error: 'Nie znaleziono Twojego miejsca w grze.' });
      attachPlayer(r, p);
      broadcast(r);
      ack(playerPayload(r, p));
    });

    socket.on('player:join', (data, ack) => {
      if (typeof ack !== 'function') return;
      data = data || {};
      const r = rooms.get(data.code);
      if (!r) return ack({ error: 'Nie ma pokoju o takim kodzie. Sprawdź kod na telewizorze.' });
      if (r.solo) return ack({ error: 'Ten pokój to gra solo na telefonie, nie można do niego dołączyć.' });
      if (player && room) return ack({ error: 'Już jesteś w grze.' });
      const device = describeDevice(ua, data.model);
      const res = r.addPlayer({
        name: data.name, emoji: data.emoji, color: data.color,
        remote: !!data.remote, deviceId, device, socketId: socket.id
      });
      if (res.error) return ack({ error: res.error });
      attachPlayer(r, res.player);
      profiles.remember(deviceId, res.player);
      broadcast(r);
      ack(playerPayload(r, res.player));
    });

    // Gra solo na telefonie: nowy pokój bez ekranu, jeden gracz w trybie zdalnym (wszystko na telefonie)
    socket.on('player:solo', (data, ack) => {
      if (typeof ack !== 'function') return;
      data = data || {};
      if (player && room) return ack({ error: 'Już jesteś w grze.' });
      const r = rooms.create();
      r.solo = true;
      const res = r.addPlayer({
        name: data.name, emoji: data.emoji, color: data.color,
        remote: true, deviceId, device: describeDevice(ua, data.model), socketId: socket.id
      });
      if (res.error) { rooms.rooms.delete(r.code); return ack({ error: res.error }); }
      attachPlayer(r, res.player);
      profiles.remember(deviceId, res.player);
      broadcast(r);
      ack(playerPayload(r, res.player));
    });

    // Gracz przełącza: przy ekranie ↔ zdalnie (w lobby i w trakcie gry)
    socket.on('player:remote', (data, ack) => {
      if (role !== 'player' || !room || !player) return reply(ack, { error: 'Nie jesteś w grze.' });
      player.remote = room.solo ? true : !!(data && data.remote);
      room.touch();
      broadcast(room);
      reply(ack);
    });

    // ---------- host ----------
    function hostOnly(ack) {
      if (role !== 'player' || !room || !player || room.hostId !== player.id) {
        if (typeof ack === 'function') ack({ error: 'Tylko host może to zrobić.' });
        return false;
      }
      room.touch();
      return true;
    }
    function reply(ack, res) { if (typeof ack === 'function') ack(res || { ok: true }); }

    socket.on('host:settings', (data, ack) => {
      if (!hostOnly(ack)) return;
      if (room.game) return reply(ack, { error: 'Ustawienia zmienia się przed grą.' });
      data = data || {};
      const known = bank.categories().map(c => c.id);
      if (Array.isArray(data.categories)) room.settings.categories = data.categories.filter(c => known.indexOf(c) >= 0);
      // liczba pytań na rundę: wpisana (1–15) albo z gotowej długości
      if (data.perRound !== undefined || LENGTHS[data.length]) {
        const per = perRoundOf(data.perRound !== undefined ? { perRound: Number(data.perRound) } : { length: data.length });
        room.settings.perRound = per;
        room.settings.length = lengthKeyOf(per);
      }
      if (typeof data.voice === 'boolean') room.settings.voice = data.voice;
      if (typeof data.sfx === 'boolean') room.settings.sfx = data.sfx;
      if (typeof data.uncover === 'boolean') room.settings.uncover = data.uncover;
      broadcast(room);
      reply(ack);
    });
    socket.on('host:start', (data, ack) => { if (hostOnly(ack)) reply(ack, startGame(room)); });
    socket.on('host:next', (data, ack) => { if (hostOnly(ack)) reply(ack, advance(room)); });
    socket.on('host:pause', (data, ack) => {
      if (!hostOnly(ack)) return;
      reply(ack, room.game && room.game.togglePause() ? { ok: true } : { error: 'Teraz nie można zatrzymać.' });
    });
    socket.on('host:end', (data, ack) => {
      if (!hostOnly(ack)) return;
      if (room.game && room.game.phase !== 'final') room.game.finish();
      else backToLobby(room);
      reply(ack);
    });

    socket.on('player:answer', (data, ack) => {
      if (role !== 'player' || !room || !player || !room.game) return reply(ack, { error: 'Nie ma gry.' });
      reply(ack, room.game.answer(player.id, data && data.choice));
    });

    socket.on('player:bet', (data, ack) => {
      if (role !== 'player' || !room || !player || !room.game) return reply(ack, { error: 'Nie ma gry.' });
      reply(ack, room.game.placeBet(player.id, data && data.amount));
    });

    socket.on('player:steal', (data, ack) => {
      if (role !== 'player' || !room || !player || !room.game) return reply(ack, { error: 'Nie ma gry.' });
      reply(ack, room.game.steal(player.id, data && data.victimId));
    });

    socket.on('player:pass', (data, ack) => {
      if (role !== 'player' || !room || !player || !room.game) return reply(ack, { error: 'Nie ma gry.' });
      reply(ack, room.game.pass(player.id, data && data.targetId));
    });

    // Pilot TV: OK = Dalej (gdy host zgubi telefon)
    socket.on('tv:next', (data, ack) => {
      if (role !== 'tv' || !room) return reply(ack, { error: 'Brak pokoju.' });
      room.touch();
      reply(ack, advance(room));
    });

    socket.on('player:leave', (data, ack) => {
      if (room && player) {
        const r = room;
        r.removePlayer(player.id);
        socket.leave('room:' + r.code);
        room = null; player = null; role = null;
        broadcast(r);
      }
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('disconnect', () => {
      if (role === 'tv' && room) {
        room.tvSockets.delete(socket.id);
        room.touch();
      } else if (role === 'player' && room && player && player.socketId === socket.id) {
        room.setConnected(player, null);
        if (room.game) room.game.playersChanged();
        broadcast(room);
        if (room.hostId === player.id) scheduleHostCheck(room);
      }
    });
  });

  const cleanupTimer = setInterval(() => rooms.cleanup(ROOM_IDLE_MS), 60 * 1000);
  cleanupTimer.unref();

  return { app, server, io, rooms, profiles, bank, voice };
}

module.exports = { createApp, parseCookies };
