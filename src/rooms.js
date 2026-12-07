'use strict';
const crypto = require('crypto');

const CODE_LETTERS = 'ABCDEFGHJKLMNPRSTUWXYZ'; // bez I, O, Q, V – łatwiej przeczytać z kanapy
const MAX_PLAYERS = 8;
const COLORS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00', '#ec407a', '#00acc1'];
const EMOJIS = ['🐶', '🐱', '🦊', '🐻', '🐼', '🐸', '🐵', '🐯', '🦁', '🐮', '🐷', '🐔',
  '🐧', '🐙', '🦄', '🐝', '🐢', '🐬', '👻', '🤖', '👽', '🎃', '🌵', '🍕'];

function token() { return crypto.randomBytes(16).toString('hex'); }

class Room {
  constructor(code) {
    this.code = code;
    this.tvToken = token();
    this.game = null;
    this.settings = { categories: [], length: 'normal', perRound: 5, voice: true, sfx: true, uncover: false };
    this.players = []; // kolejność dołączania
    this.hostId = null;
    this.tvSockets = new Set();
    this.solo = false; // pokój „solo na telefonie”: bez ekranu, jeden gracz zdalny
    this.createdAt = Date.now();
    this.lastActive = Date.now();
  }

  touch() { this.lastActive = Date.now(); }

  findByToken(t) { return t ? this.players.find(p => p.token === t) || null : null; }
  findById(id) { return this.players.find(p => p.id === id) || null; }
  findByDevice(deviceId) {
    return deviceId ? this.players.find(p => p.deviceId === deviceId && !p.connected) || null : null;
  }

  usedColors() { return this.players.map(p => p.color); }

  /** Wybrane emoji, a gdy ktoś już je ma (albo jest złe): losowe wolne. */
  freeEmoji(preferred) {
    const taken = this.players.map(p => p.emoji);
    if (EMOJIS.indexOf(preferred) >= 0 && taken.indexOf(preferred) < 0) return preferred;
    const free = EMOJIS.filter(e => taken.indexOf(e) < 0);
    return free.length ? free[Math.floor(Math.random() * free.length)] : EMOJIS[this.players.length % EMOJIS.length];
  }

  freeColor(preferred) {
    const used = this.usedColors();
    if (preferred && COLORS.indexOf(preferred) >= 0 && used.indexOf(preferred) < 0) return preferred;
    return COLORS.find(c => used.indexOf(c) < 0) || COLORS[0];
  }

  addPlayer(info) {
    const name = String(info.name || '').replace(/\s+/g, ' ').trim();
    if (!name) return { error: 'Wpisz imię.' };
    if (name.length > 16) return { error: 'Imię może mieć najwyżej 16 znaków.' };
    if (this.players.length >= MAX_PLAYERS) return { error: 'Pokój jest pełny (8 graczy).' };
    if (this.players.some(p => p.name.toLowerCase() === name.toLowerCase())) {
      return { error: 'To imię jest już zajęte w tym pokoju.' };
    }
    const player = {
      id: token().slice(0, 8),
      token: token(),
      name,
      emoji: this.freeEmoji(info.emoji),
      color: this.freeColor(info.color),
      deviceId: info.deviceId || null,
      device: info.device || '',
      remote: !!info.remote,   // gra zdalnie: pytanie i odpowiedzi na telefonie
      connected: true,
      socketId: info.socketId || null,
      disconnectedAt: null,
      score: 0,
      prevScore: 0,
      roundStartScore: 0
    };
    this.players.push(player);
    if (!this.hostId) this.hostId = player.id;
    this.touch();
    return { player };
  }

  removePlayer(id) {
    this.players = this.players.filter(p => p.id !== id);
    if (this.hostId === id) this.pickNewHost();
    this.touch();
  }

  pickNewHost() {
    const next = this.players.find(p => p.connected) || this.players[0];
    this.hostId = next ? next.id : null;
  }

  setConnected(player, socketId) {
    player.connected = !!socketId;
    player.socketId = socketId || null;
    player.disconnectedAt = socketId ? null : Date.now();
    this.touch();
  }

  isEmpty() {
    return this.tvSockets.size === 0 && !this.players.some(p => p.connected);
  }

  get phase() { return this.game ? this.game.phase : 'lobby'; }

  publicState() {
    return {
      code: this.code,
      phase: this.phase,
      hostId: this.hostId,
      maxPlayers: MAX_PLAYERS,
      solo: this.solo,
      settings: this.settings,
      players: this.players.map(p => ({
        id: p.id, name: p.name, emoji: p.emoji, color: p.color,
        device: p.device, remote: !!p.remote, connected: p.connected, score: p.score, prevScore: p.prevScore || 0
      })),
      game: this.game ? this.game.publicState() : null
    };
  }
}

class RoomManager {
  constructor() { this.rooms = new Map(); }

  newCode() {
    for (let i = 0; i < 1000; i++) {
      let c = '';
      for (let j = 0; j < 4; j++) c += CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)];
      if (!this.rooms.has(c)) return c;
    }
    throw new Error('Brak wolnych kodów pokoju');
  }

  create() {
    const room = new Room(this.newCode());
    this.rooms.set(room.code, room);
    return room;
  }

  get(code) { return this.rooms.get(String(code || '').toUpperCase().trim()) || null; }

  byTvToken(t) {
    if (!t) return null;
    for (const r of this.rooms.values()) if (r.tvToken === t) return r;
    return null;
  }

  /** Szuka gracza po tokenie albo (zapasowo) po urządzeniu, we wszystkich pokojach. */
  findPlayer(tok, deviceId) {
    for (const r of this.rooms.values()) {
      const p = r.findByToken(tok);
      if (p) return { room: r, player: p, by: 'token' };
    }
    if (deviceId) {
      for (const r of this.rooms.values()) {
        const p = r.findByDevice(deviceId);
        if (p) return { room: r, player: p, by: 'device' };
      }
    }
    return null;
  }

  /** Pokoje z podłączonym ekranem – telefon może podpowiedzieć kod. */
  openLobbies() {
    const out = [];
    for (const r of this.rooms.values()) {
      if (r.tvSockets.size > 0) out.push(r.code);
    }
    return out;
  }

  /** Usuwa pokoje bez nikogo podłączonego dłużej niż maxIdleMs. */
  cleanup(maxIdleMs) {
    const now = Date.now();
    for (const [code, r] of this.rooms) {
      if (r.isEmpty() && now - r.lastActive > maxIdleMs) {
        if (r.game) r.game.stop();
        this.rooms.delete(code);
      }
    }
  }
}

module.exports = { Room, RoomManager, COLORS, EMOJIS, MAX_PLAYERS };
