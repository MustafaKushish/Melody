// Draws the sleeves of the Melody catalogue and of the podcast, 800 × 800, in the typeface of the app.
// Usage: node tools/build-covers.cjs [output-dir]   (needs Playwright; default: the repository itself)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.resolve(process.argv[2] || root);
const font = fs.readFileSync(path.join(root, 'css/fonts/archivo-latin.woff2')).toString('base64');

const range = (n) => Array.from({ length: n }, (_, i) => i);
const text = (x, y, size, fill, s, { w = 720, st = 122, anchor = 'start', extra = '' } = {}) =>
  `<text x="${x}" y="${y}" fill="${fill}" text-anchor="${anchor}" style="font-size:${size}px;font-weight:${w};font-stretch:${st}%;letter-spacing:-.02em" ${extra}>${s}</text>`;

// One wave line as a closed shape down to the bottom edge
const wave = (y, amp, len, shift) => {
  let d = `M${-len + shift} ${y}`;
  for (let x = -len + shift; x < 900; x += len) d += ` q${len / 4} ${-amp} ${len / 2} 0 t${len / 2} 0`;
  return `${d} V820 H-400 Z`;
};

const SLEEVES = {
  // Lina Morgen, album „Neuer Tag“: two sleeves of one series – same sun, same place for the type
  'catalog/sonnenaufgang.jpg': `<rect width="800" height="800" fill="#ffc9a3"/>
    <circle cx="400" cy="540" r="262" fill="#f4502f"/>
    <rect y="540" width="800" height="260" fill="#3b1d4f"/>
    ${range(6).map((i) => `<rect x="${150 + i * 34}" y="${562 + i * 37}" width="${500 - i * 68}" height="${20 - i * 1.6}" rx="10" fill="${i < 3 ? '#f4502f' : '#ff9468'}"/>`).join('')}
    ${text(52, 126, 88, '#3b1d4f', 'Sonnenaufgang', { st: 104 })}${text(55, 178, 34, '#3b1d4f', 'Lina Morgen', { w: 540, st: 108 })}`,
  'catalog/gipfelglueck.jpg': `<rect width="800" height="800" fill="#bfe3d0"/>
    <circle cx="560" cy="372" r="122" fill="#f4502f"/>
    <path d="M-60 800 L250 330 L560 800Z" fill="#1f6f5c"/><path d="M250 330 L166 457 L214 440 L246 484 L292 436 L333 456Z" fill="#fff7ec"/>
    <path d="M250 800 L560 440 L880 800Z" fill="#134a45"/><path d="M560 440 L480 533 L528 524 L566 562 L600 520 L642 532Z" fill="#fff7ec"/>
    ${text(52, 126, 88, '#134a45', 'Gipfelglück', { st: 104 })}${text(55, 178, 34, '#134a45', 'Lina Morgen', { w: 540, st: 108 })}`,
  // Neon Boulevard: the road at night, only lamps and lane marks
  'catalog/nachtfahrt.jpg': `<rect width="800" height="800" fill="#10143f"/>
    <circle cx="592" cy="176" r="78" fill="#f3e9ff"/><circle cx="622" cy="156" r="70" fill="#10143f"/>
    <path d="M382 392 H418 L800 800 H0Z" fill="#1f2768"/>
    ${range(5).map((i) => { const a = i / 5, y = 410 + 400 * a * a + i * 12, h = 14 + i * 21, w = 3 + i * 6; return `<path d="M${400 - w / 2} ${y} H${400 + w / 2} L${400 + w} ${y + h} H${400 - w}Z" fill="#f3e9ff"/>`; }).join('')}
    <path d="M382 392 L0 640 V700Z" fill="#ff3d81"/><path d="M382 392 L0 744 V800 H22Z" fill="#ff3d81" opacity=".55"/>
    <path d="M418 392 L800 640 V700Z" fill="#46d5ff"/><path d="M418 392 L800 744 V800 H778Z" fill="#46d5ff" opacity=".55"/>
    ${text(52, 126, 96, '#f3e9ff', 'Nacht')}${text(52, 222, 96, '#f3e9ff', 'fahrt')}${text(55, 276, 34, '#46d5ff', 'Neon Boulevard', { w: 540, st: 108 })}`,
  // Kaffee & Vinyl: a cup from above that is a record as well, and rain on the window
  'catalog/regentropfen.jpg': `<rect width="800" height="800" fill="#4d6f7d"/>
    ${range(14).map((i) => { const x = 70 + (i % 7) * 118, y = 225 + Math.floor(i / 7) * 300 + (i % 2) * 128; return `<path d="M${x} ${y} l-34 104" stroke="#9fc0c9" stroke-width="7" stroke-linecap="round"/>`; }).join('')}
    <path d="M676 470 q104 -20 104 62 t-116 74" fill="none" stroke="#f3e6d2" stroke-width="38" stroke-linecap="round"/>
    <circle cx="446" cy="520" r="250" fill="#f3e6d2"/><circle cx="446" cy="520" r="212" fill="#3a2119"/>
    ${range(5).map((i) => `<circle cx="446" cy="520" r="${190 - i * 24}" fill="none" stroke="#6b4030" stroke-width="4"/>`).join('')}
    <circle cx="446" cy="520" r="70" fill="#e08a4b"/><circle cx="446" cy="520" r="11" fill="#3a2119"/>
    ${text(52, 126, 88, '#f3e6d2', 'Regentropfen', { st: 104 })}${text(55, 178, 34, '#f3e6d2', 'Kaffee &amp; Vinyl', { w: 540, st: 108 })}`,
  // Die Wellen: five swells and a ball
  'catalog/sommerwind.jpg': `<rect width="800" height="800" fill="#ffd84d"/>
    <circle cx="600" cy="300" r="96" fill="#ff6b4a"/><path d="M600 204 a96 96 0 0 1 0 192 a150 150 0 0 0 0 -192Z" fill="#fff6dc"/><path d="M600 204 a96 96 0 0 0 0 192 a150 150 0 0 1 0 -192Z" fill="#fff6dc"/>
    ${[['#7fd3e6', 398, 84, 400, 40], ['#35a7cf', 482, 76, 360, -90], ['#fff6dc', 566, 64, 420, 120], ['#1c6fae', 604, 64, 420, 120], ['#123f7d', 700, 56, 340, -20]].map(([c, y, a, l, s]) => `<path d="${wave(y, a, l, s)}" fill="${c}"/>`).join('')}
    ${text(52, 126, 96, '#123f7d', 'Sommer')}${text(52, 222, 96, '#123f7d', 'wind')}${text(55, 276, 34, '#123f7d', 'Die Wellen', { w: 540, st: 108 })}`,
  // Puls 128: the beat itself, type as the picture
  'catalog/energie.jpg': `<rect width="800" height="800" fill="#e6212f"/>
    <path d="M-20 470 H150 L212 330 L302 690 L396 250 L482 610 L546 420 L590 470 H820" fill="none" stroke="#17060c" stroke-width="64" stroke-linejoin="round"/>
    <path d="M-20 470 H150 L212 330 L302 690 L396 250 L482 610 L546 420 L590 470 H820" fill="none" stroke="#ffe14d" stroke-width="20" stroke-linejoin="round"/>
    ${text(48, 142, 128, '#17060c', 'Energie')}${text(752, 752, 34, '#17060c', 'Puls 128', { w: 640, st: 108, anchor: 'end' })}`,
  // Melody Insider: the five bars of the mark in conversation
  'podcasts/melody-insider/cover.jpg': `<rect width="800" height="800" fill="#ffb454"/>
    <path d="M96 250 H704 a44 44 0 0 1 44 44 V596 a44 44 0 0 1 -44 44 H330 L212 752 V640 H96 a44 44 0 0 1 -44 -44 V294 a44 44 0 0 1 44 -44Z" fill="#1d1426"/>
    ${[[190, 90], [280, 190], [370, 270], [460, 170], [550, 110]].map(([x, h]) => `<rect x="${x + 6}" y="${445 - h / 2}" width="48" height="${h}" fill="#ffb454"/>`).join('')}
    ${text(50, 126, 88, '#1d1426', 'Melody Insider', { st: 104 })}${text(53, 178, 34, '#1d1426', 'Der Podcast mit Lea &amp; Max', { w: 540, st: 108 })}`,
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 800 } });
  await page.setContent(`<style>@font-face{font-family:Archivo;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:100 900;font-stretch:62% 125%}
    body{margin:0}svg{display:block;font-family:Archivo}</style><svg id="s" viewBox="0 0 800 800" width="800" height="800"></svg>`);
  for (const [file, svg] of Object.entries(SLEEVES)) {
    await page.evaluate(async (s) => { document.getElementById('s').innerHTML = s; await document.fonts.load('720 90px Archivo'); await document.fonts.ready; }, svg);
    const target = path.join(out, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    await page.screenshot({ path: target, type: 'jpeg', quality: 86 });
    console.log(file, fs.statSync(target).size);
  }
  await browser.close();
})();
