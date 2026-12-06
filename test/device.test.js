'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { describeDevice } = require('../src/device');

test('rozpoznaje iPhone i iPad', () => {
  assert.strictEqual(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'), 'iPhone');
  assert.strictEqual(describeDevice('Mozilla/5.0 (iPad; CPU OS 16_0 like Mac OS X)'), 'iPad');
});

test('rozpoznaje model Androida z UA i z Client Hints', () => {
  assert.strictEqual(describeDevice('Mozilla/5.0 (Linux; Android 13; SM-S911B) AppleWebKit/537.36 Mobile Safari/537.36'), 'Samsung SM-S911B');
  assert.strictEqual(describeDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A) AppleWebKit/537.36 Mobile'), 'Google Pixel 8');
  // Nowy Chrome ukrywa model ("K"), ale podaje go przez Client Hints
  assert.strictEqual(describeDevice('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Mobile Safari/537.36'), 'Telefon z Androidem');
  assert.strictEqual(describeDevice('Mozilla/5.0 (Linux; Android 10; K) Mobile', 'Redmi Note 12'), 'Xiaomi Redmi Note 12');
});

test('inne urządzenia', () => {
  assert.strictEqual(describeDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'Komputer (Windows)');
  assert.strictEqual(describeDevice(''), 'Urządzenie');
});
