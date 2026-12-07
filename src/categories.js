'use strict';
// Kategorie pytań: id → nazwa i ikonka (kolejność = kolejność w menu hosta)
const CATEGORIES = [
  { id: 'ogolna', name: 'Wiedza ogólna', icon: '🧠' },
  { id: 'polska', name: 'Polska', icon: '🇵🇱' },
  { id: 'swiat', name: 'Świat i podróże', icon: '🌍' },
  { id: 'muzyka', name: 'Muzyka', icon: '🎵' },
  { id: 'film', name: 'Film i seriale', icon: '🎬' },
  { id: 'sport', name: 'Sport', icon: '⚽' },
  { id: 'nauka', name: 'Nauka i przyroda', icon: '🔬' },
  { id: 'jedzenie', name: 'Jedzenie i kuchnia', icon: '🍝' },
  { id: 'tech', name: 'Technologia i gry', icon: '🎮' },
  { id: 'dziwne', name: 'Dziwne, ale prawdziwe', icon: '🤯' },
  { id: 'flagi', name: 'Flagi', icon: '🚩' },
  { id: 'kontury', name: 'Kontury państw', icon: '🗺️' },
  { id: 'stolice', name: 'Stolice państw', icon: '🏛️' },
  { id: 'mapy', name: 'Mapy świata', icon: '📍' },
  { id: 'histpl', name: 'Historia Polski', icon: '📜' },
  { id: 'histsw', name: 'Historia świata', icon: '🏺' },
  { id: 'matematyka', name: 'Podstawy matematyki', icon: '🔢' },
  { id: 'biologia', name: 'Podstawy biologii', icon: '🧬' },
  { id: 'fizyka', name: 'Podstawy fizyki', icon: '🧲' },
  { id: 'chemia', name: 'Podstawy chemii', icon: '🧪' },
  { id: 'ortografia', name: 'Ortografia', icon: '✏️' }
];
const BY_ID = {};
CATEGORIES.forEach(c => { BY_ID[c.id] = c; });

module.exports = { CATEGORIES, categoryInfo: id => BY_ID[id] || { id, name: id, icon: '❓' } };
