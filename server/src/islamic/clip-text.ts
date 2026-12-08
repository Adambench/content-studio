// A lecture's words, worked with mechanically (no model call): split into sentences, so a clip only ever starts and
// ends at one; my version of a clip's words laid over what was heard, so captions follow my spelling and deleting a
// first or last line shortens the clip; and the few lines in a clip card's notes that say what it is made from.

export type Word = { word: string; start: number; end: number };
export type Sentence = { from: number; to: number; text: string; start: number; end: number };

const ENDS = /[.?!؟…]["'”’)]*$/;

const MARKS = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const ARABIC = /[\u0621-\u064A\u0671-\u06D3]/;
/** A word without Arabic vowel marks (Whisper often gets them wrong). */
export const bare = (word: string) => word.replace(MARKS, '');
// Only the consonants are compared: Whisper's everyday spelling and the Qur'an's differ in the long vowels.
const letters = (w: string) => bare(w).replace(/[إأآٱ]/g, 'ا').replace(/ى|ئ/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/[^\u0621-\u064A]|[اوي]/g, '');

/**
 * Arabic is never captioned as Whisper heard it: a stretch that is (mostly) words of one of the clip's ayat shows
 * those words from the app's copy of the Qur'an, and any other stretch shows nothing (the speaker translates it).
 */
export function safeArabic(words: Timed[], ayat: string[]): Timed[] {
  const out: Timed[] = [];
  for (let i = 0; i < words.length; i++) {
    if (!ARABIC.test(words[i]![0])) {
      out.push(words[i]!);
      continue;
    }
    let to = i;
    while (words[to + 1] && ARABIC.test(words[to + 1]![0])) to++;
    const run = words.slice(i, to + 1);
    let best: { score: number; words: string[] } = { score: 0, words: [] };
    for (const ayah of ayat) {
      const theirs = ayah.split(/\s+/).filter((w) => ARABIC.test(w));
      for (let k = 0; k < theirs.length; k++) {
        const window = theirs.slice(k, k + run.length);
        const score = window.filter((w, x) => letters(w) === letters(run[x]![0])).length / run.length;
        if (score > best.score) best = { score, words: window };
      }
    }
    if (run.length >= 2 && best.score >= 0.6) {
      const from = run[0]![1];
      const each = (run.at(-1)![2] - from) / best.words.length;
      out.push(...best.words.map((w, x): Timed => (best.words.length === run.length ? [w, run[x]![1], run[x]![2]] : [w, from + each * x, from + each * (x + 1)])));
    }
    i = to;
  }
  return out;
}

export const join = (words: Word[]) => words.map((w) => w.word.trim()).join(' ');

/** Whisper sometimes gives "al -ilah" and "ta 'ala" as two words: they are one. */
export function joinParts(words: Word[]): Word[] {
  const out: Word[] = [];
  for (const w of words) {
    const last = out.at(-1);
    if (last && /^[-'’]\p{L}/u.test(w.word)) out[out.length - 1] = { word: last.word + w.word, start: last.start, end: w.end };
    else out.push(w);
  }
  return out;
}

/** Sentences: at a full stop, a question mark or a long pause; a very long one also at a comma. */
export function sentencesOf(words: Word[]): Sentence[] {
  const out: Sentence[] = [];
  let from = 0;
  words.forEach((w, i) => {
    const next = words[i + 1];
    const text = w.word.trim();
    const length = i - from + 1;
    if (next && !ENDS.test(text) && next.start - w.end < 1.1 && !(length >= 40 && /[,;:]$/.test(text)) && length < 70) return;
    out.push({ from, to: i, text: join(words.slice(from, i + 1)), start: words[from]!.start, end: w.end });
    from = i + 1;
  });
  return out;
}

const key = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');

export type Timed = [string, number, number];
export type Aligned = {
  /** The first and last heard word the clip holds. */
  first: number;
  last: number;
  /** What the captions say, in the heard recording's times. */
  words: Timed[];
};

/**
 * My words (`text`) found in `heard`: where they start and end there, and each with its time. Words of mine Whisper
 * heard otherwise take the heard word's time; one or two heard words I dropped (an "um", a stutter) are left out of
 * the captions; a longer run I dropped from the middle is still said, so it is still shown.
 * Null when too little of it is there.
 */
export function alignWords(text: string, heard: Word[]): Aligned | null {
  const mine = text.split(/\s+/).filter((w) => key(w));
  const theirs = heard.map((w) => key(w.word));
  const n = mine.length;
  const m = theirs.length;
  if (!n || !m) return null;
  // Needleman-Wunsch, free to start and end anywhere in what was heard.
  const score = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const step = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1)); // 1 both, 2 only mine, 3 only heard
  for (let i = 1; i <= n; i++) {
    score[i]![0] = -i;
    step[i]![0] = 2;
    const a = key(mine[i - 1]!);
    for (let j = 1; j <= m; j++) {
      const both = score[i - 1]![j - 1]! + (a === theirs[j - 1] ? 2 : -1);
      const up = score[i - 1]![j]! - 1;
      const left = score[i]![j - 1]! - 1;
      const best = Math.max(both, up, left);
      score[i]![j] = best;
      step[i]![j] = best === both ? 1 : best === up ? 2 : 3;
    }
  }
  let j = 0;
  for (let k = 1; k <= m; k++) if (score[n]![k]! > score[n]![j]!) j = k;
  let i = n;
  const pairs: [number | null, number | null][] = [];
  let same = 0;
  while (i > 0) {
    const s = step[i]![j]!;
    if (s === 1) {
      if (key(mine[i - 1]!) === theirs[j - 1]) same++;
      pairs.push([--i, --j]);
    } else if (s === 2) pairs.push([--i, null]);
    else pairs.push([null, --j]);
  }
  pairs.reverse();
  if (same < Math.max(3, n * 0.5)) return null;
  const used = pairs.flatMap(([, h]) => (h === null ? [] : [h]));
  const first = used[0]!;
  const last = used.at(-1)!;

  const out: (Timed | [string, null, null])[] = [];
  let dropped: number[] = [];
  const flush = () => {
    if (dropped.length > 2) for (const h of dropped) out.push([heard[h]!.word.trim(), heard[h]!.start, heard[h]!.end]);
    dropped = [];
  };
  for (const [a, h] of pairs) {
    if (a === null) {
      if (h! >= first && h! <= last) dropped.push(h!);
      continue;
    }
    flush();
    out.push(h === null ? [mine[a]!, null, null] : [mine[a]!, heard[h]!.start, heard[h]!.end]);
  }
  // Words with no heard one share the time up to the next that has one.
  const words: Timed[] = [];
  for (let k = 0; k < out.length; k++) {
    const [w, a, b] = out[k]!;
    if (a !== null) {
      words.push([w, a, b!]);
      continue;
    }
    let to = k;
    while (to < out.length && out[to]![1] === null) to++;
    const start = words.at(-1)?.[2] ?? heard[first]!.start;
    const end = Math.max(start, (out[to]?.[1] as number | undefined) ?? heard[last]!.end);
    const each = (end - start) / (to - k);
    for (let x = k; x < to; x++) words.push([out[x]![0], start + each * (x - k), start + each * (x - k + 1)]);
    k = to - 1;
  }
  return { first, last, words };
}

/** Where to cut: just before the first word and just after the last, never into a neighbour. */
export function cutAround(heard: Word[], first: number, last: number) {
  const before = heard[first - 1]?.end ?? 0;
  const after = heard[last + 1]?.start ?? heard[last]!.end + 1;
  return { start: Math.max(0, Math.max(before, heard[first]!.start - 0.18)), end: Math.min(heard[last]!.end + 0.4, Math.max(heard[last]!.end + 0.05, after - 0.02)) };
}

export type ClipNotes = {
  source: string;
  start: number;
  end: number;
  speaker: string;
  channel: string;
  lecture: string;
  /** Footage of the lecture, or my scenery behind its sound. */
  look: 'footage' | 'scenery';
  ayat: { ref: string; start: number; end: number }[];
};

const line = (notes: string, name: string) => new RegExp(`^[ \\t]*${name}[ \\t]*:[ \\t]*(.+)$`, 'im').exec(notes)?.[1]?.trim() ?? '';

/** The notes of a clip card, or null when it isn't one. */
export function clipNotes(notes: string): ClipNotes | null {
  const cut = /^[ \t]*cut[ \t]*:[ \t]*([\w-]{11})[ \t]+([\d.]+)[ \t]*-[ \t]*([\d.]+)/im.exec(notes);
  if (!cut) return null;
  return {
    source: cut[1]!,
    start: Number(cut[2]!),
    end: Number(cut[3]!),
    speaker: line(notes, 'speaker'),
    channel: line(notes, 'channel'),
    lecture: line(notes, 'lecture'),
    look: /^scenery/i.test(line(notes, 'look')) ? 'scenery' : 'footage',
    ayat: [...notes.matchAll(/^[ \t]*ayah[ \t]*:[ \t]*([\d:\-–]+)(?:[ \t]*@[ \t]*([\d.]+)[ \t]*-[ \t]*([\d.]+))?/gim)].map((m) => ({ ref: m[1]!, start: Number(m[2] ?? cut[2]), end: Number(m[3] ?? cut[3]) })),
  };
}

/** The video's id in a YouTube link anywhere in a text, or null. */
export function youtubeId(text: string): string | null {
  return /(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:\S*?&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})(?![\w-])/.exec(text)?.[1] ?? null;
}

export type Face = [number, number, number, number];
export type Sample = { t: number; faces: Face[]; cut?: boolean };
export type Shot = { from: number; to: number; w: number; h: number; y: number; xs: [number, number][] };

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const even = (n: number) => 2 * Math.round(n / 2);

/**
 * An upright window on a wide picture, following the speaker: one size per camera shot (head and shoulders), still
 * while they sit still, and moving over a second when they lean away. `xs` are (time, left edge) points to go through.
 */
export function framing(samples: Sample[], width: number, height: number, duration: number): Shot[] {
  const groups: Sample[][] = [];
  for (const s of samples) {
    if (!groups.length || s.cut) groups.push([]);
    groups.at(-1)!.push(s);
  }
  return groups.map((g, i) => {
    const from = i ? g[0]!.t : 0;
    const to = groups[i + 1]?.[0]!.t ?? duration;
    const faces = g.flatMap((s) => (s.faces.length ? [{ t: s.t, f: s.faces.reduce((a, b) => (b[2] * b[3] > a[2] * a[3] ? b : a)) }] : []));
    const fh = faces.length ? median(faces.map((x) => x.f[3])) : 0;
    // The face about a fifth of the picture's height; never closer than the footage stays sharp.
    const h = even(Math.min(height, Math.max(height * 0.74, fh ? fh * 4.6 : height)));
    const w = even((h * 9) / 16);
    const clampX = (x: number) => even(Math.max(0, Math.min(width - w, x)));
    const y = faces.length ? even(Math.max(0, Math.min(height - h, median(faces.map((x) => x.f[1] + x.f[3] / 2)) - h * 0.36))) : even((height - h) / 2);
    if (!faces.length) return { from, to, w, h, y, xs: [[from, clampX((width - w) / 2)]] };
    const centre = faces.map((x) => ({ t: x.t, x: x.f[0] + x.f[2] / 2 }));
    // Each moment's place: the median of the two seconds around it.
    const near = (t: number) => median(centre.filter((c) => Math.abs(c.t - t) <= 1).map((c) => c.x).concat(centre.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a)).x));
    let at = near(from + 1);
    const xs: [number, number][] = [[from, clampX(at - w / 2)]];
    for (const c of centre) {
      const now = near(c.t);
      if (Math.abs(now - at) < w * 0.13 || c.t < xs.at(-1)![0] + 1.5) continue;
      xs.push([Math.max(xs.at(-1)![0], c.t - 0.5), clampX(at - w / 2)], [c.t + 0.7, clampX(now - w / 2)]);
      at = now;
    }
    return { from, to, w, h, y, xs };
  });
}

/** The left edge over a shot as an FFmpeg expression of t (the shot's own time), eased between its points. */
export function xExpr(shot: Shot): string {
  const pts = shot.xs.map(([t, x]) => [Math.max(0, t - shot.from), x] as const);
  let expr = String(pts.at(-1)![1]);
  for (let i = pts.length - 2; i >= 0; i--) {
    const [a, xa] = pts[i]!;
    const [b, xb] = pts[i + 1]!;
    const p = `clip((t-${a.toFixed(3)})/${Math.max(0.001, b - a).toFixed(3)},0,1)`;
    expr = `if(lt(t,${b.toFixed(3)}),${xa}+(${xb - xa})*(${p})*(${p})*(3-2*(${p})),${expr})`;
  }
  return expr;
}
