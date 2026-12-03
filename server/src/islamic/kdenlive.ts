// The parts of a "scenery" video, for finishing it in Kdenlive on the laptop (`cs gr kdenlive`): the voice, the places,
// a see-through moving card for each ayah and hadith, and the other words as captions that can be changed there. Each
// is its own file in work/kdenlive/, and parts.json says when it plays.
import { createWriteStream, existsSync, readFileSync } from 'node:fs';
import { copyFile, link, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { KdenliveItem, KdenliveParts } from '../../../shared/kdenlive.ts';
import type { Version } from '../../../shared/types.ts';
import { probe } from '../engine/media.ts';
import { requireBinary, run } from '../lib/proc.ts';
import { HttpError, newId } from '../lib/util.ts';
import { saveVersion } from '../services/versions.ts';
import { clearApproval, endPlan, getVideo, videoDir } from '../services/videos.ts';
import { drawPicture, joinVoice, LOUDNESS, type Unit } from './picture.ts';
import { fadesOf, HALF_FADE, type Shot } from './scenery.ts';

const fr = (t: number) => Math.round(t * 30);
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const partsDir = (videoId: string) => join(videoDir(getVideo(videoId)), 'work', 'kdenlive');

const assTime = (t: number) => new Date(Math.max(0, Math.round(t * 1000))).toISOString().slice(12, 22);

/** The words no card shows, in the same phrases as the drawn look (looks/scenery.js), each lighting up as it's said. */
export function captions(units: Unit[], duration: number) {
  const centi = (t: number) => Math.round(t * 100);
  const all: { words: Unit['words']; card: boolean }[] = [];
  for (const u of units) {
    if (u.quote) {
      all.push({ words: u.words, card: true });
      continue;
    }
    let line: Unit['words'] = [];
    const flush = () => {
      const size = Math.ceil(line.length / Math.ceil(line.length / 4));
      for (let i = 0; i < line.length; i += size) all.push({ words: line.slice(i, i + size), card: false });
      line = [];
    };
    for (const w of u.words) {
      line.push(w);
      if (/[.?!,;:…]["”’']?$/.test(w[0])) flush();
    }
    if (line.length) flush();
  }
  const lines = all.flatMap(({ words, card }, i) => {
    if (card) return [];
    const text = words.map((w, j) => `{\\k${Math.max(0, centi(words[j + 1]?.[1] ?? w[2]) - centi(w[1]))}}${w[0].replace(/[{}\n\\]/g, ' ')}`).join(' ');
    // It stays until the next words, never over them (two at once would push each other off their place).
    const next = all[i + 1];
    const end = Math.min(words.at(-1)![2] + 1.2, next ? next.words[0]![1] - (next.card ? 0.1 : 0) : duration);
    return [`Dialogue: 0,${assTime(words[0]![1])},${assTime(end)},Default,,0,0,0,,${text}`];
  });
  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Inter,134,&H00FFFFFF,&H00A8A8A8,&H00101010,&H80000000,-1,0,0,0,100,100,-2,0,1,2,3,5,90,90,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${lines.join('\n')}
`;
}

/** Each shot runs on past its cut into the next, which starts as much earlier, where both clips are long enough. */
export function overlap(shots: KdenliveItem[], half: number[]) {
  const roomy = shots.map((s) => s.len > 4 * HALF_FADE && s.fileLen >= s.len + 2 * HALF_FADE);
  const fade = shots.map((s, i) => (i > 0 && roomy[i] && roomy[i - 1] && shots[i - 1]!.at + shots[i - 1]!.len === s.at ? half[i - 1]! : 0));
  shots.forEach((s, i) => {
    const lead = fade[i]!;
    const tail = fade[i + 1] ?? 0;
    s.len += lead + tail;
    s.in = Math.max(0, Math.min(s.in - lead, s.fileLen - s.len));
    s.at -= lead;
    if (lead) s.fade = lead;
  });
}

export async function makeParts(videoId: string, jobId: string, input: { units: Unit[]; shots: Shot[]; voice: string; duration: number }, signal: AbortSignal) {
  const dir = partsDir(videoId);
  const work = `${dir}.new`;
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });
  const ff = requireBinary('ffmpeg');
  const item = async (file: string, at: number, from: number, len: number): Promise<KdenliveItem> => {
    const fileLen = Math.floor(((await probe(join(work, file))).duration ?? 0) * 30 + 0.01);
    const start = Math.max(0, Math.min(from, fileLen - 1));
    return { file, at, in: start, len: Math.min(len, fileLen - start), fileLen };
  };
  await run(ff, ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', input.voice, '-af', LOUDNESS, '-c:a', 'flac', join(work, 'voice.flac')], { signal });
  const shots: KdenliveItem[] = [];
  for (const s of input.shots) {
    const file = basename(s.clip.file);
    if (!existsSync(join(work, file))) await link(s.clip.file, join(work, file)).catch(() => copyFile(s.clip.file, join(work, file)));
    shots.push(await item(file, fr(s.at), fr(s.from), fr(s.length)));
  }
  overlap(shots, fadesOf(input.shots));
  const cards: KdenliveItem[] = [];
  for (const [i, u] of input.units.entries()) {
    if (!u.quote) continue;
    const start = Math.max(0, u.words[0]![1] - 0.1);
    const next = input.units[i + 1];
    const end = Math.min(u.words.at(-1)![2] + 0.9, next ? next.words[0]![1] : input.duration);
    const name = `card ${cards.length + 1}.mov`;
    const drawn = join(work, 'drawn.mov');
    const words = u.words.map(([w, a, b]): [string, number, number] => [w, r3(a - start), r3(b - start)]);
    await drawPicture('scenery', { units: [{ ...u, words }], duration: r3(end - start), card: true }, join(work, 'page'), drawn, { signal });
    // The same picture, see-through parts and all, in about a tenth of the space (lossless QuickTime Animation).
    await run(ff, ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', drawn, '-an', '-c:v', 'qtrle', '-pix_fmt', 'argb', join(work, name)], { signal });
    await rm(drawn, { force: true });
    cards.push(await item(name, fr(start), 0, fr(end) - fr(start)));
  }
  await rm(join(work, 'page'), { recursive: true, force: true });
  const total = fr(input.duration);
  const parts: KdenliveParts = { title: getVideo(videoId).title, made: jobId, total, voice: await item('voice.flac', 0, 0, total), shots, cards, captions: captions(input.units, input.duration) };
  await writeFile(join(work, 'parts.json'), JSON.stringify(parts));
  await rm(dir, { recursive: true, force: true });
  await rename(work, dir);
}

export const dropParts = (videoId: string) => rm(partsDir(videoId), { recursive: true, force: true });

export function readParts(videoId: string): KdenliveParts {
  const file = join(partsDir(videoId), 'parts.json');
  if (!existsSync(file)) throw new HttpError(409, 'Only a video made with “Look: scenery” opens in Kdenlive: write that line under Notes, then `cs gr make`');
  return JSON.parse(readFileSync(file, 'utf8')) as KdenliveParts;
}

/** One of the files the parts name. */
export function partFile(videoId: string, name: string): string | null {
  const p = readParts(videoId);
  return [p.voice, ...p.shots, ...p.cards].some((i) => i.file === name) ? join(partsDir(videoId), name) : null;
}

/** The video I exported from my editor, as a new version (its voice as loud as any other's). */
export async function saveExport(videoId: string, body: Readable, note: string): Promise<Version> {
  const work = join(videoDir(getVideo(videoId)), 'work');
  await mkdir(work, { recursive: true });
  const id = newId();
  const sent = join(work, `export-${id}`);
  const out = join(work, `export-${id}.mp4`);
  try {
    await pipeline(body, createWriteStream(sent));
    const info = await probe(sent).catch(() => null);
    if (!info?.hasVideo || !info.duration) throw new HttpError(400, 'That isn’t a video');
    if (!info.hasAudio) throw new HttpError(400, 'That video has no sound: export it with the voice');
    if (info.codec !== 'h264') throw new HttpError(400, 'Export it as MP4 (H.264): Instagram and the phone need that');
    await joinVoice(sent, sent, out);
    endPlan(videoId);
    clearApproval(videoId);
    return await saveVersion(videoId, { file: out, note });
  } finally {
    await rm(sent, { force: true });
    await rm(out, { force: true });
  }
}
