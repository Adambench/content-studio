// The "lecture" look, a clip of someone's lecture: the speaker (or my scenery) behind, the channel's name at the top,
// a few words at a time in two lines (white, then gold), the ayah's reference while it is spoken of, the speaker's
// name under them all the way through, and at the end where to hear the whole lecture. window.LOOK.extra holds
// { speaker, channel, lecture, endAt, refs: [{ text, from, to }] } (server/src/islamic/clip.ts).
const X = D.extra;
const page = document.getElementById('text');
const SHADOW = 'text-shadow:0 2px 22px #000c,0 2px 5px #000b';
const el = (css, html = '') => {
  const d = document.createElement('div');
  d.style.cssText = `position:absolute;left:0;width:1080px;text-align:center;font-family:Inter;color:#fff;${css}`;
  d.innerHTML = html;
  page.appendChild(d);
  return d;
};

document.getElementById('shade').style.background = 'linear-gradient(to bottom,#0008 0%,#0000 13%,#0000 50%,#000a 70%,#000d 100%)';
const channel = el(`top:118px;font-size:32px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;opacity:.86;padding:0 90px;${SHADOW}`, esc(X.channel));
const ref = el(`top:1138px;font-size:36px;font-weight:500;opacity:0;${SHADOW}`);
const speaker = el(`top:1450px;font-size:33px;font-weight:500;color:#c9c9c9;padding:0 80px;${SHADOW}`, X.speaker ? `Speaker: ${esc(X.speaker)}` : '');

// ---- a few words at a time ----
const words = D.units.flatMap((u) => u.words);
const END = /[.?!…]["'”’)]*$/;
const AR = /[\u0621-\u064A\u0671-\u06D3]/;
const chunks = [];
let cur = [];
words.forEach((w, i) => {
  cur.push(w);
  const next = words[i + 1];
  const chars = cur.map((x) => x[0]).join(' ').length;
  // Never leaves the last word before a comma or a full stop on its own.
  const last = next && /[,;:.?!…]["'”’)]*$/.test(next[0]) && chars + next[0].length <= 46;
  // Arabic (an ayah, from the app's copy) is never mixed into an English line.
  if (!next || END.test(w[0]) || next[1] - w[2] > 0.7 || AR.test(next[0]) !== AR.test(w[0]) || (!last && (cur.length >= 8 || chars + next[0].length > 38 || (/[,;:]$/.test(w[0]) && cur.length >= 4)))) {
    chunks.push(cur);
    cur = [];
  }
});

/** Two lines of about the same length (one when it is short). */
function split(list) {
  const text = list.map((w) => w[0]);
  if (text.join(' ').length <= 17 || text.length < 2) return [text.join(' ')];
  let best = 1;
  const gap = (k) => Math.abs(text.slice(0, k).join(' ').length - text.slice(k).join(' ').length);
  for (let k = 2; k < text.length; k++) if (gap(k) < gap(best)) best = k;
  return [text.slice(0, best).join(' '), text.slice(best).join(' ')];
}

const blocks = chunks.map((list, i) => {
  const [a, b] = split(list);
  const arabic = AR.test(list[0][0]);
  const line = (t, color) => `<div style="line-height:${arabic ? 1.55 : 1.22}" ${arabic ? 'dir="rtl"' : ''}><span style="display:inline-block;white-space:nowrap;color:${color}${arabic ? ";font-family:'Noto Naskh Arabic';font-weight:700;letter-spacing:0" : ''}">${esc(t)}</span></div>`;
  const d = el(`top:${arabic ? 1195 : 1200}px;font-size:${arabic ? 60 : 68}px;font-weight:800;letter-spacing:-.01em;visibility:hidden;${SHADOW}`, line(a, '#fff') + (b ? line(b, '#f5c542') : ''));
  const next = chunks[i + 1];
  const end = list.at(-1)[2];
  return { d, from: Math.max(0, list[0][1] - 0.06), to: next ? Math.min(next[0][1] - 0.06, end + 0.9) : X.endAt };
});
document.fonts.ready.then(fit);
function fit() {
  for (const { d } of blocks)
    for (const span of d.querySelectorAll('span')) {
      span.style.transform = '';
      const w = span.offsetWidth;
      if (w > 940) span.style.transform = `scale(${940 / w})`;
    }
}
fit();

// ---- where to hear the rest ----
const dim = el('top:0;height:1920px;background:#000;opacity:0');
const end = el(
  `top:700px;padding:0 90px;opacity:0`,
  `<div style="font-size:66px;font-weight:800;line-height:1.2">Watch the full lecture<br><span style="color:#f5c542">on YouTube</span></div>` +
    `<div style="margin-top:56px;font-size:38px;font-weight:500;line-height:1.35">${esc(X.lecture)}</div>` +
    `<div style="margin-top:28px;font-size:33px;font-weight:500;color:#bbb">${esc(X.channel)}</div>` +
    `<div style="margin-top:18px;font-size:33px;font-weight:500;color:#bbb">The link is in the caption</div>`,
);

function render(t) {
  for (const b of blocks) b.d.style.visibility = t >= b.from && t < b.to ? 'visible' : 'hidden';
  const r = X.refs.find((x) => t >= x.from && t < x.to && t < X.endAt);
  ref.style.opacity = r ? Math.min(0.9, pr(t, r.from, r.from + 0.25), 1 - pr(t, r.to - 0.25, r.to)) : 0;
  if (r) ref.textContent = r.text;
  const p = out(pr(t, X.endAt, X.endAt + 0.45));
  dim.style.opacity = 0.84 * p;
  end.style.opacity = p;
  end.style.transform = `translateY(${mix(30, 0, p)}px)`;
  channel.style.opacity = 0.86 * (1 - p);
  speaker.style.opacity = 1 - p;
}

window.__heights = () => [];
start(render);
