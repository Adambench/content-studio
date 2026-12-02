import { parseAyahRef } from '../../../shared/quran';
import { lookupHadith, parseHadithRef, type Hadith } from './hadith';
import { lookupAyat, TRANSLATION } from './quran';

// A Gentle Return script as I read it, and the sources it quotes. Every line is said as written; a line that quotes
// the Qur'an or a hadith starts with `>` and its reference in brackets, then the words as I say them:
//   > [94:5-6] For indeed, with hardship will be ease. Indeed, with hardship will be ease.
//   > [Bukhari 6416] Be in this world as if you were a stranger or a traveller.
// The ayah's card shows its Arabic and the meaning from the Qur'an text, the hadith's card the words I quote, while I
// read them. Anything else in square brackets is a note to myself, not read.

export type Quote = { kind: 'ayah' | 'hadith'; ref: string };
/** One thing I say: a sentence, or a whole quote. `line` is the script line it's on (0-based). */
export type ScriptUnit = { text: string; line: number; quote?: Quote };

const QUOTE = /^>\s*\[([^\]]+)\]\s*(.*)$/;

/** The script's spoken units, in order. */
export function parseScript(script: string): ScriptUnit[] {
  const units: ScriptUnit[] = [];
  script.split('\n').forEach((raw, line) => {
    const s = raw.replace(/\*\*|__/g, '').trim();
    if (!s) return;
    const q = QUOTE.exec(s);
    if (q) {
      const text = q[2].trim();
      const kind = quoteKind(q[1]);
      if (text) units.push({ text, line, ...(kind && { quote: { kind, ref: q[1].trim() } }) });
      return;
    }
    const said = s
      .replace(/^>\s*/, '')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    for (const sentence of said.split(/(?<=[.!?…])\s+(?=\S)/)) if (/[a-z0-9]/i.test(sentence)) units.push({ text: sentence.trim(), line });
  });
  return units;
}

function quoteKind(ref: string): Quote['kind'] | null {
  if (/^\s*(quran|qur'an|surah?)?\s*[\w'-]*\s*\d{1,3}\s*:\s*\d/i.test(ref) && parseAyahRef(ref) && !parseHadithRef(ref)) return 'ayah';
  if (parseHadithRef(ref)) return 'hadith';
  return null;
}

/** Lowercase words without punctuation or the translators' brackets. */
export const wordsOf = (s: string) =>
  s
    .toLowerCase()
    .replace(/ﷺ/g, ' ')
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** How much of `a` appears in `b`, in order (0–1). */
function inOrder(a: string[], b: string[]) {
  if (!a.length) return 0;
  // Longest common subsequence.
  let prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    prev = cur;
  }
  return prev[b.length] / a.length;
}

export type CheckedSource = {
  quote: Quote;
  /** What goes on screen as its reference: "Ash-Sharh 94:5–6", "Sahih al-Bukhari 6416". */
  citation: string;
  /** The exact words of the source (the Qur'an's meaning in its translation, the hadith as its collection has it). */
  source: string;
  /** For an ayah: the Arabic, from the Qur'an text. */
  arabic?: string;
  grade: string;
  url: string;
  problem?: string;
};

/**
 * A quote checked against the app's copies: the reference exists, the hadith is graded ṣaḥīḥ or ḥasan, and the words I
 * say are the source's own (an ayah's meaning whole, a hadith's words in its order). `problem` says what's wrong.
 */
export async function checkQuote(quote: Quote, said: string): Promise<CheckedSource> {
  if (quote.kind === 'ayah') {
    let p: Awaited<ReturnType<typeof lookupAyat>>;
    try {
      p = await lookupAyat(quote.ref);
    } catch (err) {
      return { quote, citation: quote.ref, source: '', grade: '', url: '', problem: err instanceof Error ? err.message : String(err) };
    }
    const url = `https://quran.com/${p.surah}/${p.from}${p.to > p.from ? `-${p.to}` : ''}`;
    const base = { quote, citation: p.citation, source: p.meaning, arabic: p.arabic, grade: TRANSLATION, url };
    const mine = wordsOf(said);
    const theirs = wordsOf(p.meaning);
    // The card shows the whole meaning, so I say all of it and nothing else.
    if (inOrder(theirs, mine) < 0.85 || inOrder(mine, theirs) < 0.85) return { ...base, problem: `the words aren't ${p.citation}'s meaning (${TRANSLATION}): “${p.meaning}”` };
    return base;
  }
  let h: Hadith;
  try {
    h = await lookupHadith(quote.ref);
  } catch (err) {
    return { quote, citation: quote.ref, source: '', grade: '', url: '', problem: err instanceof Error ? err.message : String(err) };
  }
  const base = { quote, citation: h.citation, source: h.text, grade: h.grade, url: h.url };
  if (!h.allowed) return { ...base, problem: `${h.citation} is graded ${h.grade} in the copy (${h.grades.map((g) => `${g.name}: ${g.grade}`).join('; ') || 'no grades'}): only ṣaḥīḥ or ḥasan` };
  if (inOrder(wordsOf(said), wordsOf(h.text)) < 0.85) return { ...base, problem: `the words aren't in ${h.citation} as the collection translates it: “${h.text.slice(0, 600)}”` };
  return base;
}

/** Every quote of a script, checked. */
export async function checkScript(script: string) {
  const units = parseScript(script);
  const unknown = script
    .split('\n')
    .map((l) => QUOTE.exec(l.trim()))
    .filter((m): m is RegExpExecArray => !!m && !quoteKind(m[1]))
    .map((m) => `[${m[1]}] isn't a reference I know: an ayah is surah:ayah (94:5-6), a hadith its collection and number (Bukhari 6416)`);
  const sources: CheckedSource[] = [];
  for (const u of units) if (u.quote) sources.push(await checkQuote(u.quote, u.text));
  return { units, sources, problems: [...unknown, ...sources.filter((s) => s.problem).map((s) => `${s.citation}: ${s.problem}`)] };
}

export const SOURCES_HEADING = 'Sources (check each one before posting):';

/** The Notes block listing each source to check, with its link. */
export function sourcesBlock(sources: CheckedSource[], ticked: Set<string> = new Set()) {
  if (!sources.length) return '';
  const seen = new Set<string>();
  const lines = sources
    .filter((s) => !seen.has(s.citation) && seen.add(s.citation))
    .map((s) => `- [${ticked.has(s.citation) ? 'x' : ' '}] ${s.citation}${s.quote.kind === 'ayah' ? `, ${s.grade}` : ` (graded ${s.grade})`}: ${s.url}`);
  return `${SOURCES_HEADING}\n${lines.join('\n')}`;
}

/** Notes with the sources block put in (replacing an older one; a source I ticked stays ticked). */
export function withSources(notes: string, sources: CheckedSource[]) {
  const at = notes.indexOf(SOURCES_HEADING);
  const kept = (at >= 0 ? notes.slice(0, at) : notes).replace(/\s+$/, '');
  const old = at >= 0 ? notes.slice(at) : '';
  const ticked = new Set(sources.map((s) => s.citation).filter((c) => old.split('\n').some((l) => /^\s*-\s*\[[xX✓]\]/.test(l) && l.includes(c))));
  const block = sourcesBlock(sources, ticked);
  return [kept, block].filter(Boolean).join('\n\n');
}

/** The sources in Notes not ticked yet (`- [ ]`): Approve waits for each to be checked and ticked (`- [x]`). */
export function uncheckedSources(notes: string) {
  const at = notes.indexOf(SOURCES_HEADING);
  if (at < 0) return [];
  const out: string[] = [];
  for (const line of notes.slice(at + SOURCES_HEADING.length).split('\n')) {
    const m = /^\s*-\s*\[\s\]\s*(.+?)(?:,\s*Saheeh|\s*\(graded|:\s*https?:|$)/.exec(line);
    if (m) out.push(m[1].trim());
    else if (line.trim() && !/^\s*-\s*\[[xX✓]\]/.test(line)) break;
  }
  return out;
}
