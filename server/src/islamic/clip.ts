// One clip of a lecture, rendered on this machine from its card: the words in script.md found again in what was heard,
// cut at their edges; only the voice kept (no music or instrument can get through); the picture either the lecture's
// own, framed upright on the speaker, or my scenery. One small look by Claude at the frames first: a woman or an
// instrument on screen and the footage isn't used.

import { existsSync } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { Job } from '../../../shared/types.ts';
import { config } from '../config.ts';
import { ask } from '../engine/claude.ts';
import { enqueue, listJobs } from '../jobs/queue.ts';
import { cancelJob, type JobContext } from '../jobs/runner.ts';
import { requireBinary, run } from '../lib/proc.ts';
import { errorText, HttpError } from '../lib/util.ts';
import { saveVersion } from '../services/versions.ts';
import { addThread } from '../services/thread.ts';
import { clearApproval, endPlan, getVideo, readScript, videoDir } from '../services/videos.ts';
import { alignWords, clipNotes, cutAround, framing, safeArabic, sentencesOf, xExpr, type ClipNotes, type Sample, type Word } from './clip-text.ts';
import { lectureDir } from './lecture.ts';
import { drawPicture, joinVoice, type Unit } from './picture.ts';
import { lookupAyat } from './quran.ts';
import { gradeShots, listScenery, makeBed, planShots, sceneryWishes } from './scenery.ts';
import { isGentleReturn, splitScript } from './voice-video.ts';

/** How long the "watch the full lecture" ending holds. */
const END = 2.8;

export const isClip = (videoId: string) => isGentleReturn(videoId) && !!clipNotes(splitScript(readScript(videoId)).notes);

const active = (videoId: string) => listJobs({ videoId, active: true }).filter((j) => j.kind === 'clip');

/** Make it from the card as it is now. One already being made stops. */
export function queueClip(videoId: string): Job {
  if (!isClip(videoId)) throw new HttpError(409, 'This card isn’t a clip of a lecture');
  const old = active(videoId);
  endPlan(videoId);
  clearApproval(videoId);
  const job = enqueue('clip', { videoId });
  for (const j of old) cancelJob(j.id);
  return job;
}

export async function makeClip(ctx: JobContext) {
  const videoId = ctx.videoId!;
  try {
    await make(ctx, videoId);
  } catch (err) {
    if (!ctx.signal.aborted) addThread(videoId, 'error', `I couldn’t make the clip: ${errorText(err)}`, {}, ctx.job.id);
    else if (errorText(ctx.signal.reason) === 'Cancelled' && !active(videoId).some((j) => j.id !== ctx.job.id)) addThread(videoId, 'sys', 'Stopped', {}, ctx.job.id);
    throw err;
  }
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const ffmpeg = (args: string[], signal: AbortSignal) => run(requireBinary('ffmpeg'), ['-hide_banner', '-nostdin', '-y', '-v', 'error', ...args], { signal });
const audioPython = () => join(config.toolsDir, 'audio/bin/python');
const script = (name: string) => join(config.repoRoot, 'server/scripts', name);

/** Only the voice, cleaned of rumble: whatever else was in the sound is taken out. */
async function voiceOnly(source: string, start: number, seconds: number, work: string, ctx: JobContext): Promise<string> {
  if (!existsSync(audioPython())) throw new Error('The voice separation isn’t installed on this machine (scripts/setup-server.sh installs it), and a clip is never made with the sound as it is');
  const raw = join(work, 'raw.wav');
  const only = join(work, 'vocals.wav');
  const out = join(work, 'voice.flac');
  await ffmpeg(['-ss', String(r3(start)), '-t', String(r3(seconds)), '-i', source, '-map', '0:a:0', '-ac', '2', '-ar', '44100', '-c:a', 'pcm_s16le', raw], ctx.signal);
  const { stdout } = await run(audioPython(), [script('vocals.py'), raw, only], { signal: ctx.signal });
  ctx.log(`Kept the voice only: ${stdout.trim()}`);
  await ffmpeg(['-i', only, '-af', `highpass=f=60,afade=t=in:d=0.03,afade=t=out:st=${r3(Math.max(0, seconds - 0.12))}:d=0.12`, '-ar', '48000', '-c:a', 'flac', out], ctx.signal);
  await rm(raw, { force: true });
  await rm(only, { force: true });
  return out;
}

const seen = z.object({
  woman: z.boolean().describe('A woman or girl is visible in any frame, even partly, on a screen or in a photo'),
  instrument: z.boolean().describe('A musical instrument is visible'),
  other: z.string().describe('Anything else on screen that should not be on an Islamic page (other people, adverts, another brand), in a few words; empty when there is nothing'),
});

/** The lecture's own picture, upright on the speaker, as the bed the captions go on; or why it can't be used. */
async function footage(source: string, start: number, seconds: number, duration: number, work: string, ctx: JobContext): Promise<{ bed: string; remark: string } | { refused: string }> {
  const cut = join(work, 'cut.mp4');
  await ffmpeg(['-ss', String(r3(start)), '-t', String(r3(seconds)), '-i', source, '-map', '0:v:0', '-an', '-r', '30', '-c:v', 'libx264', '-crf', '14', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', cut], ctx.signal);
  const out = join(work, 'faces.json');
  const sheet = join(work, 'sheet.jpg');
  await run(audioPython(), [script('faces.py'), cut, '--model', join(config.toolsDir, 'yunet.onnx'), '--out', out, '--sheet', sheet], { signal: ctx.signal });
  const found = JSON.parse(await readFile(out, 'utf8')) as { width: number; height: number; samples: Sample[] };

  ctx.progress(0.35, 'Checking the pictures');
  const look = await ctx
    .step(`look ${r3(start)} ${r3(seconds)}`, () =>
      ask({ task: 'review', now: true, schema: seen, images: [{ path: sheet }], system: 'You check frames of a lecture before a clip of it is posted on an Islamic page that never shows women or musical instruments. Answer only about what is visible.', prompt: 'These are frames from the clip, in order.', videoId: ctx.videoId, jobId: ctx.job.id, signal: ctx.signal }),
    )
    .catch((err) => {
      if (ctx.signal.aborted) throw err;
      ctx.log(errorText(err));
      return null;
    });
  if (!look) return { refused: 'I couldn’t check the pictures, so the lecture’s footage isn’t used' };
  if (look.woman || look.instrument) return { refused: `The footage shows ${look.woman ? 'a woman' : 'an instrument'}, so it isn’t used` };

  const shots = framing(found.samples, found.width, found.height, seconds);
  const graph = [
    ...shots.map((s, i) => `[0:v]trim=start=${r3(s.from)}:end=${r3(s.to)},setpts=PTS-STARTPTS,crop=${s.w}:${s.h}:'${xExpr(s)}':${s.y},scale=1080:1920:flags=lanczos,setsar=1[v${i}]`),
    // The last frame holds under the ending.
    `${shots.map((_, i) => `[v${i}]`).join('')}concat=n=${shots.length}:v=1:a=0,unsharp=5:5:0.45,tpad=stop_mode=clone:stop_duration=${r3(duration - seconds + 1)},format=yuv420p[out]`,
  ].join(';');
  const bed = join(work, 'bed.mp4');
  await ffmpeg(['-i', cut, '-filter_complex', graph, '-map', '[out]', '-t', String(r3(duration)), '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-g', '30', '-movflags', '+faststart', bed], ctx.signal);
  await rm(cut, { force: true });
  return { bed, remark: look.other.trim() ? `Look before you approve: ${look.other.trim()}` : '' };
}

/** "(Surat Al-Baqarah 255)", the name from the app's copy of the Qur'an. */
async function references(notes: ClipNotes, start: number, endAt: number) {
  const out: { text: string; from: number; to: number }[] = [];
  for (const a of notes.ayat) {
    const p = await lookupAyat(a.ref).catch(() => null);
    if (!p) continue;
    const from = Math.max(0, a.start - start);
    const to = Math.min(endAt, a.end - start);
    if (to - from > 0.5) out.push({ text: `(Surat ${p.name} ${p.from}${p.to > p.from ? `-${p.to}` : ''})`, from: r3(from), to: r3(to) });
  }
  return out;
}

async function make(ctx: JobContext, videoId: string) {
  const video = getVideo(videoId);
  const { script: said, notes: text } = splitScript(readScript(videoId));
  const notes = clipNotes(text)!;
  const dir = lectureDir(notes.source);
  const source = join(dir, 'source.mp4');
  if (!existsSync(source) || !existsSync(join(dir, 'words.json'))) throw new Error('The lecture isn’t on the server any more: paste its link again');
  const words = JSON.parse(await readFile(join(dir, 'words.json'), 'utf8')) as Word[];
  const work = join(videoDir(video), 'work', 'clip');
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });

  // My words, found around where the clip was picked from.
  const offset = Math.max(0, words.findIndex((w) => w.start >= notes.start - 60));
  let last = offset;
  while (last < words.length && words[last]!.start <= notes.end + 60) last++;
  const found = alignWords(said.replace(/^[ \t]*>[ \t]*(\[[^\]]*\])?/gm, ''), words.slice(offset, last));
  if (!found) throw new Error('The words in the script aren’t what is said at that place in the lecture (the Cut line in the notes). Keep the speaker’s words: only fix spellings, or delete lines at the start or the end');
  const { start, end } = cutAround(words, offset + found.first, offset + found.last);
  const seconds = Math.round((end - start) * 30) / 30;
  const duration = Math.round((seconds + END) * 30) / 30;
  const ayat = await Promise.all(notes.ayat.map((a) => lookupAyat(a.ref).then((p) => p.arabic, () => '')));
  const timed: Word[] = safeArabic(found.words, ayat).map(([word, a, b]) => ({ word, start: r3(Math.max(0, a - start)), end: r3(Math.min(seconds, b - start)) }));
  const units: Unit[] = sentencesOf(timed).map((s) => ({ words: timed.slice(s.from, s.to + 1).map((w) => [w.word, w.start, w.end]) }));

  ctx.progress(0.08, 'Keeping the voice only');
  const voice = await voiceOnly(source, start, seconds, work, ctx);

  ctx.progress(0.25, 'Framing');
  const remarks: string[] = [];
  let bed: { file: string; cuts: number[] } | null = null;
  if (notes.look === 'footage') {
    const made = await footage(source, start, seconds, duration, work, ctx);
    if ('refused' in made) remarks.push(`${made.refused}: your scenery plays instead.`);
    else {
      bed = { file: made.bed, cuts: [] };
      if (made.remark) remarks.push(made.remark);
    }
  }
  if (!bed) {
    const shots = await gradeShots(planShots(await listScenery(), units, duration, sceneryWishes(text), videoId), ctx.signal);
    const file = join(work, 'bed.mp4');
    await makeBed(shots, file, ctx.signal);
    bed = { file, cuts: shots.map((s) => s.at) };
  }

  ctx.progress(0.45, 'Drawing');
  const extra = { speaker: notes.speaker, channel: notes.channel, lecture: notes.lecture, endAt: seconds, refs: await references(notes, start, seconds) };
  const picture = join(work, 'picture.mp4');
  await drawPicture('lecture', { units, duration: r3(duration), bed, extra }, join(work, 'look'), picture, {
    signal: ctx.signal,
    onProgress: (f, stage) => ctx.progress(0.45 + 0.5 * f, stage === 'Waiting for the GPU' ? stage : 'Drawing'),
  });
  const out = join(work, 'video.mp4');
  await joinVoice(picture, voice, out, ctx.signal);
  await saveVersion(videoId, { file: out, note: `Clip of the lecture, ${Math.round(duration)} s` }, ctx.job.id);
  await rm(work, { recursive: true, force: true });
  if (remarks.length) addThread(videoId, 'claude', remarks.join('\n'), {}, ctx.job.id);
}
