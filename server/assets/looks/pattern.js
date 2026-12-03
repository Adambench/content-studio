// The "pattern" look (`Look: pattern`): gold lines on deep green-blue that draw star patterns the way a compass and a
// ruler would, one new figure for each stretch of what I say; a ring of dots counts along with "33 times". My words
// are words.js's. Every frame is a pure function of the time.
// Only 8, 12, 16 and 24 points: no five or six pointed star, and no cross shape between them, can appear.
const W = captions({ family: 'Playfair Display', weight: 600, tracking: '-.015em', color: '#f7efdb', gold: '#f2d28c', pad: 110, soft: 0.42, shadow: 'text-shadow:0 3px 24px #031014f0,0 0 6px #031014b0', top: 760, countedTop: 880, sourceTop: 1768, arabicBottom: 1200, countTop: 310, scale: 0.95 });

const CX = 540;
const CY = 1370;
const R = 278;
const GOLD = '#e6c176';

const canvas = (w, h) => {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  return [c, c.getContext('2d')];
};
const at = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
const turn = Math.PI * 2;

// ---- the ground: night green-blue, warming a little towards the end ----
function ground(stops) {
  const [c, g] = canvas(1080, 1920);
  const fill = g.createRadialGradient(CX, CY - 250, 0, CX, CY - 250, 1500);
  for (const [p, colour] of stops) fill.addColorStop(p, colour);
  g.fillStyle = fill;
  g.fillRect(0, 0, 1080, 1920);
  return c;
}
const first = ground([[0, '#12434a'], [0.45, '#0a2a33'], [1, '#04121a']]);
const later = ground([[0, '#2b5a4d'], [0.45, '#103438'], [1, '#05141c']]);

// ---- a faint lattice of octagons and squares, each octagon holding an eight pointed star; cleared where my words are ----
const [lattice, lg] = canvas(1296, 2304);
{
  const cell = 216;
  const r = cell / 2 / Math.cos(Math.PI / 8);
  const corner = (i) => at(r, Math.PI / 8 + (i * turn) / 8);
  lg.strokeStyle = GOLD;
  lg.lineWidth = 2;
  for (let x = 0; x <= lattice.width; x += cell)
    for (let y = 0; y <= lattice.height; y += cell) {
      lg.save();
      lg.translate(x, y);
      lg.beginPath();
      for (let i = 0; i <= 8; i++) lg[i ? 'lineTo' : 'moveTo'](...corner(i));
      for (let i = 0; i < 8; i++) {
        lg.moveTo(...corner(i));
        lg.lineTo(...corner(i + 3));
      }
      lg.stroke();
      lg.restore();
    }
  lg.globalCompositeOperation = 'destination-out';
  lg.translate(lattice.width / 2, 960);
  lg.scale(1, 0.85);
  const clear = lg.createRadialGradient(0, 0, 200, 0, 0, 900);
  clear.addColorStop(0, '#000');
  clear.addColorStop(1, '#0000');
  lg.fillStyle = clear;
  lg.fillRect(-1200, -1600, 2400, 3200);
}

// ---- the figures ----
/** A figure of n points: its strokes (each with when it is drawn, in seconds) and the two stars that are tinted. */
function figure(n, k, inner) {
  const strokes = [];
  const line = (points, from, to, width, alpha, strap = false) => {
    const length = points.slice(1).reduce((t, p, i) => t + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
    const path = new Path2D();
    points.forEach((p, i) => path[i ? 'lineTo' : 'moveTo'](...p));
    strokes.push({ path, length, from, to, width, alpha, strap });
  };
  const circle = (r) => Array.from({ length: 97 }, (_, i) => at(r, -Math.PI / 2 + (i * turn) / 96));
  const point = (r, i) => at(r, -Math.PI / 2 + (i * turn) / n);
  /** Where the lines of a star {n/k} meet between two of its points. */
  const waist = (r, step) => (r * Math.cos((Math.PI * step) / n)) / Math.cos((Math.PI * (step - 1)) / n);
  const star = (r, step) => {
    const path = new Path2D();
    for (let i = 0; i < n; i++) {
      path[i ? 'lineTo' : 'moveTo'](...point(r, i));
      path.lineTo(...at(waist(r, step), -Math.PI / 2 + ((i + 0.5) * turn) / n));
    }
    path.closePath();
    return path;
  };
  line(circle(R), 0, 0.8, 1.5, 0.45);
  line(circle(waist(R, k)), 0.4, 1.1, 1.5, 0.45);
  for (let i = 0; i < n; i++) line([point(R, i), point(R, i + k)], 0.15 + (i / n) * 0.9, 0.75 + (i / n) * 0.9, n > 12 ? 7 : 10, 1, true);
  const small = waist(R, k) * 0.96;
  for (let i = 0; i < n; i++) line([point(small, i), point(small, i + inner)], 0.9 + (i / n) * 0.7, 1.5 + (i / n) * 0.7, 2.2, 0.85);
  // A pointed petal over each gap.
  for (let i = 0; i < n; i++) {
    const a = point(R, i);
    const b = point(R, i + 1);
    const mid = -Math.PI / 2 + ((i + 0.5) * turn) / n;
    const tip = at(R * (n > 12 ? 1.18 : 1.24), mid);
    const bend = (from) => at(R * (n > 12 ? 1.12 : 1.17), Math.atan2(from[1], from[0]) + (from === a ? 1 : -1) * (turn / n) * 0.02);
    const curve = (p, c) => Array.from({ length: 13 }, (_, j) => [0, 1].map((x) => (1 - j / 12) ** 2 * p[x] + 2 * (j / 12) * (1 - j / 12) * c[x] + (j / 12) ** 2 * tip[x]));
    line(curve(a, bend(a)), 1.2 + (i / n) * 0.8, 1.7 + (i / n) * 0.8, 2.2, 0.9);
    line(curve(b, bend(b)), 1.2 + (i / n) * 0.8, 1.7 + (i / n) * 0.8, 2.2, 0.9);
  }
  line(circle(R * 0.09), 1.6, 2.2, 3, 1);
  return { strokes, outer: star(R, k), inner: star(small, inner) };
}
const FIGURES = [figure(8, 3, 2), figure(12, 5, 3), figure(16, 7, 4), figure(24, 11, 6)];

/** One figure, `age` seconds into its drawing. */
function draw(g, f, age) {
  const tint = out(pr(age, 1.7, 3));
  const base = g.globalAlpha;
  g.fillStyle = '#2f9c94';
  g.globalAlpha = base * 0.2 * tint;
  g.fill(f.outer);
  g.fillStyle = GOLD;
  g.globalAlpha = base * 0.16 * tint;
  g.fill(f.inner);
  g.strokeStyle = GOLD;
  g.lineCap = 'round';
  for (const s of f.strokes) {
    const p = io(pr(age, s.from, s.to));
    if (p <= 0) continue;
    g.setLineDash(p < 1 ? [s.length * p, s.length + 9] : []);
    // A soft wide line under a sharp thin one: it glows without a blur to work out.
    g.globalAlpha = base * s.alpha * 0.14;
    g.lineWidth = s.width * 4;
    g.stroke(s.path);
    g.globalAlpha = base * s.alpha;
    g.lineWidth = s.width;
    g.stroke(s.path);
    // A double line, each one passing over those drawn before it.
    if (s.strap) {
      g.globalAlpha = base;
      g.strokeStyle = '#0b2a32';
      g.lineWidth = s.width * 0.45;
      g.lineCap = 'butt';
      g.stroke(s.path);
      g.strokeStyle = GOLD;
      g.lineCap = 'round';
    }
  }
  g.setLineDash([]);
}

// ---- one view, redrawn for every frame ----
const [view, g] = canvas(1080, 1920);
document.getElementById('stage').appendChild(view);
const cuts = changes(4.5);

const counting = (t) => W.counts.find((c) => t >= c.s - 0.1 && t < c.e + 0.8);

function render(t) {
  W.render(t);
  g.globalAlpha = 1;
  g.drawImage(first, 0, 0);
  g.globalAlpha = io(pr(t, DUR * 0.4, DUR));
  g.drawImage(later, 0, 0);

  // The lattice drifts closer, very slowly.
  const near = 1 + 0.1 * (t / Math.max(1, DUR));
  g.save();
  g.globalAlpha = 0.17;
  g.translate(540, 960);
  g.scale(near, near);
  g.drawImage(lattice, -lattice.width / 2, -960);
  g.restore();

  // The figure of this stretch draws itself while the one before opens out and fades.
  let k = 0;
  while (k + 1 < cuts.length && cuts[k + 1] <= t) k++;
  const one = (i, alpha, scale) => {
    // The very first frame already shows most of its lines.
    const born = i ? cuts[i] - 0.35 : -1.2;
    // The figure under my words, and the lower half of it again hanging from the top.
    for (const [y, strength, size] of [[CY, 1, 1], [-10, 0.42, 0.94]]) {
      g.save();
      // The one at the top steps back for an ayah's Arabic and for a large number.
      g.globalAlpha = alpha * strength * (y < CY ? 1 - 0.8 * Math.max(W.behindArabic(t), counting(t) ? 1 : 0) : 1);
      g.translate(CX, y);
      g.scale(scale * size, scale * size);
      g.rotate((i % 2 ? -1 : 1) * (t - born) * 0.035);
      draw(g, FIGURES[i % FIGURES.length], t - born);
      g.restore();
    }
  };
  const leaving = k ? out(pr(t, cuts[k], cuts[k] + 0.7)) : 1;
  if (leaving < 1) one(k - 1, 1 - leaving, 1 + 0.22 * leaving);
  one(k, 1, k ? mix(0.9, 1, leaving) : 1);

  // As many dots as the times I say, lighting one by one.
  const count = counting(t);
  if (count) {
    const lit = Math.round(count.n * pr(t, count.s, count.e - 0.1));
    const shown = out(pr(t, count.s - 0.1, count.s + 0.3)) * (1 - pr(t, count.e + 0.5, count.e + 0.8));
    const size = Math.min(9, (R * 1.31 * turn) / count.n / 3);
    for (let i = 0; i < count.n; i++) {
      g.globalAlpha = shown * (i < lit ? 1 : 0.22);
      g.fillStyle = i < lit ? '#ffe3a6' : GOLD;
      g.beginPath();
      const [x, y] = at(R * 1.31, -Math.PI / 2 + (i * turn) / count.n);
      g.arc(CX + x, CY + y, size, 0, turn);
      g.fill();
    }
  }
}

window.__heights = () => W.heights();
start(render);
