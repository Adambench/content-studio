// The "paper" look (`Look: paper`): a land cut out of paper, lit from behind, inside three paper arches. The camera
// walks along it as I speak, and each stretch shows what my words name (never a person, an animal or the unseen); the
// sky goes from night to dawn. My words are words.js's. Every frame is a pure function of the time.
// Each sheet of paper is painted once, with its shadow, and only moved after that: working the shadows out for every
// frame is some twenty times slower.
const W = captions({ family: 'Playfair Display', weight: 600, tracking: '-.015em', color: '#fff4dd', pad: 140, soft: 0.44, shadow: 'text-shadow:0 3px 24px #0d0820f0,0 0 6px #0d0820b0', top: 790, countedTop: 1130, sourceTop: 1690, arabicBottom: 1180, countTop: 470, scale: 0.94 });

const rnd = (i) => ((Math.sin(i * 127.1 + 311.7) * 43758.5453) % 1 + 1) % 1;
const p = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
const lit = '#ffcf85';

// ---- painting ----
const sheetOf = (w, h) => {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  return [c, c.getContext('2d')];
};
/** The shapes of a piece of SVG (paths, rects, circles, ellipses, moved groups), painted on a canvas. */
function paint(g, svg) {
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${svg}</svg>`, 'image/svg+xml');
  const each = (el) => {
    const n = (a) => Number(el.getAttribute(a) ?? 0);
    g.save();
    const m = el.transform?.baseVal.consolidate()?.matrix;
    if (m) g.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    if (el.tagName === 'g' || el.tagName === 'svg') [...el.children].forEach(each);
    else {
      let path = new Path2D();
      if (el.tagName === 'path') path = new Path2D(el.getAttribute('d'));
      else if (el.tagName === 'rect') path.roundRect(n('x'), n('y'), n('width'), n('height'), n('rx'));
      else if (el.tagName === 'circle') path.arc(n('cx'), n('cy'), n('r'), 0, 7);
      else path.ellipse(n('cx'), n('cy'), n('rx'), n('ry'), 0, 0, 7);
      g.globalAlpha *= Number(el.getAttribute('opacity') ?? 1);
      const fill = el.getAttribute('fill');
      if (fill && fill !== 'none') {
        g.fillStyle = fill;
        g.fill(path, el.getAttribute('fill-rule') ?? 'nonzero');
      }
      const stroke = el.getAttribute('stroke');
      if (stroke) {
        g.strokeStyle = stroke;
        g.lineWidth = n('stroke-width');
        g.lineCap = el.getAttribute('stroke-linecap') ?? 'butt';
        g.stroke(path);
      }
    }
    g.restore();
  };
  each(doc.documentElement);
}
/** A cut sheet with the shadow it throws (a CSS filter). `top` is where its canvas starts on the picture. */
function cut(w, h, svg, shadow, top = 0) {
  const [flat, f] = sheetOf(w, h);
  f.translate(0, -top);
  paint(f, svg);
  const [c, g] = sheetOf(w, h);
  g.filter = shadow;
  g.drawImage(flat, 0, 0);
  return c;
}
/** The shadow a sheet throws, with the light that leaks round its edge. */
const SHEET = 'drop-shadow(0 -3px 5px #ffc9862e) drop-shadow(0 -12px 22px #0a061c8c)';

// ---- the sky: night, and the dawn that comes over it ----
function sky(rx, ry, cy, stops) {
  const [c, g] = sheetOf(1080, 1920);
  g.translate(540, cy);
  g.scale(1, ry / rx);
  const fill = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  for (const [at, colour] of stops) fill.addColorStop(at, colour);
  g.fillStyle = fill;
  g.fillRect(-2000, -4000, 4000, 8000);
  return c;
}
const night = sky(900, 760, 1267, [[0, '#8a5a86'], [0.38, '#4a3670'], [0.7, '#1d1c46'], [1, '#0f1230']]);
const dawn = sky(1000, 760, 1306, [[0, '#ffcf8f'], [0.3, '#e0866f'], [0.58, '#7a4f7c'], [0.82, '#2a3162'], [1, '#1a2250']]);
const [star, sg] = sheetOf(48, 48);
sg.shadowColor = '#ffdf9e';
sg.shadowBlur = 14;
paint(sg, '<circle cx="24" cy="24" r="6" fill="#ffeecb"/>');
const stars = Array.from({ length: 70 }, (_, i) => ({ x: 90 + rnd(i) * 900, y: 90 + rnd(i + 70) * 900, size: (2 + rnd(i + 9) * 3.5) * 4, pace: 0.8 + rnd(i + 200) * 1.6 }));
const moon = cut(1080, 700, p('M726 352A86 86 0 1 0 796 498A71 71 0 1 1 726 352Z', '#ffeec2'), 'drop-shadow(0 0 26px #ffd98aaa) drop-shadow(0 0 70px #ffc46a66)');

// ---- what stands on the land, each drawn from its own middle on the ground (y grows downwards) ----
const rect = (x, y, w, h, fill, r = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const arch = (x, y, w, h, fill) => p(`M${x - w / 2} ${y}V${y - h + w / 2}Q${x - w / 2} ${y - h + 6} ${x} ${y - h}Q${x + w / 2} ${y - h + 6} ${x + w / 2} ${y - h + w / 2}V${y}Z`, fill);
const crescent = (x, y, r, fill) => p(`M${x + r * 0.3} ${y - r}A${r} ${r} 0 1 0 ${x + r} ${y + r * 0.3}A${r * 0.8} ${r * 0.8} 0 1 1 ${x + r * 0.3} ${y - r}Z`, fill);
function palm(x, h, lean, f) {
  const tx = x + lean, ty = -h;
  const frond = (a, len, droop) => {
    const ex = tx + Math.cos(a) * len, ey = ty + Math.sin(a) * len * 0.6 + droop;
    const mx = tx + Math.cos(a) * len * 0.55, my = ty + Math.sin(a) * len * 0.75 - 50;
    return p(`M${tx} ${ty}Q${mx} ${my - 20} ${ex} ${ey}Q${mx} ${my + 34} ${tx} ${ty + 14}Z`, f);
  };
  return (
    p(`M${x - 20} 40Q${x - 6} ${-h * 0.55} ${tx - 9} ${ty}L${tx + 11} ${ty}Q${x + 26} ${-h * 0.55} ${x + 24} 40Z`, f) +
    [[3.35, 200, 90], [3.95, 190, 20], [4.55, 140, -20], [5.15, 185, 10], [5.9, 205, 80], [2.8, 150, 100], [0.35, 160, 110]].map(([a, l, d]) => frond(a, l * (h / 480), d * (h / 480))).join('') +
    [[-12, 16], [10, 20], [0, 34]].map(([dx, dy]) => `<circle cx="${tx + dx}" cy="${ty + dy}" r="11" fill="${f}"/>`).join('')
  );
}
const PLACES = {
  mosque: { re: /^(mosques?|masjids?|adhan|athan|pray(s|ed|ing)?|prayers?|salah|fajr|sujud|jumu'?ah)$/, art: (f) =>
    rect(-262, -210, 524, 260, f) + p('M-160 -205C-185 -330 -75 -372 0 -446C75 -372 185 -330 160 -205Z', f) + rect(-4, -486, 8, 48, f) + crescent(0, -506, 22, lit) +
    [-325, 325].map((x) => rect(x - 26, -500, 52, 550, f) + rect(x - 42, -388, 84, 18, f, 6) + p(`M${x - 34} -496Q${x - 30} -550 ${x} -600Q${x + 30} -550 ${x + 34} -496Z`, f) + arch(x, -420, 22, 50, lit)).join('') +
    [-190, -95, 95, 190].map((x) => arch(x, -60, 46, 92, lit)).join('') + arch(0, 0, 92, 156, lit) },
  palm: { re: /^(palms?|dates?|date-palm|desert)$/, art: (f) => palm(-170, 500, 50, f) + palm(90, 380, -30, f) + palm(230, 270, 30, f) },
  house: { re: /^(house|houses|household|home|neighbou?rs?|family|famil(y|ies)|parents?)$/, art: (f) =>
    rect(-270, -250, 300, 300, f) + rect(30, -350, 230, 400, f) + [-270, -210, -150, -90, -30].map((x) => rect(x, -274, 34, 28, f)).join('') + [30, 100, 170, 226].map((x) => rect(x, -374, 34, 28, f)).join('') +
    arch(-130, 0, 84, 150, lit) + rect(-232, -172, 54, 58, lit, 6) + rect(90, -270, 50, 66, lit, 24) + rect(176, -270, 50, 66, lit, 24) + rect(132, -130, 56, 60, lit, 6) + palm(372, 330, -26, f) },
  door: { re: /^(doors?|knock(ed|ing|s)?|enter(ed|ing|s)?|open(s|ed|ing)?)$/, art: (f) =>
    p('M-300 50V-360H-180Q-150 -480 0 -520Q150 -480 180 -360H300V50Z', f) + arch(0, 0, 220, 390, lit) + p('M-110 0V-282Q-110 -370 -30 -388L-30 24Z', f) + `<circle cx="-48" cy="-170" r="9" fill="${lit}"/>` + [-270, -220, 220, 270].map((x) => rect(x - 15, -392, 30, 34, f)).join('') },
  mountain: { re: /^(mountains?|hills?|cave|rock|stone)$/, art: (f) =>
    p('M-480 50L-210 -420L-120 -300L40 -560L190 -330L260 -400L480 50Z', f) + p('M40 -560L-28 -452L22 -478L52 -436L96 -470ZM-210 -420L-252 -346L-214 -362L-186 -336L-164 -360Z', '#d9bfd0') },
  sea: { re: /^(seas?|ocean|waves?|rivers?|streams?|ships?|boats?|ark|sail(s|ed|ing)?|drown(s|ed|ing)?)$/, art: (f) =>
    p('M-30 -130V-500Q150 -380 168 -150Z', '#e9cfc2') + p('M-48 -150V-430Q-180 -300 -196 -164Z', '#c9a6b4') + rect(-40, -520, 9, 400, f) + p('M-220 -132H200Q160 -60 100 -50H-120Q-190 -66 -220 -132Z', f) +
    [-70, -20].map((y, k) => p(`M-540 ${y}${' q45 -46 90 0 t90 0'.repeat(6)}V60H-540Z`, k ? f : '#432d60')).join('') },
  tree: { re: /^(trees?|seeds?|plant(s|ed|ing)?|grow(s|ing|n)?|grew|fruit|sapling)$/, art: (f) =>
    p('M-34 50Q-10 -120 -26 -250L-130 -350L-110 -366L-12 -300L0 -420L22 -418L22 -300L110 -380L128 -362L30 -250Q18 -120 44 50Z', f) +
    [[0, -470, 120], [-130, -410, 95], [135, -420, 100], [-70, -520, 85], [85, -525, 80], [-200, -350, 60], [215, -352, 62]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`).join('') +
    Array.from({ length: 26 }, (_, i) => `<ellipse cx="${(-190 + rnd(i + 3) * 380).toFixed(0)}" cy="${(-540 + rnd(i + 33) * 190).toFixed(0)}" rx="13" ry="6" transform="rotate(${(rnd(i + 5) * 180).toFixed(0)} ${(-190 + rnd(i + 3) * 380).toFixed(0)} ${(-540 + rnd(i + 33) * 190).toFixed(0)})" fill="${lit}" opacity=".8"/>`).join('') },
  tents: { re: /^(tents?|camp|battle|battlefield|army|siffin|badr|uhud)$/, art: (f) =>
    [[-250, 270, 260], [30, 360, 360], [290, 240, 220]].map(([x, w, h]) => p(`M${x - w / 2} 40L${x} ${-h}L${x + w / 2} 40Z`, f) + p(`M${x - w * 0.12} 40L${x} ${-h * 0.55}L${x + w * 0.12} 40Z`, lit) + rect(x - 4, -h - 40, 8, 46, f)).join('') },
  book: { re: /^(books?|read(s|ing)?|quran|qur'an|recite[ds]?|reciting|knowledge|learn(s|ed|ing)?|verses?|ayah|surah|study)$/, art: (f) =>
    p('M-190 40L90 -230L124 -204L-150 50ZM190 40L-90 -230L-124 -204L150 50Z', f) + '<g transform="translate(0 52)">' + p('M0 -250Q-100 -330 -250 -300V-420Q-100 -450 0 -370Q100 -450 250 -420V-300Q100 -330 0 -250Z', '#f6e3bd') + p('M-6 -370H6V-252H-6Z', f) +
    [-392, -362, -332].map((y) => p(`M-218 ${y + 14}Q-120 ${y - 8} -32 ${y + 26}M32 ${y + 26}Q120 ${y - 8} 218 ${y + 14}`, 'none', `stroke="#8d6b6b" stroke-width="7" stroke-linecap="round"`)).join('') + '</g>' },
  well: { re: /^(wells|water|zamzam|drink(s|ing)?|drank|thirst|thirsty|cups?|wudu|ablution)$/, art: (f) =>
    rect(-140, -180, 280, 230, f, 12) + rect(-165, -196, 330, 34, f, 12) + rect(-128, -440, 24, 260, f) + rect(104, -440, 24, 260, f) + p('M-180 -430L0 -520L180 -430Z', f) + rect(-3, -440, 6, 150, lit) + p('M-34 -292H34L24 -232H-24Z', lit) +
    [-120, -60, 0, 60].map((x, i) => rect(x, -150 + (i % 2) * 52, 52, 30, '#432d60', 5)).join('') },
  rain: { re: /^(rain(s|ed|ing)?|clouds?|storms?)$/, art: () =>
    [-230, -130, -30, 70, 170, 250].map((x, i) => rect(x - 2, -430, 4, 150 + rnd(i) * 150, '#cbb6d6') + p(`M${x} ${-280 + rnd(i) * 150}q22 34 0 50q-22 -16 0 -50Z`, '#d7e4ff')).join('') +
    p('M-250 -420Q-360 -430 -330 -500Q-300 -560 -210 -540Q-170 -640 -50 -600Q40 -660 130 -580Q250 -610 270 -520Q350 -500 320 -440Q300 -410 240 -420Z', '#e9dbe8') },
  road: { re: /^(roads?|paths?|journeys?|travel(s|led|ling|ler)?|walk(s|ed|ing)?|steps?|way)$/, art: (f) =>
    p('M-520 50Q-230 -250 40 -262Q300 -262 520 50Z', f) + p('M-130 50Q80 -50 -30 -120Q-110 -180 30 -261L52 -260Q-20 -184 60 -130Q220 -40 110 50Z', '#e8b98d') + palm(-230, 330, 40, f) + palm(250, 250, -24, f) },
};

// ---- the stretches: what each one shows comes from what I say while the camera is on it ----
const cuts = changes(3.6);
const skipAll = D.skip.includes('all');
// "Drawings: no boat" and the like, by the names the ink look uses too.
const ALSO = { sea: ['waves', 'boat'], well: ['cup'], tents: ['tent'] };
const skipped = (n) => [n, ...(ALSO[n] ?? [])].some((w) => D.skip.includes(w));
// When each place was last on screen: a new one comes first, and one seen long ago can come back.
const last = new Map();
const CALM = ['palm', 'mountain', 'house', 'tree', 'mosque', 'tents', 'road'];
const seed = [...saidBetween(0, DUR)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);
const places = cuts.map((a, k) => {
  const said = saidBetween(a, cuts[k + 1] ?? DUR);
  if (skipAll || UNSEEN.test(said)) return null;
  const words = said.toLowerCase().replace(/’/g, "'").replace(/[^a-z' -]/g, ' ').split(/\s+/).map((w) => w.replace(/'s$/, ''));
  const fresh = (n) => !skipped(n) && (!last.has(n) || k - last.get(n) > 3);
  const named = Object.keys(PLACES).find((n) => fresh(n) && words.some((w) => PLACES[n].re.test(w)));
  // Nothing named: the calm place unseen the longest, in an order of this video's own.
  const calm = CALM.map((_, i) => CALM[(seed + k + i) % CALM.length]).filter((n) => !skipped(n) && last.get(n) !== k - 1);
  const name = named ?? calm.sort((x, y) => (last.get(x) ?? -9) - (last.get(y) ?? -9))[0] ?? null;
  if (name) last.set(name, k);
  return name;
});

// ---- the sheets of land, far to near; each moves at its own pace ----
const N = cuts.length;
const PAD = 600;
/** Nothing on the land reaches higher than this. */
const TOP = 1000;
const ridge = (x, base, a, k) => base + a * (Math.sin(x / 310 + k) * 0.6 + Math.sin(x / 137 + k * 2.3) * 0.28 + Math.sin(x / 71 + k * 5.1) * 0.12);
function land(width, base, a, k, fill) {
  let d = `M${-PAD} 1960`;
  for (let x = -PAD; x <= width; x += 40) d += `L${x} ${ridge(x, base, a, k).toFixed(1)}`;
  return p(`${d}L${width} 1960Z`, fill);
}
function sheet(pace, inner) {
  const w = Math.ceil((N - 1) * 1080 * pace + 1080 + PAD);
  return [cut(w, 1920 - TOP, inner(w), SHEET, TOP), pace];
}
const sheets = [
  sheet(0.28, (w) => land(w, 1370, 90, 1.4, '#9a7099')),
  sheet(0.55, (w) => land(w, 1475, 70, 4.1, '#6b4a7c')),
  sheet(1, (w) => places.map((name, k) => (name ? `<g transform="translate(${k * 1080 + 540} 1610) scale(.84)">${PLACES[name].art('#2c1b45')}</g>` : '')).join('') + land(w, 1620, 26, 2.2, '#2c1b45')),
  sheet(1.35, (w) =>
    land(w, 1760, 42, 0.6, '#160d29') +
    Array.from({ length: Math.ceil(w / 130) }, (_, i) => {
      const x = i * 130 + rnd(i + 400) * 90 - 100, y = ridge(x, 1760, 42, 0.6) + 8, h = 34 + rnd(i + 500) * 56;
      return p(`M${x - 34} ${y}Q${x - 30} ${y - h * 0.6} ${x - 44} ${y - h}Q${x - 6} ${y - h * 0.6} ${x - 4} ${y - h * 1.3}Q${x + 10} ${y - h * 0.5} ${x + 44} ${y - h * 0.95}Q${x + 22} ${y - h * 0.4} ${x + 34} ${y}Z`, '#160d29');
    }).join('')),
];

// ---- in front of it all: the three arches it is seen through, and the grain of the paper ----
const hole = (side, top) => `M${side} 1990V560C${side} ${top + 240} 360 ${top + 90} 540 ${top}C720 ${top + 90} ${1080 - side} ${top + 240} ${1080 - side} 560V1990Z`;
const [front, fg] = sheetOf(1080, 1920);
for (const [side, top, fill] of [[96, 190, '#4a3468'], [64, 128, '#2f2150'], [32, 66, '#191133']]) fg.drawImage(cut(1080, 1920, p(`M-40 -40H1120V1990H-40Z${hole(side, top)}`, fill, 'fill-rule="evenodd"'), 'drop-shadow(0 0 10px #ffc27a59) drop-shadow(0 6px 24px #0a061ca6)'), 0, 0);
const [grain, gg] = sheetOf(360, 360);
for (let y = 0, i = 0; y < 360; y += 2) {
  for (let x = 0; x < 360; x += 2, i++) {
    const v = rnd(i * 0.37 + 11) - 0.5;
    gg.fillStyle = v > 0 ? `rgba(255,240,220,${(v * 0.13).toFixed(3)})` : `rgba(8,2,20,${(-v * 0.17).toFixed(3)})`;
    gg.fillRect(x, y, 2, 2);
  }
}
fg.fillStyle = fg.createPattern(grain, 'repeat');
fg.fillRect(0, 0, 1080, 1920);

// An ayah's Arabic takes the sky: the moon steps back while it is there.
const arabicAt = D.units.flatMap((u, i) => (u.quote?.arabic ? [[u.words[0][1] - 0.1, Math.min(u.words[u.words.length - 1][2] + 0.9, D.units[i + 1]?.words[0][1] ?? DUR)]] : []));
const behindArabic = (t) => Math.max(0, ...arabicAt.map(([a, b]) => pr(t, a - 0.4, a + 0.2) * (1 - pr(t, b - 0.3, b + 0.3))));

/** Where the camera is, in stretches: it walks on at each change, and drifts a little while it stays. */
function walk(t) {
  let at = 0;
  for (let k = 1; k < N; k++) at += io(pr(t, cuts[k] - 0.55, cuts[k] + 0.75));
  const k = Math.max(0, cuts.findLastIndex((c) => t >= c));
  const drift = (i) => (pr(t, cuts[i], cuts[i + 1] ?? DUR) - 0.5) * 0.05;
  return at + mix(drift(Math.max(0, k - 1)), drift(k), io(pr(t, cuts[k] - 0.2, cuts[k] + 0.9)));
}

const [view, g] = sheetOf(1080, 1920);
view.style.cssText = 'display:block';
document.getElementById('stage').appendChild(view);
function render(t) {
  W.render(t);
  const at = walk(t);
  const day = io(pr(t, DUR * 0.45, DUR));
  g.globalAlpha = 1;
  g.drawImage(night, 0, 0);
  g.globalAlpha = day;
  g.drawImage(dawn, 0, 0);
  stars.forEach((s, i) => {
    g.globalAlpha = (0.55 + 0.45 * Math.sin(t * s.pace + i)) * (1 - day * 0.75);
    g.drawImage(star, s.x - s.size / 2, s.y - s.size / 2, s.size, s.size);
  });
  g.globalAlpha = skipped('moon') ? 0 : (1 - day * 0.7) * (1 - 0.86 * behindArabic(t));
  g.drawImage(moon, -at * 14, t * 2.2);
  g.globalAlpha = 1;
  for (const [c, pace] of sheets) g.drawImage(c, -at * 1080 * pace, TOP);
  g.drawImage(front, 0, 0);
}

window.__heights = () => W.heights();
start(render);
