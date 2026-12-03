// Gentle Return's videos, made from my voice on this machine with no model call but Whisper: the recording is written
// down, each line of the script found in it (takes.ts), the voice cleaned and cut, every ayah and hadith checked
// against the app's copies (script.ts), and the picture drawn (picture.ts): ink on paper, or my words over real places. The result is a version like any other.
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Input, Job } from '../../../shared/types.ts';
import { config } from '../config.ts';
import { enqueue, listJobs } from '../jobs/queue.ts';
import { cancelJob, type JobContext } from '../jobs/runner.ts';
import { requireBinary, run } from '../lib/proc.ts';
import { errorText, HttpError } from '../lib/util.ts';
import { inputPath, listInputs } from '../services/inputs.ts';
import { getPage } from '../services/pages.ts';
import { addThread } from '../services/thread.ts';
import { saveVersion } from '../services/versions.ts';
import { clearApproval, endPlan, getVideo, readScript, videoDir, writeScript } from '../services/videos.ts';
import { dropParts, makeParts } from './kdenlive.ts';
import { drawPicture, joinVoice, lookOf, skippedDrawings, type Unit } from './picture.ts';
import { cleanVoice, noiseText } from './room-noise.ts';
import { checkQuote, uncheckedSources, withSources, type CheckedSource } from './script.ts';
import { gradeShots, listScenery, makeBed, planShots, sceneryWishes } from './scenery.ts';
import { planVoice, type Heard, type Stretch } from './takes.ts';

/** The page whose videos are made this way. Its folder's name never changes, whatever I call the page. */
const PAGE_SLUG = 'gentle-return';

export function isGentleReturn(videoId: string): boolean {
  const v = getVideo(videoId);
  return v.kind !== 'page' && getPage(v.pageId).slug === PAGE_SLUG;
}

const NOTES = /^##[ \t]*notes[ \t]*$/im;

/** script.md: what I say, then, under "## Notes", everything else. */
export function splitScript(text: string): { script: string; notes: string } {
  const m = NOTES.exec(text);
  if (!m) return { script: text.trim(), notes: '' };
  return { script: text.slice(0, m.index).trim(), notes: text.slice(m.index + m[0].length).trim() };
}

export const joinScript = (script: string, notes: string) => `${script.trim()}\n${notes.trim() ? `\n## Notes\n\n${notes.trim()}\n` : ''}`;

/** My newest voice recording on the video. */
export function voiceOf(videoId: string): Input | null {
  return listInputs(videoId).filter((i) => i.kind === 'audio' && i.role === 'voice').sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
}

/** A Gentle Return video with my voice on it: the server makes it, not Claude. */
export const madeFromVoice = (videoId: string) => isGentleReturn(videoId) && !!voiceOf(videoId);

const active = (videoId: string) => listJobs({ videoId, active: true }).filter((j) => j.kind === 'voice');

/** Make it from my newest recording. One already being made from an older recording (or script) stops. */
export function queueVoice(videoId: string): Job {
  if (!isGentleReturn(videoId)) throw new HttpError(409, 'Only Gentle Return’s videos are made from a voice recording');
  const voice = voiceOf(videoId);
  if (!voice) throw new HttpError(409, 'There is no voice recording on this video yet');
  if (!splitScript(readScript(videoId)).script) throw new HttpError(409, 'This video has no script yet, so its words can’t be checked');
  const old = active(videoId);
  endPlan(videoId);
  clearApproval(videoId);
  const job = enqueue('voice', { videoId, input: { inputId: voice.id } });
  for (const j of old) cancelJob(j.id);
  return job;
}

/** The sources of its ayat and hadith I haven't ticked yet: Approve waits for them. */
export const sourcesToCheck = (videoId: string) => (isGentleReturn(videoId) ? uncheckedSources(splitScript(readScript(videoId)).notes) : []);

const whisperPython = () => join(config.toolsDir, 'whisper/bin/python');
const whisperModel = () => join(config.toolsDir, 'whisper-small');
export const whisperInstalled = () => existsSync(whisperPython()) && existsSync(join(whisperModel(), 'model.bin'));

/** What I said, word by word with times (Whisper small on the CPU: the words shown are the script's, not its own). */
async function transcribe(voice: string, dir: string, id: string, signal: AbortSignal): Promise<Heard> {
  const out = join(dir, `heard-${id}.json`);
  if (!existsSync(out)) {
    if (!whisperInstalled()) throw new Error('Whisper isn’t installed on this machine (scripts/setup-server.sh installs it)');
    const wav = join(dir, 'heard.wav');
    const part = join(dir, 'heard.part.json');
    await run(requireBinary('ffmpeg'), ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', voice, '-map', '0:a:0', '-af', 'aresample=16000:async=1:first_pts=0', '-ac', '1', '-c:a', 'pcm_s16le', wav], { signal });
    await run(whisperPython(), [join(config.repoRoot, 'server/scripts/transcribe.py'), wav, '--out', part, '--model', whisperModel(), '--language', 'en'], { signal, env: { CUDA_VISIBLE_DEVICES: '', HF_HUB_OFFLINE: '1' } });
    await rename(part, out);
    await rm(wav, { force: true });
  }
  return JSON.parse(await readFile(out, 'utf8')) as Heard;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** The stretches kept, one after the other, each with soft ends. */
async function cutVoice(src: string, stretches: Stretch[], out: string, signal: AbortSignal) {
  const F = 0.012;
  const graph = [
    ...stretches.map((s, i) => `[0:a:0]atrim=start=${s.a}:end=${s.b},asetpts=PTS-STARTPTS,afade=t=in:d=${F},afade=t=out:st=${r3(Math.max(0, s.b - s.a - F))}:d=${F}[s${i}]`),
    `${stretches.map((_, i) => `[s${i}]`).join('')}concat=n=${stretches.length}:v=0:a=1,highpass=f=70,acompressor=threshold=-22dB:ratio=2.5:attack=8:release=180:makeup=2[out]`,
  ].join(';');
  await run(requireBinary('ffmpeg'), ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', src, '-filter_complex', graph, '-map', '[out]', '-ac', '1', '-ar', '48000', '-c:a', 'flac', out], { signal });
}

/** The 'voice' job: my recording to a finished version. */
export async function makeFromVoice(ctx: JobContext) {
  const videoId = ctx.videoId!;
  try {
    await make(ctx, videoId);
  } catch (err) {
    // Stopped by me (a newer recording's own job says nothing); a server restart takes it up again.
    if (!ctx.signal.aborted) addThread(videoId, 'error', `I couldn’t make the video from your voice: ${errorText(err)}`, {}, ctx.job.id);
    else if (errorText(ctx.signal.reason) === 'Cancelled' && !active(videoId).some((j) => j.id !== ctx.job.id)) addThread(videoId, 'sys', 'Stopped', {}, ctx.job.id);
    throw err;
  }
}

async function make(ctx: JobContext, videoId: string) {
  const video = getVideo(videoId);
  const inputId = String(ctx.input.inputId);
  const voice = inputPath(inputId);
  const work = join(videoDir(video), 'work', 'voice');
  await mkdir(work, { recursive: true });

  ctx.progress(0.02, 'Listening to your voice');
  const heard = await transcribe(voice, work, inputId, ctx.signal);
  const { script, notes } = splitScript(readScript(videoId));
  const plan = planVoice(script, heard);

  ctx.progress(0.2, 'Cleaning your voice');
  const quiet = join(work, 'quiet.flac');
  const noise = await cleanVoice(voice, quiet).catch(() => null);
  if (noise) ctx.log(`Cleaned: ${noiseText(noise)}`);
  const cut = join(work, 'voice.flac');
  await cutVoice(noise ? quiet : voice, plan.stretches, cut, ctx.signal);
  await rm(quiet, { force: true });

  // The ayat and hadith I quote, framed with their source while I read them, once checked against the app's copies.
  const said = [...plan.notes];
  const sources: CheckedSource[] = [];
  const units: Unit[] = [];
  for (const line of plan.lines) {
    const unit: Unit = { words: line.words };
    if (line.quote) {
      const checked = await checkQuote(line.quote, line.text).catch((err) => ({ problem: errorText(err) }) as Awaited<ReturnType<typeof checkQuote>>);
      if (checked.problem) said.push(`${line.quote.ref}: ${checked.problem}; its frame and source are left out`);
      else {
        sources.push(checked);
        unit.quote = { citation: checked.citation, ...(line.quote.kind === 'ayah' && checked.arabic ? { arabic: checked.arabic } : {}) };
      }
    }
    units.push(unit);
  }

  ctx.progress(0.25, 'Drawing');
  const look = lookOf(notes);
  const duration = Math.ceil((plan.seconds + 1.6) * 30) / 30;
  const planned = look === 'scenery' ? planShots(await listScenery(), units, duration, sceneryWishes(notes), videoId) : [];
  const shots = await gradeShots(planned, ctx.signal);
  const bed = join(work, 'bed.mp4');
  if (shots.length) await makeBed(shots, bed, ctx.signal);
  const picture = join(work, 'picture.mp4');
  await drawPicture(look, { units, duration: r3(duration), skip: skippedDrawings(notes), ...(shots.length && { bed: { file: bed, cuts: shots.map((s) => s.at) } }) }, join(work, look), picture, {
    signal: ctx.signal,
    onProgress: (f, stage) => ctx.progress(0.25 + (shots.length ? 0.5 : 0.7) * f, stage === 'Waiting for the GPU' ? stage : 'Drawing'),
  });
  if (shots.length) {
    ctx.progress(0.78, 'Making the parts for Kdenlive');
    await makeParts(videoId, ctx.job.id, { units, shots, voice: cut, duration }, ctx.signal);
    await rm(bed, { force: true });
    await rm(join(work, look, 'bed.mp4'), { force: true });
  } else await dropParts(videoId);
  const out = join(work, 'video.mp4');
  await joinVoice(picture, cut, out, ctx.signal);

  // Read again: I may have written in it meanwhile.
  if (sources.length) {
    const now = splitScript(readScript(videoId));
    const next = withSources(now.notes, sources);
    if (next !== now.notes) writeScript(videoId, joinScript(now.script, next));
  }
  await saveVersion(videoId, { file: out, note: `Made from your voice, ${Math.round(plan.seconds)} s` }, ctx.job.id);
  await rm(picture, { force: true });
  await rm(out, { force: true });
  if (said.length) addThread(videoId, 'sys', said.join('\n'), {}, ctx.job.id);
}
