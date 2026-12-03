// A Gentle Return recording against its script, with no model: each sentence of the script is found in the recording
// and its last full take kept (a line I stumbled on and said again keeps the second); the rest goes, and the pauses
// between sentences are kept calm and even. The words are spelled as the script spells them, on the cut voice's times.
import { parseScript, wordsOf, type ScriptUnit } from './script.ts';

export type HeardWord = { word: string; start: number; end: number };
/** What Whisper heard (server/scripts/transcribe.py). */
export type Heard = { segments: { text: string; words?: HeardWord[] }[] };
/** A stretch of the recording to keep, in seconds. */
export type Stretch = { a: number; b: number };
/** A kept sentence: its words as the script has them, on the cut voice's times, and the quote it reads, if any. */
export type KeptLine = { text: string; quote?: ScriptUnit['quote']; words: [string, number, number][] };
export type VoicePlan = { stretches: Stretch[]; lines: KeptLine[]; seconds: number; notes: string[] };

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** A recorded word, simplified for matching ("Allah's," → "allahs"). */
const norm = (w: string) => wordsOf(w).join('');
const NUMBERS: Record<string, string> = { '0': 'zero', '1': 'one', '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine', '10': 'ten', '11': 'eleven', '12': 'twelve', '20': 'twenty', '30': 'thirty', '40': 'forty', '99': 'ninetynine', '100': 'hundred' };
const canon = (w: string) => NUMBERS[w] ?? w;

function close(a: string, b: string) {
  a = canon(a);
  b = canon(b);
  if (a === b) return true;
  if (a.length >= 5 && b.length >= 5 && (a.startsWith(b) || b.startsWith(a))) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  // One letter apart.
  let i = 0;
  while (i < a.length && a[i]! === b[i]!) i++;
  return a.slice(i + (a.length >= b.length ? 1 : 0)) === b.slice(i + (b.length >= a.length ? 1 : 0));
}

type Take = { unit: number; s: number; e: number; score: number; pairs: [number, number][] };

// The script writes ﷺ; I say it in full ("sallallahu alayhi wa sallam"), however Whisper spells that. Those words
// belong to the line: they don't count against a take, and the captions show ﷺ for them.
const BLESSING = '\uFDFA';
const BLESSING_WORDS = 6;
const SAID_BLESSING = /^(s[ao]l+[ae]|[ae]?lai?[hy]|alay|wa$|was[ae]l|sal+[ae]m|peace$|be$|upon$|him$)/;

/** A line's words, and which of them (by place) a ﷺ follows. */
function lineWords(text: string) {
  const words: string[] = [];
  const blessed = new Set<number>();
  for (const token of text.split(/\s+/)) {
    if (norm(token)) words.push(token);
    if (token.includes(BLESSING) && words.length) blessed.add(words.length - 1);
  }
  return { words, blessed };
}

/** Where a unit (its words) was said, starting at recorded word `from`: the words matched, in order. */
function matchAt(unit: string[], heard: string[], from: number, blessed: Set<number>): Take | null {
  const end = Math.min(heard.length, from + Math.ceil(unit.length * 1.6) + 4 + blessed.size * BLESSING_WORDS);
  const w = heard.slice(from, end);
  const n = unit.length;
  const m = w.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) dp[i]![j] = close(unit[i - 1]!, w[j - 1]!) ? dp[i - 1]![j - 1]! + 1 : Math.max(dp[i - 1]![j]!, dp[i]![j - 1]!);
  // The shortest stretch that holds the best match: from its last matched word back.
  let j = m;
  while (j > 0 && dp[n]![j - 1]! === dp[n]![m]!) j--;
  const pairs: [number, number][] = [];
  let i = n;
  let k = j;
  while (i > 0 && k > 0) {
    if (close(unit[i - 1]!, w[k - 1]!) && dp[i]![k]! === dp[i - 1]![k - 1]! + 1) {
      pairs.unshift([i - 1, from + k - 1]);
      i--;
      k--;
    } else if (dp[i - 1]![k]! >= dp[i]![k - 1]!) i--;
    else k--;
  }
  if (!pairs.length) return null;
  const s = pairs[0]![1];
  let e = pairs[pairs.length - 1]![1];
  let extra = e - s + 1 - pairs.length;
  pairs.forEach(([ui, hi], p) => {
    const nextPair = pairs[p + 1];
    if (nextPair && [...blessed].some((b) => b >= ui && b < nextPair[0])) extra -= Math.min(BLESSING_WORDS, nextPair[1] - hi - 1);
  });
  // A line that ends on ﷺ: the blessing said after its last word is kept with it.
  if (blessed.has(unit.length - 1) && pairs[pairs.length - 1]![0] === unit.length - 1) {
    for (let n = 0; n < BLESSING_WORDS && e + 1 < heard.length && SAID_BLESSING.test(heard[e + 1]!); n++) e++;
  }
  // Words said inside it that aren't the script's (a false start, a slip) count against it.
  return { unit: -1, s, e, pairs, score: pairs.length / n - (0.5 * extra) / n };
}

/**
 * The take of each unit to keep: the best match of every unit, in order, preferring a later take when two are as good
 * (I say a line again because the first wasn't right). Units never found are left out.
 */
export function chooseTakes(units: string[][], heard: string[], blessed: Set<number>[] = []): (Take | null)[] {
  const cands: Take[][] = units.map((u, ui) => {
    if (!u.length) return [];
    const starts = new Set<number>();
    heard.forEach((h, i) => {
      for (let k = 0; k < Math.min(3, u.length); k++) if (close(u[k]!, h)) starts.add(i);
    });
    const found: Take[] = [];
    for (const i of starts) {
      const t = matchAt(u, heard, i, blessed[ui] ?? new Set());
      if (t && t.score >= 0.5 && !found.some((f) => f.s === t.s && f.e === t.e)) found.push({ ...t, unit: ui });
    }
    return found;
  });
  // Best total, units in order and takes in order, a tiny bonus for being later.
  type Best = { total: number; take: Take; prev: Best | null };
  const best: Best[][] = cands.map(() => []);
  let top: Best | null = null;
  for (let u = 0; u < units.length; u++) {
    for (const take of cands[u]!) {
      let prev: Best | null = null;
      for (let v = 0; v < u; v++) for (const b of best[v]!) if (b.take.e < take.s && (!prev || b.total > prev.total)) prev = b;
      const node: Best = { total: (prev?.total ?? 0) + take.score + take.s * 1e-5, take, prev };
      best[u]!.push(node);
      if (!top || node.total > top.total) top = node;
    }
  }
  const out: (Take | null)[] = units.map(() => null);
  for (let b = top; b; b = b.prev) out[b.take.unit] = b.take;
  return out;
}

/**
 * Each kept take with the words at its ends that Whisper heard differently ("handmill" for "hand mill", "Subban Allah"
 * for "SubhanAllah"): they match nothing, but I said them, so they stay. Only words said straight on, about as many
 * letters as the script has there, and never the start of a line said again.
 */
function wholeTakes(takes: (Take | null)[], units: string[][], heard: string[], words: { start: number; end: number }[]) {
  const letters = (w: string) => (/^\d+$/.test(w) ? 5 * w.length : w.length);
  const total = (ws: string[]) => ws.reduce((n, w) => n + letters(w), 0);
  const gap = (a: number, b: number) => words[b]!.start - words[a]!.end;
  const startsLine = (j: number) => units.some((u) => u.length > 1 && close(u[0]!, heard[j]!) && j + 1 < heard.length && close(u[1]!, heard[j + 1]!));
  const out = takes.map((t) => (t ? { ...t } : null));
  const order = out.filter((t): t is Take => !!t);
  order.forEach((t) => {
    const missing = units[t.unit]!.slice(t.pairs[t.pairs.length - 1]![0] + 1);
    const limit = order.find((o) => o.s > t.e)?.s ?? heard.length;
    let got = 0;
    for (let n = 0; n < missing.length * 2 && got < 0.75 * total(missing); n++) {
      const j = t.e + 1;
      if (j >= limit || gap(t.e, j) > 0.5 || startsLine(j)) break;
      got += letters(heard[j]!);
      t.e = j;
    }
  });
  order.forEach((t, i) => {
    const missing = units[t.unit]!.slice(0, t.pairs[0]![0]);
    const limit = order[i - 1]?.e ?? -1;
    let got = 0;
    for (let n = 0; n < missing.length * 2 && got < 0.75 * total(missing); n++) {
      const j = t.s - 1;
      if (j <= limit || gap(j, t.s) > 0.5) break;
      got += letters(heard[j]!);
      t.s = j;
    }
  });
  return out;
}

/** What to keep of the recording, and the words on the cut voice's times. Throws when there is nothing to keep. */
export function planVoice(script: string, transcript: Heard): VoicePlan {
  const notes: string[] = [];
  const heardWords = transcript.segments.flatMap((s) => s.words ?? []).filter((w) => norm(w.word));
  const heard = heardWords.map((w) => norm(w.word));
  const units = parseScript(script);
  const lines = units.map((u) => lineWords(u.text));
  const unitWords = lines.map((l) => l.words);
  const unitNorms = unitWords.map((ws) => ws.map(norm));
  let takes = units.length ? wholeTakes(chooseTakes(unitNorms, heard, lines.map((l) => l.blessed)), unitNorms, heard, heardWords) : [];
  if (!takes.some(Boolean)) {
    if (units.length) notes.push('The recording didn’t match the script, so all of it is kept');
    // No script to go by: the whole recording, as one unit per Whisper segment.
    takes = [];
  }
  const missing = units.filter((_, i) => takes.length && !takes[i]);
  if (missing.length) notes.push(`Not found in the recording, so left out: ${missing.map((u) => `“${u.text.slice(0, 60)}”`).join(', ')}`);
  const kept = takes.length
    ? takes.flatMap((t, i) => (t ? [{ unit: units[i]!, words: unitWords[i]!, blessed: lines[i]!.blessed, take: t }] : []))
    : transcript.segments.map((s, i) => {
        const ws = (s.words ?? []).filter((w) => norm(w.word));
        const s0 = heardWords.indexOf(ws[0]!);
        return { unit: { text: s.text.trim(), line: i } as ScriptUnit, words: [] as string[], blessed: new Set<number>(), take: { unit: i, s: s0, e: s0 + ws.length - 1, score: 1, pairs: [] as [number, number][] } };
      }).filter((k) => k.take.s >= 0 && k.take.e >= k.take.s);
  if (!kept.length) throw new Error('I heard no words in the recording');
  const dropped = heardWords.length - kept.reduce((n, k) => n + (k.take.e - k.take.s + 1), 0);
  if (dropped > 0 && takes.length) notes.push(`${dropped} word${dropped === 1 ? '' : 's'} of retakes and slips cut`);

  // ---- the stretches of the recording, with calm pauses ----
  const pauseAfter = (k: number) => {
    const a = kept[k]!.unit;
    const b = kept[k + 1]?.unit;
    if (!b) return 0.25;
    if (a.quote || b.quote) return 0.75;
    return a.line === b.line ? 0.4 : 0.6;
  };
  type Seg = Stretch & { ks: number[] };
  const segs: Seg[] = [];
  kept.forEach((k, idx) => {
    const first = heardWords[k.take.s]!;
    const last = heardWords[k.take.e]!;
    const before = k.take.s > 0 ? heardWords[k.take.s - 1]!.end : 0;
    const after = k.take.e + 1 < heardWords.length ? heardWords[k.take.e + 1]!.start : last.end + 1;
    const lead = Math.max(0.06, Math.min(idx === 0 ? 0.15 : pauseAfter(idx - 1) / 2, first.start - before));
    const tail = Math.max(0.08, Math.min(pauseAfter(idx) / 2, after - last.end));
    const a = Math.max(0, first.start - lead);
    const b = last.end + tail;
    const prev = segs[segs.length - 1];
    // Said straight on from the one before (nothing cut between): one stretch.
    if (prev && k.take.s === kept[idx - 1]!.take.e + 1 && a - prev.b < 0.05) {
      prev.b = Math.max(prev.b, b);
      prev.ks.push(idx);
    } else segs.push({ a: r3(a), b: r3(b), ks: [idx] });
  });

  // Each kept word on the cleaned voice's times, spelled as the script spells it.
  // A word Whisper misheard between two it got right ("Ollie" for "Ali") takes the script's spelling too, when the
  // counts are close ("Subban Allah" is the script's "SubhanAllah", "33" its "thirty-three"). A blessing said in full becomes one ﷺ (its other words are empty, and join it below).
  const spelled = new Map<number, string>();
  kept.forEach((k) => {
    const { pairs, s, e } = k.take;
    if (!pairs.length) return;
    const ends: [number, number][] = [[-1, s - 1], ...pairs, [k.words.length, e + 1]];
    ends.slice(1).forEach(([ui, hi], p) => {
      const [prevUi, prevHi] = ends[p]!;
      if (ui < k.words.length) spelled.set(hi, k.words[ui]!);
      const said = hi - prevHi - 1;
      const written = ui - prevUi - 1;
      if (k.blessed.has(prevUi) && said > written) {
        const first = prevHi + 1;
        const count = said - written;
        for (let n = 0; n < count; n++) spelled.set(first + n, n ? '' : BLESSING);
        for (let n = 0; n < written; n++) spelled.set(first + count + n, k.words[prevUi + 1 + n]!);
      } else if (said && written && said <= written * 3 && written <= said * 3) {
        // Each script word goes on the heard word that is as far along, by letters; the heard words left join it.
        const share = (ws: string[]) => {
          const n = ws.map((w) => (/^\d+$/.test(w) ? 5 * w.length : Math.max(1, w.length)));
          const all = n.reduce((x, y) => x + y, 0);
          let sum = 0;
          return n.map((x) => (sum += x) / all - x / all / 2);
        };
        const mine = k.words.slice(prevUi + 1, ui);
        const heardAt = share(heard.slice(prevHi + 1, hi));
        const texts = heardAt.map(() => '');
        share(mine.map(norm)).forEach((f, n) => {
          let to = 0;
          heardAt.forEach((h, j) => {
            if (Math.abs(h - f) < Math.abs(heardAt[to]! - f)) to = j;
          });
          if (said >= written) to = Math.min(said - (written - n), Math.max(to, n ? texts.findLastIndex(Boolean) + 1 : 0));
          if (!n) to = 0;
          texts[to] = `${texts[to]!} ${mine[n]!}`.trim();
        });
        texts.forEach((text, n) => spelled.set(prevHi + 1 + n, text));
      } else if (!written && said <= 2 && prevUi >= 0 && ui < k.words.length) {
        // A stray word Whisper heard between two of the script's ("Allahu who Akbar") isn't written.
        for (let n = 0; n < said; n++) spelled.set(prevHi + 1 + n, '');
      }
    });
    // The script's ﷺ is always written, also when Whisper didn't hear the blessing: then it joins the word before it.
    for (const b of k.blessed) {
      const before = pairs.filter(([ui]) => ui <= b).pop();
      if (!before) continue;
      const until = pairs.find(([ui]) => ui > b)?.[1] ?? e + 1;
      const texts = Array.from({ length: until - before[1] }, (_, n) => spelled.get(before[1] + n) ?? '');
      if (texts.some((t) => t.includes(BLESSING))) continue;
      const last = before[1] + texts.findLastIndex(Boolean);
      if (last >= before[1]) spelled.set(last, `${spelled.get(last)} ${BLESSING}`);
    }
  });
  let at = 0;
  const out: KeptLine[] = [];
  for (const s of segs) {
    for (const ki of s.ks) {
      const k = kept[ki]!;
      const words: KeptLine['words'] = [];
      for (let hi = k.take.s; hi <= k.take.e; hi++) {
        const w = heardWords[hi]!;
        const start = r3(at + Math.max(0, w.start - s.a));
        const end = r3(at + Math.min(s.b - s.a, w.end - s.a));
        const text = spelled.get(hi) ?? w.word.trim();
        if (text) words.push([text, start, end]);
        else if (words.length) words[words.length - 1]![2] = end;
      }
      if (words.length) out.push({ text: k.unit.text, ...(k.unit.quote && { quote: k.unit.quote }), words });
    }
    at = r3(at + (s.b - s.a));
  }
  return { stretches: segs.map(({ a, b }) => ({ a, b })), lines: out, seconds: at, notes };
}
