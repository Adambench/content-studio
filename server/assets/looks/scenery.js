// The "scenery" look: real places behind my words, each word lighting up as I say it. An ayah or a hadith shows its
// source (and the ayah its Arabic) while I read it, and "33 times" is counted in one large number. Drawn from data
// (window.LOOK, made by server/src/islamic/picture.ts); the footage is one muted video under the page. No network,
// no randomness.
const cam = document.getElementById('cam');
const W = captions({});

// ---- each place slowly comes nearer, or goes away ----
const cuts = D.cuts ?? [];
function render(t) {
  W.render(t);
  if (!cam) return;
  const k = Math.max(0, cuts.findLastIndex((c) => t >= c));
  const q = pr(t, cuts[k] ?? 0, cuts[k + 1] ?? DUR);
  cam.style.transform = `scale(${k % 2 ? mix(1.1, 1.02, q) : mix(1.02, 1.1, q)})`;
}

window.__heights = () => W.heights();
start(render);
