// The places behind my words in the "scenery" look: calm clips with nobody in them, in the page's kit/scenery/. A
// clip's name says what it shows ("night sky stars 2.mp4"), and that's how a script's `Scenery:` wishes find it. Each
// was made ready when it was added (`cs gr scenery add`): upright, 30 fps, without its sound (no music can come in
// with it), and dark enough to read white words on.
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { probe } from '../engine/media.ts';
import { requireBinary, run } from '../lib/proc.ts';
import { HttpError } from '../lib/util.ts';
import { pageDir } from '../services/pages.ts';
import { gentleReturn } from './week.ts';

export type Clip = { file: string; name: string; tags: string[]; seconds: number };
export type Shot = { clip: Clip; at: number; from: number; length: number };

export const sceneryDir = () => join(pageDir(gentleReturn()), 'kit', 'scenery');
const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2);

export async function listScenery(): Promise<Clip[]> {
  if (!existsSync(sceneryDir())) return [];
  const files = (await readdir(sceneryDir())).filter((f) => f.endsWith('.mp4')).sort();
  const clips = await Promise.all(
    files.map(async (f) => ({ file: join(sceneryDir(), f), name: f.replace(/\.mp4$/, ''), tags: words(f.replace(/\.mp4$/, '')), seconds: (await probe(join(sceneryDir(), f)).catch(() => null))?.duration ?? 0 })),
  );
  return clips.filter((c) => c.seconds >= 2);
}

const TONEMAP = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,';

/** The longest run of seconds that aren't nearly black, [from, to) in seconds, read from each second's brightness. */
export function brightStretch(light: number[]): [number, number] {
  const floor = Math.max(4, (light.reduce((a, b) => a + b, 0) / Math.max(1, light.length)) * 0.4);
  let best: [number, number] = [0, 0];
  let from = 0;
  for (let i = 0; i <= light.length; i++) {
    if (i < light.length && light[i]! >= floor) continue;
    if (i - from > best[1] - best[0]) best = [from, i];
    from = i + 1;
  }
  return best;
}

/** A clip into the library under what it shows; returns its name there. */
export async function addScenery(src: string, tags: string): Promise<string> {
  const base = tags.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!words(base).length) throw new HttpError(400, 'Say what the clip shows, in a few words: "night sky stars"');
  const info = await probe(src).catch(() => null);
  if (!info?.hasVideo || !info.duration || info.duration < 2) throw new HttpError(400, 'That isn’t a video of at least 2 seconds');
  // At most 40 s of it, from its middle. A short one is slowed down (half speed at most).
  const take = Math.min(40, info.duration);
  const ff = requireBinary('ffmpeg');
  const input = (from: number, length: number) => ['-hide_banner', '-nostdin', '-y', '-ss', String((info.duration! - take) / 2 + from), '-t', String(length), '-i', src];
  const shape = `${info.hdr ? TONEMAP : ''}scale=1080:1920:force_original_aspect_ratio=increase:flags=lanczos,crop=1080:1920,setsar=1,format=yuv420p`;
  // How bright it is, on average; brighter than a dim picture is brought down to one.
  const { stdout } = await run(ff, [...input(0, take), '-vf', `fps=1,${shape},signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-`, '-f', 'null', '-']);
  const light = [...stdout.matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]) - 16);
  // Only its longest stretch with something to see: a sunrise starts black.
  const average = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const [from, to] = brightStretch(light);
  const all = to - from >= light.length || to - from < 4;
  const start = all ? 0 : from;
  const length = all ? take : Math.min(take - from, to - from);
  const mean = average(all ? light : light.slice(from, to));
  const slow = Math.max(1, Math.min(2, 12 / length));
  const k = Math.min(1, 62 / Math.max(1, mean)).toFixed(3);
  await mkdir(sceneryDir(), { recursive: true });
  let name = base;
  for (let i = 2; existsSync(join(sceneryDir(), `${name}.mp4`)); i++) name = `${base} ${i}`;
  const part = join(sceneryDir(), `.${name}.part`);
  // Darker towards the top and the bottom, where Instagram's own writing goes (one still mask, laid on every frame).
  const mask = `nullsrc=s=1080x1920:r=30:d=0.03,format=yuv420p,geq=lum='255*(1-0.5*pow(abs(Y/H-0.45)/0.55,2))':cb=128:cr=128,loop=-1:1:0[mask]`;
  const picture = [shape, `lutyuv=y='16+(val-16)*${k}'`, 'eq=saturation=0.88', ...(slow > 1 ? [`setpts=${slow.toFixed(3)}*PTS`, 'framerate=fps=30'] : ['fps=30']), 'format=yuv420p'].join(',');
  const graph = `${mask};[0:v:0]${picture}[v];[v][mask]blend=c0_mode=multiply:c1_mode=normal:c2_mode=normal:shortest=1[out]`;
  try {
    await run(ff, [...input(start, length), '-filter_complex', graph, '-map', '[out]', '-an', '-map_metadata', '-1', '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-g', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-f', 'mp4', part]);
    await rename(part, join(sceneryDir(), `${name}.mp4`));
  } finally {
    await rm(part, { force: true });
  }
  return name;
}

/** "Scenery: night sky, desert, ocean" in the notes: what plays behind, in that order. */
export function sceneryWishes(notes: string): string[] {
  const m = /^\s*scenery\s*:\s*(.+)$/im.exec(notes);
  return m ? m[1]!.split(/[,;·]/).map((s) => s.trim()).filter((s) => words(s).length) : [];
}

/** A number from a text, always the same for the same one. */
const hash = (s: string) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
};
const fr = (t: number) => Math.round(t * 30) / 30;

/**
 * Which place plays when: a new one where a line ends, every 4 seconds at the soonest. Each answers its wish (or any
 * line's own words, "night", "rain"), the ones not used yet first; the same video always gets the same ones.
 */
export function planShots(clips: Clip[], lines: { words: [string, number, number][] }[], duration: number, wishes: string[], seed: string): Shot[] {
  if (!clips.length) throw new Error('There are no scenery clips yet: `cs gr scenery add <file> "<what it shows>"`');
  const bounds = [0];
  lines.forEach((l, i) => {
    const next = lines[i + 1];
    if (!next) return;
    const cut = fr((l.words.at(-1)![2] + next.words[0]![1]) / 2);
    if (cut - bounds.at(-1)! >= 4 && duration - cut >= 3) bounds.push(cut);
  });
  bounds.push(fr(duration));
  const used = new Map<string, number>();
  let last = '';
  const pick = (want: string[], seconds: number) => {
    const score = (c: Clip) => want.filter((w) => c.tags.some((t) => t === w || `${t}s` === w || `${w}s` === t)).length;
    // A wish comes first (all its words, then some); my own words only choose between places not shown yet.
    const misses = (c: Clip) => (!wishes.length || score(c) === want.length ? 0 : score(c) ? 1 : 2);
    const rank = (c: Clip): number[] => [c.file === last ? 1 : 0, misses(c), used.get(c.file) ?? 0, -score(c), c.seconds >= seconds ? 0 : 1, hash(seed + c.name)];
    const best = clips.map((c) => ({ c, r: rank(c) })).sort((a, b) => a.r.map((x, i) => x - b.r[i]!).find((d) => d !== 0) ?? 0)[0]!.c;
    used.set(best.file, (used.get(best.file) ?? 0) + 1);
    last = best.file;
    return best;
  };
  const shots: Shot[] = [];
  bounds.slice(1).forEach((end, i) => {
    let at = bounds[i]!;
    const said = lines.filter((l) => l.words[0]![1] < end && l.words.at(-1)![2] > at).flatMap((l) => l.words.flatMap((w) => words(w[0])));
    const want = wishes.length ? words(wishes[i % wishes.length]!) : said;
    // One too short is followed by another.
    while (end - at > 0.02) {
      const clip = pick(want, end - at);
      let length = fr(Math.min(end - at, clip.seconds - 0.1));
      // Nothing under a second and a half is left over.
      if (end - at - length > 0.02 && end - at - length < 1.5) length = fr(Math.max(1, length - 1.5));
      const spare = clip.seconds - 0.1 - length;
      shots.push({ clip, at, from: fr(spare > 0.5 ? spare * ((hash(seed + clip.name + i) % 100) / 100) : 0), length });
      at = fr(at + length);
    }
  });
  return shots;
}

/** The shots one after the other, as one video without sound. */
export async function makeBed(shots: Shot[], out: string, signal?: AbortSignal) {
  const graph = [
    // The last frame is held for a moment, so a shot never comes up a frame short.
    ...shots.map((s, i) => `[${i}:v:0]fps=30,tpad=stop_mode=clone:stop_duration=1,trim=end_frame=${Math.round(s.length * 30)},setpts=PTS-STARTPTS,setsar=1[v${i}]`),
    `${shots.map((_, i) => `[v${i}]`).join('')}concat=n=${shots.length}:v=1[out]`,
  ].join(';');
  await run(requireBinary('ffmpeg'), ['-hide_banner', '-nostdin', '-y', '-v', 'error', ...shots.flatMap((s) => ['-ss', String(s.from), '-i', s.clip.file]), '-filter_complex', graph, '-map', '[out]', '-an', '-c:v', 'libx264', '-crf', '15', '-g', '15', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { signal });
}
