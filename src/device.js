'use strict';
// Rozpoznawanie telefonu na podstawie User-Agent i (jeśli przeglądarka poda) modelu z Client Hints.

const BRANDS = [
  [/^SM-/i, 'Samsung'],
  [/^GT-/i, 'Samsung'],
  [/^Pixel/i, 'Google'],
  [/^(Redmi|POCO|Mi )/i, 'Xiaomi'],
  [/^M?2\d{3}[A-Z0-9]{3,}/, 'Xiaomi'],
  [/^moto/i, 'Motorola'],
  [/^XT\d/i, 'Motorola'],
  [/^CPH\d/i, 'OPPO'],
  [/^RMX\d/i, 'realme'],
  [/^V2\d{3}/i, 'vivo'],
  [/^(ONEPLUS|[A-Z]{2}\d{4}$)/i, 'OnePlus'],
  [/^(HUAWEI|[A-Z]{3}-[A-Z]{1,2}\d)/, 'Huawei'],
  [/^Nokia/i, 'Nokia'],
  [/^(motorola|LG|Sony|Xperia)/i, '']
];

function cleanModel(model) {
  if (!model) return '';
  let m = String(model).replace(/Build\/.*$/i, '').replace(/[;)].*$/, '').trim();
  if (!m || m === 'K' || /^Android/i.test(m) || /^wv$/i.test(m)) return '';
  if (m.length > 30) m = m.slice(0, 30);
  for (const [re, brand] of BRANDS) {
    if (re.test(m)) {
      if (!brand || m.toLowerCase().startsWith(brand.toLowerCase())) return m;
      return brand + ' ' + m;
    }
  }
  return m;
}

/**
 * Zwraca krótki, czytelny opis urządzenia, np. "iPhone", "Samsung SM-S911B", "Telefon z Androidem".
 * @param {string} ua nagłówek User-Agent
 * @param {string} [hintModel] model z navigator.userAgentData (Chrome na Androidzie)
 */
function describeDevice(ua, hintModel) {
  ua = String(ua || '');
  const fromHint = cleanModel(hintModel);
  if (fromHint) return fromHint;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  // iPadOS udaje Maca; prawdziwy Mac nie ma ekranu dotykowego, ale UA tego nie powie.
  if (/Macintosh/.test(ua) && /Mobile\//.test(ua)) return 'iPad';
  if (/Android/.test(ua)) {
    const m = ua.match(/Android [\d.]+;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?\)/);
    const model = m ? cleanModel(m[1]) : '';
    if (model) return model;
    return /Mobile/.test(ua) ? 'Telefon z Androidem' : 'Tablet z Androidem';
  }
  if (/Windows/.test(ua)) return 'Komputer (Windows)';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Linux/.test(ua)) return 'Komputer (Linux)';
  return 'Urządzenie';
}

module.exports = { describeDevice, cleanModel };
