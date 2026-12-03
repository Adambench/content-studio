// The places behind my words in the "scenery" look: calm clips with nobody in them, in the page's kit/scenery/. A
// clip's name says what it shows ("night sky stars 2.mp4"), and that's how a script's `Scenery:` wishes find it. Each
// was made ready when it was added (`cs gr scenery add`): upright, 30 fps, without its sound (no music can come in
// with it), and dark enough to read white words on.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { probe } from '../engine/media.ts';
import { requireBinary, run } from '../lib/proc.ts';
import { HttpError } from '../lib/util.ts';
import { pageDir } from '../services/pages.ts';
import { gentleReturn } from './week.ts';

export type Clip = { file: string; name: string; tags: string[]; seconds: number };
export type Shot = { clip: Clip; at: number; from: number; length: number };
/** Half of the longest change from one place into the next, in frames (0.8 s in all). */
export const HALF_FADE = 12;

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
  gradeLater(join(sceneryDir(), `${name}.mp4`));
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
  // Each shot leaves footage to either side of itself, for the change into it and out of it.
  const room = HALF_FADE / 30;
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
      let length = fr(Math.min(end - at, clip.seconds - 0.1 - 2 * room));
      // Nothing under a second and a half is left over.
      if (end - at - length > 0.02 && end - at - length < 1.5) length = fr(Math.max(1, length - 1.5));
      const spare = clip.seconds - 0.1 - 2 * room - length;
      shots.push({ clip, at, from: fr(room + (spare > 0.5 ? spare * ((hash(seed + clip.name + i) % 100) / 100) : 0)), length });
      at = fr(at + length);
    }
  });
  return shots;
}

// ---- one look for every place ----
// So one place follows another without a jump: its colour cast is brought part of the way to the same warm grey, the
// blacks are lifted a little, shadows are cool and light is warm, and what's bright glows softly. The graded copy is
// kept in kit/scenery/.graded/ and made again when the clip, or this grade (its number), changes.
const GRADE = 1;
const WARM_GREY = { u: 126.5, v: 129.5 };

/** The colours of the grade as a 3D table (one quick filter, instead of several slow ones). */
export function gradeCube(size = 33): string {
  const curve: [number, number][] = [[0, 0.02], [0.25, 0.24], [0.75, 0.77], [1, 0.97]];
  const bend = (v: number) => {
    const x = Math.max(0, Math.min(1, v));
    const i = Math.max(1, curve.findIndex(([at]) => at >= x));
    const [a, b] = [curve[i - 1]!, curve[i]!];
    return (a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1])).toFixed(5);
  };
  const rows = [`LUT_3D_SIZE ${size}`];
  for (let b = 0; b < size; b++)
    for (let g = 0; g < size; g++)
      for (let r = 0; r < size; r++) {
        const [x, y, z] = [r / (size - 1), g / (size - 1), b / (size - 1)];
        const light = 0.2126 * x + 0.7152 * y + 0.0722 * z;
        const dark = (1 - light) ** 2;
        const bright = light ** 2;
        rows.push(`${bend(x - 0.025 * dark + 0.035 * bright)} ${bend(y)} ${bend(z + 0.035 * dark - 0.045 * bright)}`);
      }
  return `${rows.join('\n')}\n`;
}

// Without these, FFmpeg's quick way into RGB and back can leave the picture's last columns black.
const EXACT = 'scale=flags=accurate_rnd+full_chroma_int+bicubic';

export async function gradeClip(file: string, signal?: AbortSignal): Promise<string> {
  const dir = join(dirname(file), '.graded', `g${GRADE}`);
  const out = join(dir, basename(file));
  if (existsSync(out) && (await stat(out)).mtimeMs >= (await stat(file)).mtimeMs) return out;
  await mkdir(dir, { recursive: true });
  // Written aside and moved into place, so two clips being graded at once never read half a file.
  const cube = join(dir, 'look.cube');
  const mine = randomUUID();
  await writeFile(`${cube}.${mine}`, gradeCube());
  await rename(`${cube}.${mine}`, cube);
  const ff = requireBinary('ffmpeg');
  const { stdout } = await run(ff, ['-hide_banner', '-nostdin', '-v', 'error', '-i', file, '-vf', 'fps=1,signalstats,metadata=print:file=-', '-f', 'null', '-'], { signal });
  const mean = (key: string) => {
    const all = [...stdout.matchAll(new RegExp(`${key}=([\\d.]+)`, 'g'))].map((m) => Number(m[1]));
    return all.reduce((a, b) => a + b, 0) / Math.max(1, all.length);
  };
  // Part of the way only: a sunset stays orange and the night blue.
  const shift = (target: number, at: number) => Math.max(-9, Math.min(9, (target - (at || target)) * 0.35)).toFixed(2);
  const graph = [
    `[0:v:0]lutyuv=u='val+(${shift(WARM_GREY.u, mean('UAVG'))})':v='val+(${shift(WARM_GREY.v, mean('VAVG'))})',${EXACT},format=gbrp,lut3d=file='${cube}',${EXACT},format=yuv420p,split[sharp][b]`,
    // The glow: what's bright, blurred small and wide, screened back over the picture's light only.
    `[b]scale=270:480,lutyuv=y='clip((val-110)*1.5,0,255)',gblur=sigma=7,scale=1080:1920:flags=bilinear[glow]`,
    `[sharp][glow]blend=c0_mode=screen:c0_opacity=0.3:c1_opacity=0:c2_opacity=0,format=yuv420p[out]`,
  ].join(';');
  const part = `${out}.${mine}.part`;
  try {
    await run(ff, ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', file, '-filter_complex', graph, '-map', '[out]', '-an', '-map_metadata', '-1', '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-g', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-f', 'mp4', part], { signal });
    await rename(part, out);
  } finally {
    await rm(part, { force: true });
  }
  return out;
}

// Grading takes a minute or two a clip, so it's done ahead, one clip at a time, and a video rarely waits for it.
let ahead: Promise<unknown> = Promise.resolve();
export function gradeLater(file: string) {
  ahead = ahead.then(() => gradeClip(file)).catch((err: unknown) => console.error('[scenery]', err));
}

/** Every clip that has no graded copy yet (the server asks when it starts). */
export async function gradeLibrary() {
  const clips = await listScenery();
  // A restart in the middle of grading leaves half a file behind; nothing is being graded yet.
  const dir = join(sceneryDir(), '.graded', `g${GRADE}`);
  for (const f of existsSync(dir) ? await readdir(dir) : []) if (!f.endsWith('.mp4') && f !== 'look.cube') await rm(join(dir, f), { force: true });
  for (const c of clips) gradeLater(c.file);
}

/** The shots with each place's graded copy in its place. */
export async function gradeShots(shots: Shot[], signal?: AbortSignal): Promise<Shot[]> {
  const done = new Map<string, string>();
  for (const s of shots) if (!done.has(s.clip.file)) done.set(s.clip.file, await gradeClip(s.clip.file, signal));
  return shots.map((s) => ({ ...s, clip: { ...s.clip, file: done.get(s.clip.file)! } }));
}

// ---- soft changes ----
/** How far each change reaches to either side of where it falls, in frames: less beside a very short shot. */
export const fadesOf = (shots: { length: number }[]) =>
  shots.slice(1).map((s, i) => Math.max(1, Math.min(HALF_FADE, Math.floor((Math.min(s.length, shots[i]!.length) * 30) / 3))));

/** The shots one into the other, as one video without sound: each change is centred where the shot would have cut. */
export async function makeBed(shots: Shot[], out: string, signal?: AbortSignal) {
  const half = fadesOf(shots);
  const frames = shots.map((s, i) => ({ at: Math.round(s.at * 30), len: Math.round(s.length * 30), lead: i ? half[i - 1]! : 0, tail: half[i] ?? 0 }));
  const total = frames.at(-1)!.at + frames.at(-1)!.len;
  const sec = (n: number) => (n / 30).toFixed(6);
  const graph = [
    // The last frame is held for a moment, so a shot never comes up a frame short.
    ...frames.map((f, i) => `[${i}:v:0]fps=30,tpad=stop_mode=clone:stop_duration=2,trim=end_frame=${f.lead + f.len + f.tail},setpts=PTS-STARTPTS,setsar=1,settb=1/30[v${i}]`),
    ...frames.slice(1).map((f, i) => `[${i ? `x${i}` : 'v0'}][v${i + 1}]xfade=transition=fade:duration=${sec(2 * f.lead)}:offset=${sec(f.at - f.lead)}[x${i + 1}]`),
    `[${frames.length > 1 ? `x${frames.length - 1}` : 'v0'}]tpad=stop_mode=clone:stop_duration=1,trim=end_frame=${total}[out]`,
  ].join(';');
  const inputs = shots.flatMap((s, i) => ['-ss', Math.max(0, s.from - frames[i]!.lead / 30).toFixed(3), '-i', s.clip.file]);
  await run(requireBinary('ffmpeg'), ['-hide_banner', '-nostdin', '-y', '-v', 'error', ...inputs, '-filter_complex', graph, '-map', '[out]', '-an', '-c:v', 'libx264', '-crf', '15', '-g', '15', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { signal });
}
