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
  // /health: stan dla autowdrażania (nie restartujemy, gdy ktoś gra)
  app.get('/health', (req, res) => {
    let players = 0;
    for (const r of rooms.rooms.values()) players += r.players.filter(p => p.connected).length;
    res.json({ ok: true, version: VERSION, rooms: rooms.rooms.size, players, busy: players > 0 });
  });
  app.use(express.static(pub, { maxAge: 0, index: false }));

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
      host: publicUrl.replace(/^https?:\/\//, ''), qr, state: room.publicState()
    };
  }

  function playerPayload(room, player) {
    return {
      code: room.code, token: player.token, playerId: player.id,
      state: room.publicState()
    };
  }

  function scheduleHostCheck(room) {
    setTimeout(() => {
      const host = room.findById(room.hostId);
      if (host && !host.connected && Date.now() - host.disconnectedAt >= HOST_HANDOVER_MS) {
        const other = room.players.find(p => p.connected);
        if (other) { room.hostId = other.id; broadcast(room); }
      }
    }, HOST_HANDOVER_MS + 100).unref();
  }

  io.on('connection', socket => {
    const cookieId = parseCookies(socket.handshake.headers.cookie)[DEVICE_COOKIE];
    const ua = socket.handshake.headers['user-agent'] || '';
    let deviceId = validDeviceId(cookieId) ? cookieId : null;
    let role = null;       // 'tv' | 'player'
    let room = null;
    let player = null;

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
      if (player && room) return ack({ error: 'Już jesteś w grze.' });
      const device = describeDevice(ua, data.model);
      const res = r.addPlayer({
        name: data.name, emoji: data.emoji, color: data.color,
        deviceId, device, socketId: socket.id
      });
      if (res.error) return ack({ error: res.error });
      attachPlayer(r, res.player);
      profiles.remember(deviceId, res.player);
      broadcast(r);
      ack(playerPayload(r, res.player));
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
        broadcast(room);
        if (room.hostId === player.id) scheduleHostCheck(room);
      }
    });
  });

  const cleanupTimer = setInterval(() => rooms.cleanup(ROOM_IDLE_MS), 60 * 1000);
  cleanupTimer.unref();

  return { app, server, io, rooms, profiles };
}

module.exports = { createApp, parseCookies };
