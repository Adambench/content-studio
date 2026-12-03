// The "ink on paper" look, drawn in the browser from data (window.INK, made by server/src/islamic/ink.ts): one long
// sheet that writes itself as I speak. Every frame is a pure function of the time. No network, no randomness.
const D = window.INK;
const DUR = D.duration;
const INK = '#1f2a3c', RED = '#a8321f', GOLD = '#b8862d', NS = 'http://www.w3.org/2000/svg';
const page = document.getElementById('page');

// ---- time ----
const cl = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const mix = (a, b, p) => a + (b - a) * p;
const out = (p) => 1 - Math.pow(1 - cl(p), 3);
const io = (p) => ((p = cl(p)), p * p * p * (p * (p * 6 - 15) + 10));
const pr = (t, a, b) => cl((t - a) / Math.max(0.001, b - a));
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const FONT = "'Playfair Display','Noto Naskh Arabic',serif";
const items = [];
const el = (html, css, to = page) => {
  const d = document.createElement('div');
  d.style.cssText = css;
  d.innerHTML = html;
  to.appendChild(d);
  return d;
};
const svg = (y, h, inner) =>
  el(`<svg xmlns="${NS}" width="1080" height="${h}" viewBox="0 0 1080 ${h}" fill="none" stroke="${INK}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" style="overflow:visible">${inner}</svg>`, `position:absolute;left:0;top:${y}px;width:1080px;height:${h}px`);
/** The lines of a drawing (class "s") drawn one after the other between two times. */
function strokes(d, a, b) {
  const L = [...d.querySelectorAll('.s')];
  L.forEach((p) => {
    p.setAttribute('pathLength', 1);
    p.style.strokeDasharray = '1 1.02';
  });
  items.push((t) =>
    L.forEach((p, i) => {
      const from = a + ((b - a) * i * 0.7) / L.length;
      const q = io(pr(t, from, from + (b - a) * 0.3));
      p.style.strokeDashoffset = 1 - q;
      p.style.opacity = q > 0 ? 1 : 0;
    }),
  );
}
const wipe = (span, q) => {
  span.style.clipPath = q >= 1 ? 'none' : `inset(-20% ${100 - q * 112}% -30% -6%)`;
  span.style.opacity = q > 0 ? 1 : 0;
};

// ---- numbers I say ----
const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function number(word) {
  const w = word.toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (/^\d+$/.test(w)) return Number(w);
  if (w === 'hundred') return 100;
  const [a, b] = w.split('-');
  if (UNITS.includes(w)) return UNITS.indexOf(w);
  return TENS.indexOf(a) > 1 ? TENS.indexOf(a) * 10 + Math.max(0, UNITS.indexOf(b)) : null;
}
/** How many times a clause says to do something ("say SubhanAllah thirty-three times"), from 3 to 100. */
function timesIn(words) {
  for (let i = words.length - 1; i > 0; i--) {
    if (!/^times\b/i.test(words[i][0])) continue;
    let n = number(words[i - 1][0]);
    // "twenty five times" written as two words
    const before = i > 1 ? number(words[i - 2][0]) : null;
    if (n !== null && n < 10 && before !== null && before >= 20 && before < 100 && before % 10 === 0) n += before;
    return n !== null && n >= 3 && n <= 100 ? n : null;
  }
  return null;
}

// ---- the blocks: phrases of at most five words, and the counts as rings of dots ----
const blocks = [];
D.units.forEach((unit, u) => {
  const clauses = [];
  let run = [];
  unit.words.forEach((w, i) => {
    run.push(w);
    if (/[.?!,;:…]["”’']?$/.test(w[0]) || i === unit.words.length - 1) {
      clauses.push(run);
      run = [];
    }
  });
  const lastWord = unit.words[unit.words.length - 1];
  const accent = (w) => (number(w[0]) ?? 0) >= 2 || (!unit.quote && w === lastWord && !/:["”’']?$/.test(w[0]) && !/^(because|that|this|them|then|they|with|from|your|have|will|were|when|what|said|says)$/i.test(w[0].replace(/[^a-z]/gi, '')) && w[0].replace(/[^\p{L}]/gu, '').length >= 4);
  for (let c = 0; c < clauses.length; c++) {
    const groups = [];
    while (c + groups.length < clauses.length && groups.length < 3) {
      const words = clauses[c + groups.length];
      const n = timesIn(words);
      if (n === null || words.length > 9) break;
      groups.push({ words, n, start: words[0][1], end: words[words.length - 1][2] });
    }
    if (groups.length && (groups.length === 1 || groups.every((g) => g.n <= 34))) {
      blocks.push({ u, unit, rose: groups, s: groups[0].start, e: groups[groups.length - 1].end });
      c += groups.length - 1;
      continue;
    }
    const words = clauses[c];
    const size = Math.ceil(words.length / Math.ceil(words.length / 5));
    for (let i = 0; i < words.length; i += size) {
      const w = words.slice(i, i + size);
      blocks.push({ u, unit, w, accent, s: w[0][1], e: w[w.length - 1][2], text: w.map((x) => x[0]).join(' ') });
    }
  }
});

// ---- the drawings: things only, never a person, an animal or anything of the unseen ----
const line = (d, extra = '') => `<path class="s" ${extra} d="${d}"/>`;
const red = `stroke="${RED}"`, gold = `stroke="${GOLD}"`;
const circle = (x, y, r, extra) => line(`M${x} ${y - r}A${r} ${r} 0 1 1 ${x - 0.1} ${y - r}`, extra);
const rays = (x, y, a, b, n, extra) => Array.from({ length: n }, (_, k) => (k * 2 * Math.PI) / n).map((g) => line(`M${(x + Math.cos(g) * a).toFixed(1)} ${(y + Math.sin(g) * a).toFixed(1)}L${(x + Math.cos(g) * b).toFixed(1)} ${(y + Math.sin(g) * b).toFixed(1)}`, extra)).join('');
const star = (x, y, r = 16) => line(`M${x} ${y - r}V${y + r}M${x - r} ${y}H${x + r}`, gold);
const DRAWINGS = {
  mill: { re: /^(hand ?mill|mill|millstone|grind(ing|s)?)$/, h: 500, spin: [540, 250], art: () => circle(540, 250, 230) + circle(540, 250, 212) + circle(540, 250, 38) + Array.from({ length: 16 }, (_, k) => (k * Math.PI) / 8).map((g) => { const at = (r, a) => `${(540 + Math.cos(g + a) * r).toFixed(1)} ${(250 + Math.sin(g + a) * r).toFixed(1)}`; return line(`M${at(58, 0)}Q${at(130, 0.16)} ${at(200, 0.42)}`, 'stroke-width="3.5"'); }).join('') + line('M672 160l.1 .1', `${red} stroke-width="20"`) },
  mosque: { re: /^(mosques?|masjids?|adhan|athan)$/, h: 420, art: () => line('M300 400V240H780V400') + line('M380 240Q390 110 540 60Q690 110 700 240') + line('M540 60V24') + line('M830 400V90L856 40L882 90V400M822 150H890') + line('M490 400V320Q495 280 540 262Q585 280 590 320V400', red) + line('M220 400H930') },
  door: { re: /^(doors?|home|knock(ed|ing|s)?|enter(ed|ing|s)?)$/, h: 430, art: () => line('M400 420V190Q410 70 540 20Q670 70 680 190V420') + line('M432 420V200Q442 110 540 66Q638 110 648 200V420') + line('M540 66V420') + line('M340 420H740') + line('M512 258a11 11 0 1 0 .1 0M568 258a11 11 0 1 1 -.1 0', red) },
  house: { re: /^(house|houses|household|neighbou?rs?)$/, h: 380, art: () => line('M330 360V150H750V360') + line('M310 150H770M330 118V150M750 118V150M330 118H750') + line('M500 360V262Q505 226 540 212Q575 226 580 262V360', red) + line('M390 210H440V262H390ZM640 210H690V262H640Z') + line('M240 360H840') },
  moon: { re: /^(nights?|tonight|bed|sleep(ing|s)?|slept|moon)$/, h: 300, art: () => line('M590 30A125 125 0 1 0 650 235A100 100 0 1 1 590 30Z') + [[700, 60], [760, 150], [690, 190], [360, 80], [320, 190]].map(([a, b]) => star(a, b)).join('') },
  sun: { re: /^(sun|sunrise|morning|dawn|fajr|daybreak)$/, h: 320, art: () => line('M400 260A140 140 0 0 1 680 260', red) + [-160, -135, -110, -90, -70, -45, -20].map((d) => (d * Math.PI) / 180).map((g) => line(`M${(540 + Math.cos(g) * 170).toFixed(0)} ${(260 + Math.sin(g) * 170).toFixed(0)}L${(540 + Math.cos(g) * 222).toFixed(0)} ${(260 + Math.sin(g) * 222).toFixed(0)}`, gold)).join('') + line('M200 262Q370 250 540 262T880 262') },
  tents: { re: /^(tents?|camp|siffin|badr|uhud|battle|battlefield|army)$/, h: 290, art: () => line('M130 270L300 80L470 270') + line('M300 80V50M300 140L262 270M300 140L340 270') + line('M400 270L570 30L760 270') + line('M570 30V0M570 110L526 270M570 110L620 270') + line('M700 200L800 100L950 270') + line('M60 272Q300 260 540 272T1020 272', gold) },
  lantern: { re: /^(lamps?|lanterns?|light|candles?)$/, h: 420, art: () => line('M540 20V70M500 96Q505 70 540 70Q575 70 580 96') + line('M450 150L500 96H580L630 150Z') + line('M450 150V330H630V150M510 150V330M570 150V330') + line('M450 330L480 372H600L630 330') + line('M540 290Q506 250 540 196Q574 250 540 290Z', red) },
  book: { re: /^(books?|read(ing|s)?|quran|qur'an|recite[ds]?|reciting|knowledge|learn(ed|ing|s)?|verses?|ayah|surah)$/, h: 320, art: () => line('M540 80Q430 20 270 60V270Q430 232 540 290Q650 232 810 270V60Q650 20 540 80Z') + line('M540 80V290') + line('M320 112Q420 92 495 128M320 160Q420 140 495 176M320 208Q420 188 495 224', 'stroke-width="3.5"') + line('M760 112Q660 92 585 128M760 160Q660 140 585 176M760 208Q660 188 585 224', 'stroke-width="3.5"') + line('M540 290V318', red) },
  palm: { re: /^(palms?|dates?|date-palm)$/, h: 420, art: () => line('M530 410Q560 260 540 140M566 410Q588 260 552 140') + line('M545 140Q440 60 330 130M545 140Q450 100 370 220M545 140Q640 40 760 120M545 140Q650 90 730 212M545 140Q530 40 590 10') + line('M520 158a12 12 0 1 0 .1 0M572 166a12 12 0 1 0 .1 0M546 186a12 12 0 1 0 .1 0', red) + line('M380 412H720', gold) },
  tree: { re: /^(trees?)$/, h: 400, art: () => line('M520 390Q530 300 520 220M566 390Q556 300 566 220') + line('M540 30Q430 10 400 90Q310 110 350 190Q380 250 470 232Q540 262 610 232Q700 250 730 190Q770 110 680 90Q650 10 540 30Z') + line('M450 140Q480 120 510 140M580 120Q610 100 640 122M520 190Q548 172 576 190', red) + line('M380 392H700', gold) },
  seed: { re: /^(seeds?|plant(ed|ing|s)?|grow(s|ing|n)?|grew|sapling)$/, h: 320, art: () => line('M540 290Q530 200 540 110') + line('M540 170Q450 160 420 80Q520 80 540 170Z') + line('M540 130Q620 110 650 30Q560 36 540 130Z', red) + line('M400 290Q540 256 680 290') },
  mountain: { re: /^(mountains?|hills?|cave)$/, h: 340, art: () => line('M120 320L400 60L560 230L690 110L960 320') + line('M332 124L400 160L452 116M640 158L690 186L738 150', 'stroke-width="3.5"') + line('M80 322H1000', gold) },
  waves: { re: /^(seas?|ocean|waves?|rivers?|streams?)$/, h: 240, art: () => [40, 110, 180].map((y, i) => line(`M${180 + i * 40} ${y + 30}q45 -60 90 0t90 0t90 0t90 0t90 0t90 0`, i === 1 ? red : '')).join('') },
  boat: { re: /^(ships?|boats?|ark|sail(ed|ing|s)?)$/, h: 340, art: () => line('M320 220H760L700 290H380Z') + line('M540 220V30') + line('M540 40Q690 110 700 196H540') + line('M540 70Q440 130 420 196H540', red) + line('M220 316q45 -36 90 0t90 0t90 0t90 0t90 0t90 0t90 0') },
  cup: { re: /^(cups?|drink(s|ing)?|drank|water|thirst|thirsty|milk|zamzam|wudu|ablution)$/, h: 300, art: () => line('M410 90Q420 260 500 268H580Q660 260 670 90') + line('M410 90A130 26 0 1 1 670 90A130 26 0 1 1 410 90') + line('M428 150Q484 130 540 150T652 150', red) + line('M380 284H700') },
  bread: { re: /^(bread|food|eat(s|ing)?|ate|meals?|hungry|hunger|fed|feed(s|ing)?|iftar|suhoor|suhur)$/, h: 280, art: () => line('M330 130H750Q740 250 600 258H480Q340 250 330 130Z') + line('M380 130Q390 50 470 60Q540 10 610 60Q690 50 700 130') + line('M450 100L480 76M530 92L560 64M610 100L640 78', red) + line('M420 274H660') },
  rain: { re: /^(rain(s|ed|ing)?|clouds?|storms?)$/, h: 340, art: () => line('M390 190Q300 190 310 120Q330 60 410 76Q450 10 540 30Q620 10 660 84Q760 76 760 140Q750 190 690 190Z') + [390, 470, 550, 630, 700].map((x, i) => line(`M${x} 230L${x - 18} ${288 + (i % 2) * 24}`, i % 2 ? red : '')).join('') },
  road: { re: /^(roads?|paths?|journeys?|travell?(ed|er|ers|ing|s)?|traveler|desert|strangers?)$/, h: 320, art: () => line('M150 120Q340 60 540 112T930 100') + line('M470 116Q600 160 500 210Q380 260 420 310M520 114Q700 160 620 214Q560 262 640 310') + line('M530 150Q566 166 560 186M520 224Q494 244 500 264', red) + circle(790, 48, 34, gold) },
  mat: { re: /^(pray(s|ed|ing)?|prayers?|salah|sujud|prostrat(e|es|ed|ing|ion)|sajdah)$/, h: 400, art: () => line('M380 30H700V370H380Z') + line('M410 60H670V340H410Z', 'stroke-width="3.5"') + line('M450 340V190Q460 120 540 90Q620 120 630 190V340', red) + [400, 440, 480, 520, 560, 600, 640, 680].map((x) => line(`M${x} 370V394M${x} 30V6`, 'stroke-width="3"')).join('') },
  coins: { re: /^(money|wealth|coins?|charity|sadaqah|zakah|zakat|debts?|rich|dinars?|dirhams?|gold)$/, h: 300, art: () => [270, 230, 190, 150].map((y) => line(`M350 ${y - 20}A90 22 0 1 0 530 ${y - 20}V${y}A90 22 0 0 1 350 ${y}V${y - 20}`)).join('') + [270, 230].map((y) => line(`M570 ${y - 20}A90 22 0 1 0 750 ${y - 20}V${y}A90 22 0 0 1 570 ${y}V${y - 20}`, gold)).join('') + circle(660, 110, 54, red) },
  letter: { re: /^(letters?|messages?|send|sent)$/, h: 280, art: () => line('M340 40H740V260H340Z') + line('M340 40L540 170L740 40', red) + line('M340 260L480 132M740 260L600 132', 'stroke-width="3.5"') },
  phone: { re: /^(phones?|scroll(s|ed|ing)?|screens?|social)$/, h: 380, art: () => line('M470 10H610Q640 10 640 40V340Q640 370 610 370H470Q440 370 440 340V40Q440 10 470 10Z') + line('M440 60H640M440 316H640') + line('M480 120H600M480 160H600M480 200H560', red) + circle(540, 343, 10) },
  clock: { re: /^(clock|hours?|minutes?|seconds)$/, h: 340, art: () => circle(540, 170, 150) + rays(540, 170, 122, 138, 12, 'stroke-width="3.5"') + line('M540 170V76', red) + line('M540 170L606 208', red) },
  key: { re: /^(keys?|locked|unlock(s|ed)?)$/, h: 220, art: () => circle(390, 110, 70) + circle(390, 110, 34, gold) + line('M460 110H760M700 110V160M740 110V176', red) },
  heart: { re: /^(hearts?|loves?|loved)$/, h: 320, art: () => line('M540 290Q330 170 360 90Q400 10 480 40Q530 60 540 110Q550 60 600 40Q680 10 720 90Q750 170 540 290Z', red) },
  wall: { re: /^(walls?|bricks?|buil(d|ds|t|ding))$/, h: 270, art: () => [0, 1, 2, 3].map((r) => line(`M330 ${30 + r * 56}H750`) + [0, 1, 2, 3].map((c) => line(`M${(r % 2 ? 400 : 330) + c * 140} ${30 + r * 56}V${86 + r * 56}`, r === 1 && c === 2 ? red : '')).join('')).join('') + line('M330 254H750') },
};
// A line about the unseen (Paradise, the Fire, the grave, the angels) gets no drawing at all.
const UNSEEN = /\b(paradise|jannah|garden|hell|hellfire|jahannam|fire|graves?|angels?|jibr[iī]l|gabriel|throne|souls?|jinn|shay[tṭ][aā]n|satan|devil|judge?ment|resurrection|hereafter|allah['’]s (face|hands?))\b/i;
const drawn = new Set(D.skip);
let lastDrawing = -9;
function drawingFor(b) {
  if (D.skip.includes('all') || b.unit.quote || b.s - lastDrawing < 3.2 || UNSEEN.test(b.unit.words.map((w) => w[0]).join(' '))) return null;
  const said = b.w.flatMap((w) => { const k = w[0].toLowerCase().replace(/’/g, "'").replace(/[^a-z' -]/g, '').replace(/'s$/, ''); return [k, ...k.split(/[ -]/)]; });
  const name = Object.keys(DRAWINGS).find((k) => !drawn.has(k) && said.some((s) => DRAWINGS[k].re.test(s)));
  if (!name) return null;
  drawn.add(name);
  lastDrawing = b.s;
  return DRAWINGS[name];
}

// ---- the sheet, written from the top down ----
// Heights are measured once the fonts are in (window.__heights) and given back as D.heights: the page is laid out the
// same way on whichever computer draws it.
const measured = [];
const height = (d, fallback) => {
  measured.push(d);
  return D.heights?.[measured.length - 1] ?? d.offsetHeight ?? fallback;
};
let Y = 420;
const frames = [];
let frame = null;
const longest = (w) => Math.max(...w.flatMap((x) => x[0].split(/[\s-]+/)).map((x) => [...x].length));
const closeFrame = () => {
  if (!frame) return;
  frame.f1 = Y + 76;
  Y = frame.f1 + 110;
  frames.push(frame);
  frame = null;
};
blocks.forEach((b, i) => {
  const before = blocks[i - 1];
  if (!before || before.u !== b.u) {
    closeFrame();
    if (b.unit.quote) {
      Y += before ? 60 : 0;
      frame = { f0: Y, quote: b.unit.quote, s: b.s, e: b.s };
      Y += 140;
      if (b.unit.quote.arabic) {
        const n = b.unit.quote.arabic.length;
        const size = n <= 70 ? 92 : n <= 160 ? 74 : n <= 320 ? 60 : 48;
        const d = el(esc(b.unit.quote.arabic), `position:absolute;left:130px;width:820px;top:${Y}px;text-align:center;direction:rtl;font:500 ${size}px/1.85 'Noto Naskh Arabic',serif;color:#7a5412;text-wrap:balance`);
        const h = height(d, size * 2);
        const s = b.s;
        items.push((t) => {
          const q = out(pr(t, s - 0.45, s + 0.55));
          d.style.opacity = q;
          d.style.filter = q < 1 ? `blur(${((1 - q) * 5).toFixed(2)}px)` : 'none';
        });
        b.above = h + 40;
        Y += h + 40;
      }
    }
  }
  if (frame) frame.e = b.e;
  if (b.rose) {
    b.y = Y;
    b.h = 1000;
    rosette(b);
    Y += 1060;
    return;
  }
  const n = b.w.length;
  const pad = frame ? 150 : 110;
  const size = Math.floor(Math.min(frame ? 104 : n <= 2 ? 168 : n === 3 ? 140 : 118, (1080 - 2 * pad) / (longest(b.w) * 0.57)));
  const d = el(b.w.map((w) => `<span style="position:relative;display:inline-block;${b.accent(w) ? `color:${RED}` : ''}">${esc(w[0])}</span>`).join(' '), `position:absolute;left:${pad}px;width:${1080 - 2 * pad}px;top:${Y}px;text-align:center;font:600 ${size}px/1.16 ${FONT};letter-spacing:-.015em;color:${INK};text-wrap:balance`);
  const spans = [...d.children];
  // The very first words are there from the first frame, so the video never opens on an empty sheet.
  items.push((t) =>
    b.w.forEach((w, k) => {
      const a = i === 0 && k < 2 ? -1 : w[1] - 0.08;
      const q = pr(t, a, Math.max(a + 0.18, Math.min(w[2], a + 0.5)));
      wipe(spans[k], q);
      spans[k].style.filter = q < 1 ? 'blur(1.2px)' : 'none';
    }),
  );
  b.d = d;
  b.y = Y;
  b.h = Math.max(height(d, size * 1.16), size * 1.16);
  Y += b.h + 34;
  const art = drawingFor(b);
  if (art) {
    const s = svg(Y + 10, art.h, art.spin ? `<g class="turn">${art.art()}</g>` : art.art());
    strokes(s, b.s - 0.5, Math.max(b.e + 0.2, b.s + 1.1));
    if (art.spin) {
      const g = s.querySelector('.turn');
      items.push((t) => g.setAttribute('transform', `rotate(${cl(t - b.s + 0.2, 0, 4) * 38} ${art.spin.join(' ')})`));
    }
    b.extra = art.h + 10;
    Y += art.h + 60;
  }
});
closeFrame();

/** What's counted, as dots: a ring for each thing said (or three rings for one long count), lit as I say it. */
function rosette(b) {
  const R = [300, 366, 432];
  const COLOR = [RED, INK, GOLD];
  const rings = [];
  if (b.rose.length === 1 && b.rose[0].n > 34) {
    const g = b.rose[0];
    const each = [Math.floor(g.n / 3), Math.floor(g.n / 3), g.n - 2 * Math.floor(g.n / 3)];
    const len = (g.end - g.start) / 3;
    each.forEach((n, i) => rings.push({ n, start: g.start + len * i, end: g.start + len * (i + 1) }));
  } else b.rose.forEach((g) => rings.push({ n: g.n, start: g.start, end: g.end }));
  const dots = rings.flatMap((g, i) => Array.from({ length: g.n }, (_, k) => {
    const a = -Math.PI / 2 + (k / g.n) * Math.PI * 2;
    const r = R[i] * (1 + (g.n >= 20 ? 0.04 * Math.cos(a * 8) : 0));
    return { x: 540 + Math.cos(a) * r, y: 500 + Math.sin(a) * r, i, at: g.start + ((g.end - g.start) * (k + 0.5)) / g.n };
  }));
  const s = svg(b.y, 1000, rings.map((_, i) => `<circle cx="540" cy="500" r="${R[i]}" stroke-width="1.5" opacity=".16"/>`).join('') + dots.map((d) => `<circle class="dot" cx="${d.x.toFixed(1)}" cy="${d.y.toFixed(1)}" r="0" stroke="none" fill="${COLOR[d.i]}"/>`).join(''));
  const cs = [...s.querySelectorAll('.dot')];
  items.push((t) => {
    s.style.opacity = pr(t, b.s - 0.5, b.s - 0.1);
    cs.forEach((c, n) => {
      const q = (t - dots[n].at) / 0.22;
      c.setAttribute('r', q <= 0 ? 0 : (15 + 9 * (1 - out(q))) * cl(q * 3));
      c.setAttribute('opacity', q <= 0 ? 0 : 0.93);
    });
  });
  b.rose.forEach((g, i) => {
    const until = b.rose[i + 1] ? b.rose[i + 1].start - 0.12 : DUR + 9;
    const size = Math.floor(Math.min(68, 470 / (longest(g.words) * 0.57)));
    const d = el(g.words.map((w) => `<span style="display:inline-block;${number(w[0]) ? `color:${RED}` : ''}">${esc(w[0])}</span>`).join(' '), `position:absolute;left:295px;width:490px;top:${b.y + 300}px;height:400px;display:flex;flex-wrap:wrap;align-content:center;justify-content:center;gap:0 .26em;font:600 ${size}px/1.16 ${FONT};letter-spacing:-.015em;color:${INK}`);
    const spans = [...d.children];
    items.push((t) => {
      d.style.opacity = t >= g.start - 0.3 && t < until ? 1 - pr(t, until - 0.12, until) : 0;
      spans.forEach((sp, k) => wipe(sp, pr(t, g.words[k][1] - 0.08, g.words[k][1] + 0.2)));
    });
  });
}

// The gold frame round each ayah or hadith, and where it comes from.
frames.forEach((f) => {
  const h = f.f1 - f.f0;
  strokes(svg(f.f0, h, line(`M60 0H1020V${h}H60Z`, `${gold} stroke-width="7"`) + line(`M80 20H1000V${h - 20}H80Z`, 'stroke-width="2.5"')), f.s - 0.3, Math.min(f.s + 3, Math.max(f.e, f.s + 1.5)));
  const source = (top, a) => {
    const c = el(esc(f.quote.citation), `position:absolute;left:0;width:1080px;top:${top}px;text-align:center;font:500 42px/1.3 ${FONT};color:${RED}`);
    items.push((t) => (c.style.opacity = pr(t, a, a + 0.5)));
  };
  source(f.f0 + 46, f.s - 0.1);
});

// The paper itself, the desk under it, a little shade at the edges.
const turb = (freq, alpha, c) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='${NS}' width='600' height='600'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='${freq}' numOctaves='4' stitchTiles='stitch' seed='3'/><feColorMatrix values='0 0 0 0 ${c[0]} 0 0 0 0 ${c[1]} 0 0 0 0 ${c[2]} 0 0 0 ${alpha} 0'/></filter><rect width='600' height='600' filter='url(#n)'/></svg>`)}")`;
const PH = Y + 330;
page.style.cssText = `position:absolute;left:0;top:0;width:1080px;height:${PH}px;transform-origin:0 0`;
const sheet = document.createElement('div');
sheet.style.cssText = `position:absolute;left:-900px;top:-1600px;width:2880px;height:${PH + 3200}px;background:${turb('.012 .018', 0.16, [0.45, 0.3, 0.12])},${turb('.75', 0.13, [0.3, 0.2, 0.1])},#efe4cb`;
page.prepend(sheet);
document.getElementById('shade').style.background = 'radial-gradient(ellipse at 50% 45%,#0000 62%,#5a381838 100%)';

// ---- the camera: what's being said, with its drawing, a little above the middle; the quote whole at the end ----
const stops = [];
blocks.forEach((b) => {
  const above = Math.min(b.above ?? 0, 900);
  stops.push([b.s, b.y - above + (b.h + above + (b.extra ?? 0)) / 2]);
});
function camY(t) {
  let v = stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i][0] - 0.32;
    const b = a + Math.min(0.75, (stops[i + 1] ? stops[i + 1][0] - stops[i][0] : 1) * 0.95);
    if (t > a) v = mix(v, stops[i][1], io(pr(t, a, b)));
  }
  return v;
}
// With one quote, that's where it ends; with several (a hadith told in parts), or the devil's words, on my last lines.
const lastFrame = frames.length === 1 && !/satan|shay[tṭ][aā]n|devil/i.test(blocks.filter((b) => b.unit.quote).map((b) => b.unit.words.map((w) => w[0]).join(' ')).join(' ')) ? frames[0] : null;
const [e0, e1] = lastFrame ? [lastFrame.f0, lastFrame.f1] : [Math.max(300, Y - 1700), Y];
const zEnd = cl(1640 / (e1 - e0), 0.34, 1);
const END = D.spokenUntil + 0.3;
function render(t) {
  for (const f of items) f(t);
  blocks.forEach((b, i) => {
    if (!b.d) return;
    const n = blocks[i + 2] ? blocks[i + 2].s : DUR + 9;
    b.d.style.opacity = mix(1, 0.42, pr(t, n - 0.2, n + 0.3)) + (t > END ? 0.58 * pr(t, END, END + 0.6) * pr(t, n - 0.2, n + 0.3) : 0);
  });
  const p = io(pr(t, END, END + 1));
  const z = Math.exp(mix(Math.log(1 + 0.035 * Math.sin(t * 0.23)), Math.log(zEnd), p));
  page.style.transform = `translate(540px,${mix(880, 960, p)}px) rotate(${mix(Math.sin(t * 0.31) * 0.5, 0, p)}deg) scale(${z}) translate(-540px,${-mix(camY(t), (e0 + e1) / 2, p)}px)`;
}

// ---- the timeline HyperFrames seeks ----
window.__heights = async () => {
  await Promise.all([document.fonts.load("600 99px 'Playfair Display'"), document.fonts.load("600 99px 'Playfair Display'", 'ḥā'), document.fonts.load("500 99px 'Noto Naskh Arabic'", 'ﷺ')]);
  await document.fonts.ready;
  return measured.map((d) => d.offsetHeight);
};
const tl = gsap.timeline({ paused: true });
const clock = { _t: 0, get t() { return this._t; }, set t(v) { this._t = v; render(v); } };
tl.fromTo(clock, { t: 0 }, { t: DUR, duration: DUR, ease: 'none' }, 0);
window.__timelines = window.__timelines || {};
window.__timelines.main = tl;
window.__seek = (t) => { tl.seek(t, false); render(t); };
render(0);
