import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config } from '../config.ts';
import { HttpError } from '../lib/util.ts';

// The hadith collections in English with their gradings, downloaded once per collection from fawazahmed0/hadith-api
// (public domain, served by jsDelivr) into the data folder. A script quotes a hadith only from here, never from
// memory, and only one this copy grades ṣaḥīḥ or ḥasan (Bukhari and Muslim are ṣaḥīḥ as collections). The creator
// still checks each one on sunnah.com before posting.

const CDN = 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions';

type Collection = {
  /** As it's cited on screen and in captions. */
  name: string;
  /** sunnah.com's name for it, for the link. */
  sunnah: string;
  /** Other ways a script may name it (lowercase, letters only). */
  aliases: string[];
  /** Ṣaḥīḥ as a whole collection. */
  sahih?: boolean;
  /** Cited by its Arabic (ʿAbd al-Bāqī) number, as sunnah.com and most books do: Muslim 2564, 2564b. */
  arabicNumbers?: boolean;
};

export const COLLECTIONS: Record<string, Collection> = {
  bukhari: { name: 'Sahih al-Bukhari', sunnah: 'bukhari', aliases: ['bukhari', 'sahihbukhari', 'sahihalbukhari', 'albukhari'], sahih: true },
  muslim: { name: 'Sahih Muslim', sunnah: 'muslim', aliases: ['muslim', 'sahihmuslim'], sahih: true, arabicNumbers: true },
  abudawud: { name: 'Sunan Abi Dawud', sunnah: 'abudawud', aliases: ['abudawud', 'abudaud', 'abidawud', 'sunanabidawud', 'sunanabudawud', 'dawud'] },
  tirmidhi: { name: "Jami' at-Tirmidhi", sunnah: 'tirmidhi', aliases: ['tirmidhi', 'attirmidhi', 'jamiattirmidhi', 'tirmizi'] },
  nasai: { name: "Sunan an-Nasa'i", sunnah: 'nasai', aliases: ['nasai', 'annasai', 'sunanannasai', 'nisai'] },
  ibnmajah: { name: 'Sunan Ibn Majah', sunnah: 'ibnmajah', aliases: ['ibnmajah', 'sunanibnmajah', 'ibnmaja'] },
  malik: { name: "Muwatta Malik", sunnah: 'malik', aliases: ['malik', 'muwatta', 'muwattamalik', 'muwatta'] },
  nawawi: { name: "An-Nawawi's Forty Hadith", sunnah: 'nawawi40', aliases: ['nawawi', 'nawawi40', 'forty', 'arbain', 'arbaeen', 'annawawi'] },
  qudsi: { name: 'Forty Hadith Qudsi', sunnah: 'qudsi40', aliases: ['qudsi', 'qudsi40', 'hadithqudsi'] },
};

type Raw = { hadithnumber: number; arabicnumber: number | string; text: string; grades?: { name: string; grade: string }[]; reference?: { book: number; hadith: number } };

export type Hadith = {
  collection: string;
  /** The number it's cited by: Bukhari 6416, Muslim 2564b. */
  number: string;
  /** "Sahih al-Bukhari 6416": what goes on screen. */
  citation: string;
  /** The English as this collection translates it (narrator included). */
  text: string;
  /** Each scholar's grade, as the copy has them. */
  grades: { name: string; grade: string }[];
  /** One word for the screen and the check: Sahih, Hasan, Da'if or Not graded. */
  grade: string;
  /** May a script quote it: graded ṣaḥīḥ or ḥasan. */
  allowed: boolean;
  url: string;
};

const dir = () => join(config.dataDir, 'hadith');
const loaded = new Map<string, Promise<Raw[]>>();

async function download(key: string): Promise<Raw[]> {
  await mkdir(dir(), { recursive: true });
  const path = join(dir(), `eng-${key}.json`);
  if (existsSync(path)) return (JSON.parse(await readFile(path, 'utf8')) as { hadiths: Raw[] }).hadiths;
  const res = await fetch(`${CDN}/eng-${key}.min.json`, { redirect: 'follow', signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`the hadith copy answered ${res.status}`);
  const body = await res.text();
  const data = JSON.parse(body) as { hadiths?: Raw[] };
  // Checked before it's kept, so a broken download is fetched again next time.
  if (!Array.isArray(data.hadiths) || data.hadiths.length < 40) throw new Error(`${COLLECTIONS[key]!.name} isn't complete`);
  await writeFile(`${path}.part`, body);
  await rename(`${path}.part`, path);
  return data.hadiths;
}

function collection(key: string) {
  if (!loaded.has(key))
    loaded.set(
      key,
      download(key).catch((err) => {
        loaded.delete(key);
        throw new HttpError(502, `Couldn’t get ${COLLECTIONS[key]!.name}: ${err instanceof Error ? err.message : String(err)}`);
      }),
    );
  return loaded.get(key)!;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** "2564.02" → "2564b"; "145" → "145". */
function arabicLabel(n: number | string) {
  const [whole, part] = String(n).split('.');
  return part && Number(part) > 0 ? `${whole}${String.fromCharCode(96 + Number(part))}` : whole!;
}

const WEAK = /da['ʿ]?if|daeef|weak|mawdu|fabricat|munkar|shadh|maudu|no basis/i;
const GOOD = /sahih|hasan/i;

/**
 * The grade a script goes by: Bukhari and Muslim are ṣaḥīḥ; otherwise al-Albānī's when the copy has it, else what most
 * of its graders say. Weak in any of those words means weak.
 */
export function gradeOf(key: string, grades: { name: string; grade: string }[]) {
  if (COLLECTIONS[key]?.sahih) return { grade: 'Sahih', allowed: true };
  if (!grades.length) return { grade: 'Not graded', allowed: false };
  const albani = grades.find((g) => /alban/i.test(g.name));
  const pick = albani ? albani.grade : majority(grades.map((g) => g.grade));
  if (WEAK.test(pick) || !GOOD.test(pick)) return { grade: pick, allowed: false };
  return { grade: pick, allowed: true };
}

function majority(list: string[]) {
  const good = list.filter((g) => GOOD.test(g) && !WEAK.test(g)).length;
  const weak = list.filter((g) => WEAK.test(g)).length;
  return good > weak ? list.find((g) => GOOD.test(g) && !WEAK.test(g))! : list.find((g) => WEAK.test(g)) ?? list[0]!;
}

function toHadith(key: string, h: Raw): Hadith {
  const c = COLLECTIONS[key]!;
  const number = c.arabicNumbers ? arabicLabel(h.arabicnumber) : String(h.hadithnumber);
  const grades = h.grades ?? [];
  const { grade, allowed } = gradeOf(key, grades);
  return {
    collection: key,
    number,
    citation: `${c.name} ${number}`,
    text: h.text.replace(/\s+/g, ' ').trim(),
    grades,
    grade,
    allowed,
    url: `https://sunnah.com/${c.sunnah}:${number}`,
  };
}

/** Which collection a name means ("Bukhari", "Sahih Muslim", "Abu Dawud"…), or null. */
export function collectionKey(name: string) {
  const s = squash(name);
  if (!s) return null;
  for (const [key, c] of Object.entries(COLLECTIONS)) if (c.aliases.includes(s) || squash(c.name) === s) return key;
  for (const [key, c] of Object.entries(COLLECTIONS)) if (c.aliases.some((a) => s.endsWith(a))) return key;
  return null;
}

/** "Bukhari 6416", "Sahih Muslim 2564b", "Tirmidhi 2516", "Nawawi 40": the collection and the number. */
export function parseHadithRef(ref: string) {
  const m = /^(.*?)[\s:#,.]*(\d+)\s*([a-z])?\s*$/i.exec(ref.trim());
  if (!m) return null;
  const key = collectionKey(m[1]!);
  if (!key) return null;
  return { key, number: `${m[2]!}${m[3]?.toLowerCase() ?? ''}` };
}

/** A hadith by its reference, exactly as the copy has it. */
export async function lookupHadith(ref: string): Promise<Hadith> {
  const r = parseHadithRef(ref);
  if (!r) throw new HttpError(400, `Name the collection and the number, e.g. Bukhari 6416 or Muslim 2564 (collections: ${Object.values(COLLECTIONS).map((c) => c.name).join(', ')}).`);
  const list = await collection(r.key);
  const c = COLLECTIONS[r.key]!;
  let found: Raw | undefined;
  if (c.arabicNumbers) {
    // Muslim 2564 is the first of 2564a, 2564b…; 2564b names one of them.
    const whole = r.number.replace(/[a-z]$/, '');
    const variants = list.filter((h) => String(h.arabicnumber).split('.')[0]! === whole);
    found = /[a-z]$/.test(r.number) ? variants.find((h) => arabicLabel(h.arabicnumber) === r.number) : variants[0]!;
  } else found = list.find((h) => String(h.hadithnumber) === r.number);
  if (!found || !found.text.trim()) throw new HttpError(404, `${c.name} has no hadith ${r.number} in the copy.`);
  return toHadith(r.key, found);
}

const STOP = new Set('the a an of to and in is was that he she it his her him they them for on with as be by at from this which who said say says said: messenger allah prophet narrated upon peace blessings be may pleased'.split(' '));
const words = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));

/**
 * Hadith whose English holds these words, graded ṣaḥīḥ or ḥasan first: for a script to quote one from the copy instead
 * of from memory. Downloads the collections it hasn't got yet (about 25 MB in all, once).
 */
export async function searchHadith(query: string, opts: { collections?: string[]; limit?: number; all?: boolean } = {}): Promise<Hadith[]> {
  const want = words(query);
  if (!want.length) throw new HttpError(400, 'Give a few words the hadith says.');
  const keys = opts.collections?.length ? opts.collections : Object.keys(COLLECTIONS);
  const scored: { h: Hadith; score: number }[] = [];
  for (const key of keys) {
    for (const raw of await collection(key)) {
      if (!raw.text) continue;
      const have = new Set(words(raw.text));
      let hits = 0;
      for (const w of want) if (have.has(w) || [...have].some((x) => x.length > 4 && (x.startsWith(w) || w.startsWith(x)))) hits++;
      if (hits / want.length < 0.6) continue;
      const h = toHadith(key, raw);
      if (!h.allowed && !opts.all) continue;
      // Short hadith read better on screen; the collections' own sahih ones first.
      scored.push({ h, score: hits / want.length + (COLLECTIONS[key]!.sahih ? 0.05 : 0) - Math.min(0.2, h.text.length / 10000) });
    }
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.limit ?? 8)
    .map((s) => s.h);
}
