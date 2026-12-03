// The "scenery" look: real places behind my words, each word lighting up as I say it. An ayah or a hadith shows its
// source (and the ayah its Arabic) while I read it, and "33 times" is counted in one large number. Drawn from data
// (window.LOOK, made by server/src/islamic/picture.ts); the footage is one muted video under the page. No network,
// no randomness.
const GOLD = '#ffd98a';
const FONT = "'Inter','Noto Naskh Arabic',sans-serif";
const SHADOW = 'text-shadow:0 2px 26px #000b,0 0 4px #0008';
const text = document.getElementById('text');
const cam = document.getElementById('cam');
const items = [];
const el = (html, css) => {
  const d = document.createElement('div');
  d.style.cssText = `position:absolute;left:0;width:1080px;text-align:center;opacity:0;${css}`;
  d.innerHTML = html;
  text.appendChild(d);
  return d;
};

// ---- phrases of at most four words, cut where the punctuation is ----
const phrases = [];
const counts = [];
D.units.forEach((unit) => {
  let run = [];
  const flush = () => {
    if (!run.length) return;
    const n = unit.quote?.arabic ? null : timesIn(run);
    if (n !== null) counts.push({ n, s: run[0][1], e: run[run.length - 1][2] });
    const size = Math.ceil(run.length / Math.ceil(run.length / 4));
    for (let i = 0; i < run.length; i += size) {
      const w = run.slice(i, i + size);
      phrases.push({ unit, w, counted: n !== null, s: w[0][1], e: w[w.length - 1][2] });
    }
    run = [];
  };
  for (const w of unit.words) {
    run.push(w);
    if (/[.?!,;:…]["”’']?$/.test(w[0])) flush();
  }
  flush();
});
phrases.forEach((p, i) => {
  const next = phrases[i + 1];
  // It stays while I pause, but not for long after my last word.
  const until = next ? next.s - 0.1 : D.card ? DUR : p.e + 1.2;
  const size = p.counted ? 74 : p.unit.quote ? 92 : p.w.length <= 2 ? 128 : 112;
  const d = el(p.w.map((w) => `<span style="display:inline-block">${esc(w[0])}</span>`).join(' '), `top:${p.counted ? 1230 : 820}px;padding:0 96px;font:600 ${size}px/1.12 ${FONT};letter-spacing:-.035em;color:#fff;text-wrap:balance;${SHADOW}`);
  const spans = [...d.children];
  items.push((t) => {
    const from = i || D.card ? p.s - 0.1 : -1;
    const on = t >= from && t < until;
    d.style.opacity = on ? (next ? 1 : 1 - pr(t, until - 0.3, until)) : 0;
    if (!on) return;
    d.style.transform = `translateY(${(1 - out((t - from) / 0.35)) * 26}px)`;
    spans.forEach((s, k) => (s.style.opacity = mix(0.38, 1, pr(t, p.w[k][1] - 0.1, p.w[k][1] + 0.06))));
  });
});

// ---- the source of what I quote, and an ayah's Arabic ----
const arabics = [];
D.units.forEach((unit, u) => {
  if (!unit.quote) return;
  const a = Math.max(0, unit.words[0][1] - 0.1);
  const next = D.units[u + 1];
  const b = Math.min(unit.words[unit.words.length - 1][2] + 0.9, next ? next.words[0][1] : DUR);
  const show = (d) => items.push((t) => (d.style.opacity = out(pr(t, a, a + 0.5)) * (1 - pr(t, b - 0.3, b))));
  show(el(esc(unit.quote.citation), `top:1440px;font:500 38px/1.3 ${FONT};color:#fffd;${SHADOW}`));
  if (!unit.quote.arabic) return;
  // As large as fits above my words.
  const k = arabics.length;
  const d = el(esc(unit.quote.arabic), `bottom:1190px;padding:0 90px;font:500 ${D.heights?.[k] ?? 84}px/1.75 'Noto Naskh Arabic',serif;color:${GOLD};direction:rtl;text-wrap:balance;${SHADOW}`);
  arabics.push(d);
  show(d);
});

// ---- what is counted, very large ----
if (counts.length) {
  const big = el('', `top:560px;font:700 560px/1 ${FONT};letter-spacing:-.06em;color:#fff;font-variant-numeric:tabular-nums;${SHADOW}`);
  items.push((t) => {
    const c = counts.find((x) => t >= x.s - 0.1 && t < x.e + 0.1);
    big.style.opacity = c ? 1 : 0;
    if (c) big.textContent = Math.max(1, Math.round(c.n * pr(t, c.s, c.e - 0.1)));
  });
}

// ---- each place slowly comes nearer, or goes away ----
const cuts = D.cuts ?? [];
function render(t) {
  for (const f of items) f(t);
  if (!cam) return;
  const k = Math.max(0, cuts.findLastIndex((c) => t >= c));
  const q = pr(t, cuts[k] ?? 0, cuts[k + 1] ?? DUR);
  cam.style.transform = `scale(${k % 2 ? mix(1.1, 1.02, q) : mix(1.02, 1.1, q)})`;
}

window.__heights = async () => {
  await Promise.all([document.fonts.load("600 99px 'Inter'"), document.fonts.load("500 99px 'Noto Naskh Arabic'", 'ﷺ')]);
  await document.fonts.ready;
  return arabics.map((d) => {
    let size = 92;
    for (; size > 40; size -= 4) {
      d.style.fontSize = `${size}px`;
      if (d.offsetHeight <= 500) break;
    }
    return size;
  });
};
start(render);
