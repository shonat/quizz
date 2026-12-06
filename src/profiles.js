'use strict';
// Profile urządzeń: deviceId -> { name, emoji, color, device, lastSeen, joins }.
// Dzięki temu telefon, który już grał, od razu ma wpisane imię i awatar.
const fs = require('fs');
const path = require('path');

class ProfileStore {
  constructor(file) {
    this.file = file === undefined ? path.join(__dirname, '..', 'data', 'profiles.json') : file;
    this.data = {};
    this.timer = null;
    if (this.file && fs.existsSync(this.file)) {
      try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) { this.data = {}; }
    }
  }
  get(deviceId) {
    return deviceId && Object.prototype.hasOwnProperty.call(this.data, deviceId) ? this.data[deviceId] : null;
  }
  remember(deviceId, info) {
    if (!deviceId) return;
    const prev = this.get(deviceId) || { joins: 0 };
    this.data[deviceId] = {
      name: info.name, emoji: info.emoji, color: info.color, device: info.device,
      lastSeen: new Date().toISOString(), joins: (prev.joins || 0) + 1
    };
    this.scheduleSave();
  }
  scheduleSave() {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      try {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data, null, 1));
        fs.renameSync(this.file + '.tmp', this.file);
      } catch (e) { console.error('Nie zapisano profili:', e.message); }
    }, 2000);
    if (this.timer.unref) this.timer.unref();
  }
}

module.exports = { ProfileStore };
