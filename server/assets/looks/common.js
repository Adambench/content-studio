// What every Gentle Return look shares: the data (window.LOOK, made by server/src/islamic/picture.ts), the helpers for
// time, the numbers I say, and the timeline HyperFrames seeks. Every frame is a pure function of the time.
const D = window.LOOK;
const DUR = D.duration;

// ---- time ----
const cl = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const mix = (a, b, p) => a + (b - a) * p;
const out = (p) => 1 - Math.pow(1 - cl(p), 3);
const io = (p) => ((p = cl(p)), p * p * p * (p * (p * 6 - 15) + 10));
const pr = (t, a, b) => cl((t - a) / Math.max(0.001, b - a));
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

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

// A line about the unseen (Paradise, the Fire, the grave, the angels) is never pictured.
const UNSEEN = /\b(paradise|jannah|garden|hell|hellfire|jahannam|fire|graves?|angels?|jibr[iī]l|gabriel|throne|souls?|jinn|shay[tṭ][aā]n|satan|devil|judge?ment|resurrection|hereafter|allah['’]s (face|hands?))\b/i;

// ---- the timeline HyperFrames seeks ----
function start(render) {
  const tl = gsap.timeline({ paused: true });
  const clock = { _t: 0, get t() { return this._t; }, set t(v) { this._t = v; render(v); } };
  tl.fromTo(clock, { t: 0 }, { t: DUR, duration: DUR, ease: 'none' }, 0);
  window.__timelines = window.__timelines || {};
  window.__timelines.main = tl;
  window.__seek = (t) => { tl.seek(t, false); render(t); };
  render(0);
}
