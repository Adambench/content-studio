// The words, for the looks where they sit on a picture (scenery, paper, pattern): short phrases, each word lighting
// up as I say it; the source of what I quote (and an ayah's Arabic) while I read it; "33 times" counted in one large
// number. The look says where and how with `captions(style)`, then calls its render(t) and heights().
function captions(style) {
  const s = {
    family: 'Inter', weight: 600, tracking: '-.035em', color: '#fff', gold: '#ffd98a', soft: 0.38, pad: 96,
    shadow: 'text-shadow:0 2px 26px #000b,0 0 4px #0008',
    top: 820, countedTop: 1230, sourceTop: 1440, arabicBottom: 1190, countTop: 560, scale: 1,
    // Type sizes: a phrase of one or two words, any other, a quote's, a counted one, the source, the Arabic at most.
    sizes: { short: 128, normal: 112, quote: 92, counted: 74, source: 38, arabic: 92 },
    ...style,
  };
  const FONT = `'${s.family}','Noto Naskh Arabic',${s.family === 'Inter' ? 'sans-serif' : 'serif'}`;
  const text = document.getElementById('text');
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
    const size = Math.round(s.sizes[p.counted ? 'counted' : p.unit.quote ? 'quote' : p.w.length <= 2 ? 'short' : 'normal'] * s.scale);
    const d = el(p.w.map((w) => `<span style="display:inline-block">${esc(w[0])}</span>`).join(' '), `top:${p.counted ? s.countedTop : s.top}px;padding:0 ${s.pad}px;font:${s.weight} ${size}px/1.12 ${FONT};letter-spacing:${s.tracking};color:${s.color};text-wrap:balance;${s.shadow}`);
    const spans = [...d.children];
    items.push((t) => {
      const from = i || D.card ? p.s - 0.1 : -1;
      const on = t >= from && t < until;
      d.style.opacity = on ? (next ? 1 : 1 - pr(t, until - 0.3, until)) : 0;
      if (!on) return;
      d.style.transform = `translateY(${(1 - out((t - from) / 0.35)) * 26}px)`;
      spans.forEach((sp, k) => (sp.style.opacity = mix(s.soft, 1, pr(t, p.w[k][1] - 0.1, p.w[k][1] + 0.06))));
    });
  });

  // ---- the source of what I quote, and an ayah's Arabic ----
  const arabics = [];
  const arabicAt = [];
  D.units.forEach((unit, u) => {
    if (!unit.quote) return;
    const a = Math.max(0, unit.words[0][1] - 0.1);
    const next = D.units[u + 1];
    const b = Math.min(unit.words[unit.words.length - 1][2] + 0.9, next ? next.words[0][1] : DUR);
    const show = (d) => items.push((t) => (d.style.opacity = out(pr(t, a, a + 0.5)) * (1 - pr(t, b - 0.3, b))));
    show(el(esc(unit.quote.citation), `top:${s.sourceTop}px;font:500 ${s.sizes.source}px/1.3 ${FONT};color:${s.color};${s.shadow}`));
    if (!unit.quote.arabic) return;
    arabicAt.push([a, b]);
    // As large as fits above my words.
    const k = arabics.length;
    const d = el(esc(unit.quote.arabic), `bottom:${s.arabicBottom}px;padding:0 ${s.pad - 6}px;font:500 ${D.heights?.[k] ?? 84}px/1.75 'Noto Naskh Arabic',serif;color:${s.gold};direction:rtl;text-wrap:balance;${s.shadow}`);
    arabics.push(d);
    show(d);
  });

  // ---- what is counted, very large ----
  if (counts.length) {
    const big = el('', `top:${s.countTop}px;font:700 560px/1 ${FONT};letter-spacing:-.06em;color:${s.color};font-variant-numeric:lining-nums tabular-nums;${s.shadow}`);
    items.push((t) => {
      const c = counts.find((x) => t >= x.s - 0.1 && t < x.e + 0.1);
      big.style.opacity = c ? 1 : 0;
      if (c) big.textContent = Math.max(1, Math.round(c.n * pr(t, c.s, c.e - 0.1)));
    });
  }

  return {
    counts,
    /** How much an ayah's Arabic is up (0 to 1), for what has to step back for it. */
    behindArabic: (t) => Math.max(0, ...arabicAt.map(([a, b]) => pr(t, a - 0.4, a + 0.2) * (1 - pr(t, b - 0.3, b + 0.3)))),
    render(t) {
      for (const f of items) f(t);
    },
    async heights() {
      await Promise.all([document.fonts.load(`${s.weight} 99px '${s.family}'`), document.fonts.load(`${s.weight} 99px '${s.family}'`, 'ḥā'), document.fonts.load("500 99px 'Noto Naskh Arabic'", 'ﷺ')]);
      await document.fonts.ready;
      return arabics.map((d) => {
        let size = s.sizes.arabic;
        for (; size > 40; size -= 4) {
          d.style.fontSize = `${size}px`;
          if (d.offsetHeight <= 500) break;
        }
        return size;
      });
    },
  };
}

/** Where the picture changes: where a line ends, `least` seconds after the last change at the soonest. */
function changes(least) {
  const at = [0];
  D.units.forEach((u, i) => {
    const next = D.units[i + 1];
    if (!next) return;
    const cut = (u.words[u.words.length - 1][2] + next.words[0][1]) / 2;
    if (cut - at[at.length - 1] >= least && DUR - cut >= 3) at.push(cut);
  });
  return at;
}
/** What I say between two times, in one piece. */
const saidBetween = (a, b) => D.units.flatMap((u) => u.words).filter((w) => w[1] >= a - 0.2 && w[1] < b - 0.2).map((w) => w[0]).join(' ');
