import { execFile as execFileCb } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { EDIT_FORMATS, newEditId, type EditClip, type EditOverlay, type EditSpec } from '../../../shared/edit';
import { libraryScene, sceneSeconds, type SceneFill } from '../../../shared/scene-library';
import { normalizeDraft, type Transcript, type TranscriptWord } from '../../../shared/types';
import { config } from '../config';
import { db, newId, schema } from '../db';
import { requireBinary } from '../lib/bin';
import { badRequest } from '../lib/http';
import { emit } from '../lib/events';
import { adoptFile, getMedia, mediaPath, readTranscript, type MediaRow } from '../services/media';
import { getPiece, getWorkspace, updateWorking } from '../services/pieces';
import { createEdit, findEditForPiece, saveEditVersion, startingSpec } from '../studio/edits';
import { enqueue } from '../jobs/queue';
import { queueRender } from '../studio/render';
import { quietSoundOf } from '../studio/room-noise';
import { drawInk, joinVoice, lookOf, skippedDrawings, type InkUnit } from './ink';
import { exportProject, kdenliveCommand, saveFinished } from './kdenlive';
import { DEFAULT_SCENERY, pickScenery } from './scenery';
import { checkQuote, parseScript, withSources, wordsOf, type ScriptUnit } from './script';

// Gentle Return's videos, made from my voice with no model call: the script says what I meant to say, the recording
// what I said. Each sentence of the script is found in the recording and its last full take kept (a line I stumbled
// on and said again keeps the second); the rest goes, and the pauses between sentences are kept calm and even. The
// cleaned voice becomes the narration, its words spelled as the script spells them for the captions; an ayah or a
// hadith I quote shows while I read it. The picture is ink on paper (ink.ts): finished, it goes to Review, with a
// Kdenlive project beside it. "Look: scenery" in the Notes keeps the earlier look: calm scenery with nobody in it, a
// new clip every few seconds on a sentence's end, the quotes on cards, written out as a Kdenlive project to finish
// there (kdenlive.ts); without Kdenlive, the app renders it.

const execFile = promisify(execFileCb);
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
  while (i < a.length && a[i] === b[i]) i++;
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
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) dp[i][j] = close(unit[i - 1], w[j - 1]) ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  // The shortest stretch that holds the best match: from its last matched word back.
  let j = m;
  while (j > 0 && dp[n][j - 1] === dp[n][m]) j--;
  const pairs: [number, number][] = [];
  let i = n;
  let k = j;
  while (i > 0 && k > 0) {
    if (close(unit[i - 1], w[k - 1]) && dp[i][k] === dp[i - 1][k - 1] + 1) {
      pairs.unshift([i - 1, from + k - 1]);
      i--;
      k--;
    } else if (dp[i - 1][k] >= dp[i][k - 1]) i--;
    else k--;
  }
  if (!pairs.length) return null;
  const s = pairs[0][1];
  let e = pairs[pairs.length - 1][1];
  let extra = e - s + 1 - pairs.length;
  pairs.forEach(([ui, hi], p) => {
    const nextPair = pairs[p + 1];
    if (nextPair && [...blessed].some((b) => b >= ui && b < nextPair[0])) extra -= Math.min(BLESSING_WORDS, nextPair[1] - hi - 1);
  });
  // A line that ends on ﷺ: the blessing said after its last word is kept with it.
  if (blessed.has(unit.length - 1) && pairs[pairs.length - 1][0] === unit.length - 1) {
    for (let n = 0; n < BLESSING_WORDS && e + 1 < heard.length && SAID_BLESSING.test(heard[e + 1]); n++) e++;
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
      for (let k = 0; k < Math.min(3, u.length); k++) if (close(u[k], h)) starts.add(i);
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
    for (const take of cands[u]) {
      let prev: Best | null = null;
      for (let v = 0; v < u; v++) for (const b of best[v]) if (b.take.e < take.s && (!prev || b.total > prev.total)) prev = b;
      const node: Best = { total: (prev?.total ?? 0) + take.score + take.s * 1e-5, take, prev };
      best[u].push(node);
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
  const gap = (a: number, b: number) => words[b].start - words[a].end;
  const startsLine = (j: number) => units.some((u) => u.length > 1 && close(u[0], heard[j]) && j + 1 < heard.length && close(u[1], heard[j + 1]));
  const out = takes.map((t) => (t ? { ...t } : null));
  const order = out.filter((t): t is Take => !!t);
  order.forEach((t) => {
    const missing = units[t.unit].slice(t.pairs[t.pairs.length - 1][0] + 1);
    const limit = order.find((o) => o.s > t.e)?.s ?? heard.length;
    let got = 0;
    for (let n = 0; n < missing.length * 2 && got < 0.75 * total(missing); n++) {
      const j = t.e + 1;
      if (j >= limit || gap(t.e, j) > 0.5 || startsLine(j)) break;
      got += letters(heard[j]);
      t.e = j;
    }
  });
  order.forEach((t, i) => {
    const missing = units[t.unit].slice(0, t.pairs[0][0]);
    const limit = order[i - 1]?.e ?? -1;
    let got = 0;
    for (let n = 0; n < missing.length * 2 && got < 0.75 * total(missing); n++) {
      const j = t.s - 1;
      if (j <= limit || gap(j, t.s) > 0.5) break;
      got += letters(heard[j]);
      t.s = j;
    }
  });
  return out;
}

/** My newest voice recording on the card, transcribed (not one this made). */
export function voiceOf(pieceId: string) {
  return db
    .select()
    .from(schema.media)
    .where(and(eq(schema.media.pieceId, pieceId), eq(schema.media.kind, 'audio'), isNull(schema.media.assetType), inArray(schema.media.source, ['capture', 'share', 'upload'])))
    .orderBy(desc(schema.media.createdAt))
    .all()
    .find((m) => !m.notes.startsWith(CLEANED));
}
const CLEANED = 'Cleaned voice';

/** "Scenery: night sky, desert, ocean" in the Notes: what plays behind, in turn. */
export function sceneryWishes(notes: string) {
  const m = /^\s*scenery\s*:\s*(.+)$/im.exec(notes);
  return m ? m[1].split(/[,;·]/).map((s) => s.trim().toLowerCase()).filter(Boolean) : [];
}

export type MadeVideo = { editId: string; version: number; seconds: number; notes: string[]; renderQueued: boolean; finished?: boolean };

/** The card's video, made from my voice recording and its script; queued to render unless `render` is false. */
export async function makeFromVoice(pieceId: string, opts: { render?: boolean } = {}): Promise<MadeVideo> {
  const piece = getPiece(pieceId);
  const ws = getWorkspace(piece.workspaceId);
  if (ws.kind !== 'islamic') throw badRequest('This makes videos for an Islamic page from a voice recording.');
  const voice = voiceOf(pieceId);
  if (!voice) throw badRequest('There is no voice recording on this card yet.');
  const transcript = await readTranscript(voice.id);
  if (!transcript) throw badRequest('The voice recording isn’t transcribed yet.');
  const branch = piece.activeBranchId ? db.select().from(schema.branches).where(eq(schema.branches.id, piece.activeBranchId)).get() : undefined;
  const draft = normalizeDraft(branch?.working);
  const notes: string[] = [];
  db.update(schema.pieces).set({ stage: 'making' }).where(eq(schema.pieces.id, pieceId)).run();
  emit({ type: 'changed', entity: 'pieces', workspaceId: ws.id, id: pieceId });

  // ---- the takes to keep ----
  const heardWords = transcript.segments.flatMap((s) => s.words ?? []).filter((w) => norm(w.word));
  const heard = heardWords.map((w) => norm(w.word));
  const units = parseScript(draft.script);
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
    ? takes.flatMap((t, i) => (t ? [{ unit: units[i], words: unitWords[i], blessed: lines[i].blessed, take: t }] : []))
    : transcript.segments.map((s, i) => {
        const ws = (s.words ?? []).filter((w) => norm(w.word));
        const s0 = heardWords.indexOf(ws[0]);
        return { unit: { text: s.text.trim(), line: i } as ScriptUnit, words: [] as string[], blessed: new Set<number>(), take: { unit: i, s: s0, e: s0 + ws.length - 1, score: 1, pairs: [] as [number, number][] } };
      }).filter((k) => k.take.s >= 0 && k.take.e >= k.take.s);
  if (!kept.length) throw badRequest('Nothing to keep in the recording.');
  const dropped = heardWords.length - kept.reduce((n, k) => n + (k.take.e - k.take.s + 1), 0);
  if (dropped > 0 && takes.length) notes.push(`${dropped} word${dropped === 1 ? '' : 's'} of retakes and slips cut`);

  // ---- the stretches of the recording, with calm pauses ----
  const pauseAfter = (k: number) => {
    const a = kept[k].unit;
    const b = kept[k + 1]?.unit;
    if (!b) return 0.25;
    if (a.quote || b.quote) return 0.75;
    return a.line === b.line ? 0.4 : 0.6;
  };
  type Seg = { a: number; b: number; ks: number[] };
  const segs: Seg[] = [];
  kept.forEach((k, idx) => {
    const first = heardWords[k.take.s];
    const last = heardWords[k.take.e];
    const before = k.take.s > 0 ? heardWords[k.take.s - 1].end : 0;
    const after = k.take.e + 1 < heardWords.length ? heardWords[k.take.e + 1].start : last.end + 1;
    const lead = Math.max(0.06, Math.min(idx === 0 ? 0.15 : pauseAfter(idx - 1) / 2, first.start - before));
    const tail = Math.max(0.08, Math.min(pauseAfter(idx) / 2, after - last.end));
    const a = Math.max(0, first.start - lead);
    const b = last.end + tail;
    const prev = segs[segs.length - 1];
    // Said straight on from the one before (nothing cut between): one stretch.
    if (prev && k.take.s === kept[idx - 1].take.e + 1 && a - prev.b < 0.05) {
      prev.b = Math.max(prev.b, b);
      prev.ks.push(idx);
    } else segs.push({ a: r3(a), b: r3(b), ks: [idx] });
  });

  // ---- the cleaned voice ----
  const quiet = await quietSoundOf(voice).catch(() => null);
  const src = quiet?.file ?? mediaPath(voice);
  await mkdir(config.tmpDir, { recursive: true });
  const out = join(config.tmpDir, `${newId()}.m4a`);
  const F = 0.012;
  const graph = [
    ...segs.map((s, i) => `[0:a:0]atrim=start=${s.a}:end=${s.b},asetpts=PTS-STARTPTS,afade=t=in:d=${F},afade=t=out:st=${r3(Math.max(0, s.b - s.a - F))}:d=${F}[s${i}]`),
    `${segs.map((_, i) => `[s${i}]`).join('')}concat=n=${segs.length}:v=0:a=1,highpass=f=70,acompressor=threshold=-22dB:ratio=2.5:attack=8:release=180:makeup=2[out]`,
  ].join(';');
  try {
    await execFile(requireBinary('ffmpeg'), ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', src, '-filter_complex', graph, '-map', '[out]', '-ac', '1', '-ar', '48000', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out], { maxBuffer: 20 * 1024 * 1024 });
  } catch (err) {
    await rm(out, { force: true });
    throw err;
  }

  // Each kept word on the cleaned voice's times, spelled as the script spells it.
  // A word Whisper misheard between two it got right ("Ollie" for "Ali") takes the script's spelling too, when the
  // counts are close ("Subban Allah" is the script's "SubhanAllah", "33" its "thirty-three"). A blessing said in full becomes one ﷺ (its other words are empty, and join it below).
  const spelled = new Map<number, string>();
  kept.forEach((k) => {
    const { pairs, s, e } = k.take;
    if (!pairs.length) return;
    const ends: [number, number][] = [[-1, s - 1], ...pairs, [k.words.length, e + 1]];
    ends.slice(1).forEach(([ui, hi], p) => {
      const [prevUi, prevHi] = ends[p];
      if (ui < k.words.length) spelled.set(hi, k.words[ui]);
      const said = hi - prevHi - 1;
      const written = ui - prevUi - 1;
      if (k.blessed.has(prevUi) && said > written) {
        const first = prevHi + 1;
        const count = said - written;
        for (let n = 0; n < count; n++) spelled.set(first + n, n ? '' : BLESSING);
        for (let n = 0; n < written; n++) spelled.set(first + count + n, k.words[prevUi + 1 + n]);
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
            if (Math.abs(h - f) < Math.abs(heardAt[to] - f)) to = j;
          });
          if (said >= written) to = Math.min(said - (written - n), Math.max(to, n ? texts.findLastIndex(Boolean) + 1 : 0));
          if (!n) to = 0;
          texts[to] = `${texts[to]} ${mine[n]}`.trim();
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
  const unitTimes: { start: number; end: number }[] = kept.map(() => ({ start: Infinity, end: 0 }));
  const segments: Transcript['segments'] = [];
  for (const s of segs) {
    for (const ki of s.ks) {
      const k = kept[ki];
      const words: TranscriptWord[] = [];
      for (let hi = k.take.s; hi <= k.take.e; hi++) {
        const w = heardWords[hi];
        const start = r3(at + Math.max(0, w.start - s.a));
        const end = r3(at + Math.min(s.b - s.a, w.end - s.a));
        const text = spelled.get(hi) ?? w.word.trim();
        if (text) words.push({ word: ` ${text}`, start, end });
        else if (words.length) words[words.length - 1].end = end;
      }
      if (!words.length) continue;
      unitTimes[ki] = { start: words[0].start, end: words[words.length - 1].end };
      segments.push({ start: words[0].start, end: words[words.length - 1].end, text: words.map((w) => w.word).join('').trim(), words });
    }
    at = r3(at + (s.b - s.a));
  }
  const voiceSeconds = at;
  const cleanTranscript: Transcript = { language: transcript.language || 'en', duration: voiceSeconds, text: segments.map((s) => s.text).join(' '), segments };
  const clean = await adoptFile(ws.id, out, `Voice (cleaned) · ${voice.originalName.replace(/\.[^.]+$/, '')}.m4a`, 'audio/mp4', { pieceId, source: voice.source as 'capture' | 'share' | 'upload', transcript: cleanTranscript });
  db.update(schema.media).set({ notes: `${CLEANED} from ${voice.id}` }).where(eq(schema.media.id, clean.id)).run();

  // ---- the edit ----
  const spec: EditSpec = startingSpec(pieceId, []);
  const { width: W, height: H } = EDIT_FORMATS[spec.format];
  const length = r3(voiceSeconds + 1.6);

  // The ayat and hadith I quote, on their cards while I read them.
  const ink = lookOf(draft.notes) === 'ink';
  const inkQuotes = new Map<number, InkUnit['quote']>();
  const overlays: EditOverlay[] = [];
  const sources = [];
  const quoted = kept.map((k, i) => ({ k, i })).filter(({ k }) => k.unit.quote);
  for (let q = 0; q < quoted.length; q++) {
    const { k, i } = quoted[q];
    const checked = await checkQuote(k.unit.quote!, k.unit.text).catch((err) => ({ problem: err instanceof Error ? err.message : String(err) }) as Awaited<ReturnType<typeof checkQuote>>);
    if (checked.problem) {
      notes.push(`${k.unit.quote!.ref}: ${checked.problem}; ${ink ? 'its frame and source are' : 'its card is'} left out`);
      continue;
    }
    sources.push(checked);
    const preset = k.unit.quote!.kind;
    if (ink) {
      inkQuotes.set(i, { citation: checked.citation, ...(preset === 'ayah' && checked.arabic ? { arabic: checked.arabic } : {}) });
      continue;
    }
    const fill: SceneFill =
      preset === 'ayah'
        ? { text: checked.source, sub: checked.citation, items: [], arabic: checked.arabic }
        : { text: k.unit.text, sub: checked.citation, items: [checked.citation.includes('Qudsi') ? 'Allah ﷻ says' : 'The Prophet ﷺ said'] };
    const t = unitTimes[i];
    const start = r3(Math.max(0, t.start - 0.35));
    const next = quoted[q + 1] ? unitTimes[quoted[q + 1].i].start - 0.4 : length;
    // It stays a moment after the quote, but is leaving once I've gone on to my next line.
    const goneOn = unitTimes[i + 1] && !kept[i + 1].unit.quote ? unitTimes[i + 1].start + 0.35 : length;
    const end = r3(Math.min(next, length, goneOn, Math.max(t.end + 1.1, start + sceneSeconds(preset, fill) * 0.65)));
    const spoken: [number, number] = [r3(t.start - start), r3(t.end - start)];
    const scene = libraryScene(preset, { ...fill, spoken }, { W, H, color: spec.captions.highlight }, end - start);
    const { problems: _, ...sceneSpec } = scene;
    overlays.push({ id: newEditId(), type: 'scene', start, end, hidesCaptions: true, ...sceneSpec });
  }

  const clips: EditClip[] = [];
  if (!ink) {
    // Scenery: a new clip every few seconds, cut where a sentence ends (never inside a card, where it's hidden anyway).
    const cuts: number[] = [];
    let last = 0;
    kept.forEach((_, i) => {
      const end = unitTimes[i].end + (unitTimes[i + 1] ? (unitTimes[i + 1].start - unitTimes[i].end) / 2 : 0);
      const inCard = overlays.some((o) => end > o.start && end < o.end);
      if (unitTimes[i + 1] && end - last >= 4 && !inCard) {
        cuts.push(r3(end));
        last = end;
      }
    });
    // A short last shot joins the one before it.
    if (cuts.length && length - cuts[cuts.length - 1] < 3) cuts.pop();
    const bounds = [0, ...cuts, length];
    const wishes = sceneryWishes(draft.notes);
    const list = wishes.length ? wishes : DEFAULT_SCENERY;
    const offset = wishes.length ? 0 : [...pieceId].reduce((h, c) => h + c.charCodeAt(0), 0) % list.length;
    const shots = bounds.slice(1).map((b, i) => ({ start: bounds[i], len: r3(b - bounds[i]), wish: list[(i + offset) % list.length] }));
    const { next, notes: sceneryNotes } = await pickScenery(ws.id, shots.map((s) => s.wish), pieceId);
    notes.push(...sceneryNotes);
    const MOVES: EditClip['motion'][] = ['push-in', 'drift', 'pull-out', 'drift'];
    shots.forEach((shot, i) => {
      // A clip long enough starts somewhere in its middle; one too short is followed by another, never itself again.
      let remaining = shot.len;
      while (remaining > 0.05) {
        const m = next(shot.wish, remaining);
        const dur = (m.durationMs ?? 20000) / 1000;
        const from = dur > remaining + 1 ? r3((((i * 7919 + clips.length * 31 + 13) % 100) / 100) * (dur - remaining - 0.5)) : 0;
        const take = r3(Math.min(remaining, dur - from));
        clips.push({ id: newEditId(), mediaId: m.id, in: from, out: r3(from + take), focusX: 0.5, focusY: 0.5, zoom: 1, fit: 'fill', volume: 0, transition: clips.length ? { type: 'fade', duration: 0.8, sound: false } : null, motion: MOVES[clips.length % MOVES.length], filter: null });
        remaining = r3(remaining - take);
      }
    });
  } else {
    // The sheet that writes my words: one picture as long as the video. Silent here; the voice is the narration.
    const inkUnits: InkUnit[] = kept.flatMap((_, i) => {
      const seg = segments.find((x) => x.start === unitTimes[i].start);
      return seg?.words?.length ? [{ words: seg.words.map((w) => [w.word.trim(), w.start, w.end] as [string, number, number]), quote: inkQuotes.get(i) }] : [];
    });
    const picture = join(config.tmpDir, `${newId()}.mp4`);
    try {
      await drawInk({ units: inkUnits, duration: length, skip: skippedDrawings(draft.notes) }, picture);
      const m = await adoptFile(ws.id, picture, 'Ink on paper.mp4', 'video/mp4', { pieceId, source: 'generated' });
      clips.push({ id: newEditId(), mediaId: m.id, in: 0, out: length, focusX: 0.5, focusY: 0.5, zoom: 1, fit: 'fill', volume: 0, transition: null, motion: 'none', filter: null });
    } catch (err) {
      await rm(picture, { force: true });
      throw err;
    }
  }

  spec.clips = clips;
  spec.overlays = overlays;
  spec.captions = { ...spec.captions, enabled: !ink };
  spec.audio = { ...spec.audio, voiceover: { mediaId: clean.id, volume: 1 }, voiceVolume: 1, enhanceVoice: false, normalize: true, sfx: [], autoSfx: false, denoise: false };
  if (!ws.editTemplate) spec.captions = { ...spec.captions, preset: 'subtitle', color: '#F3EAD3', highlight: '#D4AF37', maxWords: 6, uppercase: false, position: 0.7, size: 1.3 };

  const edit = findEditForPiece(pieceId) ?? createEdit(pieceId, 'claude');
  const { version } = saveEditVersion(edit.id, { author: 'claude', message: `Made from the voice recording (${Math.round(voiceSeconds)} s, ${kept.length} lines${dropped > 0 && takes.length ? `, ${dropped} words of retakes cut` : ''})`, spec });

  // The sources to check go in the Notes, once.
  if (branch && sources.length) {
    const next = withSources(draft.notes, sources);
    if (next !== draft.notes) updateWorking(branch.id, { ...draft, notes: next }, 'claude');
  }

  let renderQueued = false;
  if (ink) {
    // Nothing is left to draw: the picture and the voice together are the video.
    const whole = join(config.tmpDir, `${newId()}.mp4`);
    try {
      await joinVoice(requireBinary('ffmpeg'), mediaPath(getMedia(clips[0].mediaId)), mediaPath(clean), whole);
      await saveFinished(getPiece(pieceId), whole, { editId: edit.id, versionId: version.id, versionNumber: version.number }, `v${version.number}`);
    } finally {
      await rm(whole, { force: true });
    }
  } else if (opts.render !== false) {
    try {
      queueRender(edit.id, 'claude');
      renderQueued = true;
    } catch (err) {
      notes.push(`Not rendered: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  emit({ type: 'changed', entity: 'pieces', workspaceId: ws.id, id: pieceId });
  return { editId: edit.id, version: version.number, seconds: length, notes, renderQueued, finished: ink };
}

/**
 * A voice recording just transcribed: on an Islamic page's card, its video is made (a job, so it waits behind
 * Whisper and renders). Not for the cleaned voice this makes, which arrives transcribed.
 */
export function onVoiceTranscribed(m: MediaRow) {
  if (m.kind !== 'audio' || !m.pieceId || m.assetType || !['capture', 'share', 'upload'].includes(m.source) || m.notes.startsWith(CLEANED)) return;
  if (getWorkspace(m.workspaceId).kind !== 'islamic') return;
  enqueue('islamic.make', { pieceId: m.pieceId }, { maxAttempts: 1 });
}

/**
 * The card's video made ready: a Kdenlive project to finish and export (the card waits in Editing), or, where
 * Kdenlive isn't installed or the project can't be written, rendered by the app.
 */
export async function makeForEditing(pieceId: string): Promise<MadeVideo & { project: string | null }> {
  if (!kdenliveCommand()) return { ...(await makeFromVoice(pieceId)), project: null };
  const made = await makeFromVoice(pieceId, { render: false });
  try {
    const project = await exportProject(pieceId, made);
    // An ink video is finished and in Review already; the project is there if I want to change something.
    if (made.finished) return { ...made, project };
    db.update(schema.pieces).set({ stage: 'edit' }).where(eq(schema.pieces.id, pieceId)).run();
    emit({ type: 'changed', entity: 'pieces', workspaceId: getPiece(pieceId).workspaceId, id: pieceId });
    return { ...made, project };
  } catch (err) {
    console.error('[kdenlive] could not write the project', err);
    if (made.finished) return { ...made, project: null };
    queueRender(made.editId, 'claude');
    return { ...made, renderQueued: true, notes: [...made.notes, `No Kdenlive project (${err instanceof Error ? err.message : String(err)}), so the app renders it`], project: null };
  }
}

export async function makeVoiceJob({ pieceId }: { pieceId: string }) {
  const made = await makeForEditing(pieceId);
  const piece = getPiece(pieceId);
  const ready = made.finished ? `“${piece.title}” is ready to watch` : made.project ? `“${piece.title}” is ready to open in Kdenlive` : `Made “${piece.title}” from the voice`;
  emit({ type: 'job', jobType: 'islamic.make', status: 'done', workspaceId: piece.workspaceId, message: `${ready}${made.notes.length ? `: ${made.notes.join('; ')}` : ''}` });
}

export function onMakeVoiceFailed({ pieceId }: { pieceId: string }, message: string) {
  const piece = db.select().from(schema.pieces).where(eq(schema.pieces.id, pieceId)).get();
  if (!piece) return;
  // Back where it waited, so it isn't left in Making.
  db.update(schema.pieces).set({ stage: 'film' }).where(eq(schema.pieces.id, pieceId)).run();
  emit({ type: 'changed', entity: 'pieces', workspaceId: piece.workspaceId, id: pieceId });
  emit({ type: 'job', jobType: 'islamic.make', status: 'error', workspaceId: piece.workspaceId, message: `“${piece.title}” wasn’t made: ${message}` });
}
