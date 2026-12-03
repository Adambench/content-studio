// The "scenery" look: real places behind my words, each word lighting up as I say it. An ayah or a hadith shows its
// source (and the ayah its Arabic) while I read it, and "33 times" is counted in one large number. Drawn from data
// (window.LOOK, made by server/src/islamic/picture.ts); the footage is one muted video under the page. No network,
// no randomness.
const cam = document.getElementById('cam');
const W = captions({});

// ---- each place slowly comes nearer, or goes away ----
const cuts = D.cuts ?? [];
// ---- a warm light passes while one place becomes the next (the idea of HyperFrames' light-leak block) ----
const leak = document.getElementById('leak');
function light(t) {
  const k = cuts.findIndex((c, i) => i > 0 && Math.abs(t - c) < 0.9);
  const p = k < 0 ? 0 : (t - cuts[k] + 0.9) / 1.8;
  leak.style.opacity = k < 0 ? 0 : Math.sin(Math.PI * p) ** 2;
  if (k < 0) return;
  // It comes from one side, then the other, and drifts across as it goes.
  const x = k % 2 ? mix(104, 62, p) : mix(-4, 38, p);
  const y = k % 2 ? mix(6, 26, p) : mix(30, 10, p);
  leak.style.background = `radial-gradient(ellipse 95% 62% at ${x}% ${y}%, rgba(255,214,160,.5), rgba(255,150,70,.24) 42%, rgba(255,120,40,0) 78%)`;
}
function render(t) {
  W.render(t);
  if (!cam) return;
  light(t);
  const k = Math.max(0, cuts.findLastIndex((c) => t >= c));
  const q = pr(t, cuts[k] ?? 0, cuts[k + 1] ?? DUR);
  cam.style.transform = `scale(${k % 2 ? mix(1.1, 1.02, q) : mix(1.02, 1.1, q)})`;
}

window.__heights = () => W.heights();
start(render);
