import { parseAyahRef } from '../../../shared/quran.ts';
import { lookupHadith, parseHadithRef, type Hadith } from './hadith.ts';
import { lookupAyat, TRANSLATION } from './quran.ts';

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
      const text = q[2]!.trim();
      const kind = quoteKind(q[1]!);
      if (text) units.push({ text, line, ...(kind && { quote: { kind, ref: q[1]!.trim() } }) });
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

/** A text's letters, without spaces or punctuation: "Subhan Allah" and "SubhanAllah" are the same word said. */
const letters = (s: string) => wordsOf(s.normalize('NFD').replace(/\p{M}/gu, '')).join('');

/**
 * Whether every word of `said` is the source's own, in its order and with none left out between them. Only what a
 * translator added in brackets may be left out. `whole`: from the source's first word to its last. Otherwise a piece
 * of it, and "…" is where I leave words out myself.
 */
export function quotes(said: string, source: string, whole: boolean): boolean {
  // The source as words that must be said and bracketed additions that may be.
  const pieces: { text: string; optional: boolean }[] = [];
  source.split(/(\([^()]*\)|\[[^[\]]*\])/).forEach((part, i) => {
    if (i % 2) pieces.push({ text: letters(part), optional: true });
    else for (const w of part.split(/[^\p{L}\p{M}\p{N}'’`]+/u)) pieces.push({ text: letters(w), optional: false });
  });
  const list = pieces.filter((x) => x.text);
  const runs = (whole ? [said] : said.split(/…|\.{3}/)).map(letters).filter(Boolean);
  if (!runs.length) return false;
  /** Where `run` ends when it starts at piece `from` (the next piece), or -1. */
  const ends = (run: string, from: number): number => {
    const seen = new Set<string>();
    const go = (i: number, at: number): number => {
      if (at === run.length && (!whole || list.slice(i).every((x) => x.optional))) return i;
      if (i >= list.length || at >= run.length || seen.has(`${i}:${at}`)) return -1;
      seen.add(`${i}:${at}`);
      const x = list[i]!;
      const said = run.startsWith(x.text, at) ? go(i + 1, at + x.text.length) : -1;
      return said >= 0 ? said : x.optional ? go(i + 1, at) : -1;
    };
    return go(from, 0);
  };
  let next = 0;
  for (const run of runs) {
    let end = -1;
    for (let i = next; i < (whole ? 1 : list.length) && end < 0; i++) end = ends(run, i);
    if (end < 0) return false;
    next = end;
  }
  return true;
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
 * say are the source's own, every one of them (an ayah's meaning whole, a hadith's words in its order). `problem` says what's wrong.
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
    // The card shows the whole meaning, so I say all of it and nothing else.
    if (!quotes(said, p.meaning, true)) return { ...base, problem: `the words aren't ${p.citation}'s meaning (${TRANSLATION}): “${p.meaning}”` };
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
  if (!quotes(said, h.text, false)) return { ...base, problem: `the words aren't in ${h.citation} as the collection translates it: “${h.text.slice(0, 600)}”` };
  return base;
}

const spoken = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter(Boolean);

/** The longest run of words two texts both have, word after word. */
function sharedRun(a: string, b: string) {
  const x = spoken(a);
  const y = spoken(b);
  let best = 0;
  for (let i = 0; i < x.length; i++)
    for (let j = 0; j < y.length; j++) {
      let n = 0;
      while (i + n < x.length && x[i + n] === y[j + n]) n++;
      best = Math.max(best, n);
    }
  return best;
}

/** Lines that say a quote's words just before or after the quote does, so I'd say the same sentence twice. */
export function saidTwice(units: ScriptUnit[]): string[] {
  return units.flatMap((u, i) =>
    u.quote
      ? [units[i - 1], units[i + 1]]
          .filter((v): v is ScriptUnit => !!v && !v.quote && sharedRun(u.text, v.text) >= 6)
          .map((v) => `“${v.text}” says the words of ${u.quote!.ref} a second time: lead into the quote without saying them`)
      : [],
  );
}

/** Every quote of a script, checked. */
export async function checkScript(script: string) {
  const units = parseScript(script);
  const unknown = script
    .split('\n')
    .map((l) => QUOTE.exec(l.trim()))
    .filter((m): m is RegExpExecArray => !!m && !quoteKind(m[1]!))
    .map((m) => `[${m[1]!}] isn't a reference I know: an ayah is surah:ayah (94:5-6), a hadith its collection and number (Bukhari 6416)`);
  const sources: CheckedSource[] = [];
  for (const u of units) if (u.quote) sources.push(await checkQuote(u.quote, u.text));
  return { units, sources, problems: [...unknown, ...saidTwice(units), ...sources.filter((s) => s.problem).map((s) => `${s.citation}: ${s.problem}`)] };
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
  const rest = at >= 0 ? notes.slice(at + SOURCES_HEADING.length).split('\n') : [];
  // What I wrote under the list stays under it.
  const end = rest.findIndex((l) => l.trim() && !/^\s*-\s*\[.?\]/.test(l));
  const after = end < 0 ? '' : rest.slice(end).join('\n').trim();
  const old = (end < 0 ? rest : rest.slice(0, end)).join('\n');
  const ticked = new Set(sources.map((s) => s.citation).filter((c) => old.split('\n').some((l) => /^\s*-\s*\[[xX✓]\]/.test(l) && l.includes(c))));
  const block = sourcesBlock(sources, ticked);
  return [kept, block, after].filter(Boolean).join('\n\n');
}

/** The sources in Notes not ticked yet (`- [ ]`): Approve waits for each to be checked and ticked (`- [x]`). */
export function uncheckedSources(notes: string) {
  const at = notes.indexOf(SOURCES_HEADING);
  if (at < 0) return [];
  const out: string[] = [];
  for (const line of notes.slice(at + SOURCES_HEADING.length).split('\n')) {
    const m = /^\s*-\s*\[\s\]\s*(.+?)(?:,\s*Saheeh|\s*\(graded|:\s*https?:|$)/.exec(line);
    if (m) out.push(m[1]!.trim());
    else if (line.trim() && !/^\s*-\s*\[[xX✓]\]/.test(line)) break;
  }
  return out;
}
