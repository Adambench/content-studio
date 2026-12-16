// The API end to end on a throwaway data folder and studio: pages, videos and their folders, the thread, uploads
// (both kinds), versions, notes and Fix, answers, Approve's guard, the brain files, Claude's guard rails, and who
// may get in. No server is started (Fastify's inject) and no job runs (Claude isn't called).

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const dir = mkdtempSync(join(tmpdir(), 'cs-test-'));
process.env.CONTENT_STUDIO_DATA_DIR = dir;
process.env.CS_STUDIO_DIR = join(dir, 'studio');

const { migrate } = await import('./db/db.ts');
const { ensureStudioFiles } = await import('./services/brain.ts');
const { buildApp } = await import('./http/app.ts');
const { saveVersion } = await import('./services/versions.ts');
const { addThread } = await import('./services/thread.ts');
const { refusal } = await import('./engine/guard.ts');
const { get } = await import('./db/db.ts');
const { planVoice } = await import('./islamic/takes.ts');
const { quotes, withSources } = await import('./islamic/script.ts');
const { lookOf } = await import('./islamic/picture.ts');
const { parseScript, saidTwice } = await import('./islamic/script.ts');
const { brightStretch, fadesOf, gradeClip, planShots, sceneryWishes } = await import('./islamic/scenery.ts');
const { overlap } = await import('./islamic/kdenlive.ts');
const { captions } = await import('./islamic/kdenlive.ts');
const { projectXml } = await import('../../cli/kdenlive.ts');
const { alignWords, clipNotes, framing, safeArabic, sentencesOf, xExpr, youtubeId } = await import('./islamic/clip-text.ts');
const { momentText, usable } = await import('./islamic/lecture.ts');

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App;

before(async () => {
  migrate();
  ensureStudioFiles();
  app = await buildApp();
});
after(async () => {
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

const local = { remoteAddress: '127.0.0.1' };
async function call<T = unknown>(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; json: T }> {
  const res = await app.inject({ method: method as 'GET', url, payload: body as string, headers: { ...(body !== undefined && typeof body === 'object' && !Buffer.isBuffer(body) ? { 'content-type': 'application/json' } : {}), ...headers }, ...local });
  return { status: res.statusCode, json: (res.body ? JSON.parse(res.body) : null) as T };
}

type V = { id: string; folder: string; status: string; reason: string; title: string };
type Detail = { video: V; inputs: { name: string; role: string }[]; versions: { n: number }[]; notes: { id: string; status: string }[]; thread: { id: string; kind: string; text: string }[]; job: { kind: string } | null };

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

test('a video from the inbox: its folder, files, versions, notes, Fix and Approve', async () => {
  const page = await call<{ id: string; slug: string }>('POST', '/api/pages', { name: 'Personal page', color: '#e6b450' });
  assert.equal(page.json.slug, 'personal-page');
  assert.ok(existsSync(join(dir, 'studio/personal-page/CLAUDE.md')));

  // Without a go, nothing runs.
  const made = await call<V>('POST', '/api/videos', { pageId: page.json.id, text: 'Day 12. The first reply came in.', go: false });
  assert.equal(made.json.title, 'Day 12');
  assert.equal(made.json.folder, join(dir, 'studio/personal-page/day-12'));
  assert.ok(existsSync(join(made.json.folder, 'project.md')));
  const id = made.json.id;

  // The laptop's drop (one request), then the phone's resumable upload with an old field name and a chunk out of step.
  const put = await call<{ name: string; role: string }>('PUT', `/api/videos/${id}/inputs?name=take1.mp4&mime=video/mp4`, Buffer.alloc(1000, 1), { 'content-type': 'video/mp4' });
  assert.deepEqual([put.json.name, put.json.role], ['take1.mp4', 'take']);
  await call('PUT', `/api/videos/${id}/inputs?name=take1.mp4&mime=video/mp4`, Buffer.alloc(10, 1), { 'content-type': 'video/mp4' });
  const up = await call<{ id: string }>('POST', '/api/uploads', { pieceId: id, name: 'reply.png', mime: 'image/png', size: 10 });
  assert.equal((await call<Detail>('GET', `/api/videos/${id}`)).json.video.status, 'making');
  await call('PATCH', `/api/uploads/${up.json.id}`, Buffer.alloc(6, 2), { 'upload-offset': '0', 'content-type': 'application/offset+octet-stream' });
  const stale = await call<{ offset: number }>('PATCH', `/api/uploads/${up.json.id}`, Buffer.alloc(6, 2), { 'upload-offset': '0', 'content-type': 'application/offset+octet-stream' });
  assert.deepEqual([stale.status, stale.json.offset], [409, 6]);
  await call('PATCH', `/api/uploads/${up.json.id}`, Buffer.alloc(4, 2), { 'upload-offset': '6', 'content-type': 'application/offset+octet-stream' });
  let detail = (await call<Detail>('GET', `/api/videos/${id}`)).json;
  assert.deepEqual(detail.inputs.map((i) => [i.name, i.role]), [['take1.mp4', 'take'], ['take1-2.mp4', 'take'], ['reply.png', 'proof']]);
  assert.ok(existsSync(join(made.json.folder, 'files/take1-2.mp4')));
  assert.equal(detail.video.reason, '3 files · say go');

  // A note needs a version; Approve needs one too.
  assert.equal((await call('POST', `/api/videos/${id}/notes`, { versionN: 1, at: 1, text: 'Late cut' })).status, 400);
  assert.equal((await call('POST', `/api/videos/${id}/approve`, { n: 1 })).status, 400);

  // A message is in the thread at once and queues Claude (the runner isn't started here).
  const sent = await call<{ kind: string; status: string }>('POST', `/api/videos/${id}/messages`, { text: 'Go, take 3 opens' });
  assert.deepEqual([sent.json.kind, sent.json.status], ['agent', 'queued']);
  detail = (await call<Detail>('GET', `/api/videos/${id}`)).json;
  assert.equal(detail.thread.at(-1)?.text, 'Go, take 3 opens');
  assert.equal(detail.video.status, 'making');
  await call(`POST`, `/api/videos/${id}/stop`, {});
  assert.equal((await call<Detail>('GET', `/api/videos/${id}`)).json.video.status, 'turn');

  if (!hasFfmpeg) return;
  const clip = join(dir, 'clip.mp4');
  spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=108x192:d=1', '-pix_fmt', 'yuv420p', clip]);
  const v1 = await saveVersion(id, { file: clip, note: 'First cut' });
  assert.equal(v1.n, 1);
  assert.ok(existsSync(join(made.json.folder, 'renders/v1.mp4')) && existsSync(join(made.json.folder, 'renders/v1.jpg')));
  assert.equal((await call<V[]>('GET', '/api/videos')).json[0]?.reason, 'v1 ready');

  // Notes collect; Fix sends them all at once; Approve waits until they're done.
  const note = await call<{ id: string; status: string }>('POST', `/api/videos/${id}/notes`, { versionN: 1, at: 0.5, text: 'The cut is late' });
  assert.equal(note.json.status, 'open');
  assert.equal((await call('POST', `/api/videos/${id}/approve`, { n: 1 })).status, 409);
  const fix = await call<{ kind: string }>('POST', `/api/videos/${id}/fix`, {});
  assert.equal(fix.json.kind, 'agent');
  assert.equal((await call<Detail>('GET', `/api/videos/${id}`)).json.notes[0]?.status, 'sent');
  assert.equal((await call('POST', `/api/videos/${id}/fix`, {})).status, 409);
  await call('POST', `/api/videos/${id}/stop`, {});
  // A run that stops leaves its notes open again.
  assert.equal((await call<Detail>('GET', `/api/videos/${id}`)).json.notes[0]?.status, 'open');
  await call('DELETE', `/api/notes/${note.json.id}`);

  // Claude's question, answered once.
  const q = addThread(id, 'question', 'Which cover?', { options: ['A', 'B'], picked: null });
  assert.match((await call<V[]>('GET', '/api/videos')).json[0]!.reason, /^Claude asks: Which cover\?/);
  assert.equal((await call('POST', `/api/videos/${id}/answer`, { itemId: q.id, option: 1 })).status, 200);
  assert.equal((await call('POST', `/api/videos/${id}/answer`, { itemId: q.id, option: 0 })).status, 409);
  await call('POST', `/api/videos/${id}/stop`, {});

  const approved = await call<V>('POST', `/api/videos/${id}/approve`, { n: 1 });
  assert.equal(approved.json.status, 'ready');
  assert.equal((await call<V>('POST', `/api/videos/${id}/posted`, {})).json.status, 'posted');

  // Deleting a video takes its folder with it.
  await call('DELETE', `/api/videos/${id}`);
  assert.equal(existsSync(made.json.folder), false);
});

test('"Add & make": Claude starts once every shared file is in', async () => {
  const page = await call<{ id: string }>('POST', '/api/pages', { name: 'Evening page' });
  const v = await call<V>('POST', '/api/videos', { pageId: page.json.id, title: 'Before you sleep' });
  await call('POST', `/api/videos/${v.json.id}/make-when-uploaded`, { count: 2 });
  await call('PUT', `/api/videos/${v.json.id}/inputs?name=voice.m4a&mime=audio/mp4`, Buffer.alloc(10, 1), { 'content-type': 'audio/mp4' });
  assert.equal((await call<Detail>('GET', `/api/videos/${v.json.id}`)).json.job, null);
  await call('PUT', `/api/videos/${v.json.id}/inputs?name=sky.jpg&mime=image/jpeg`, Buffer.alloc(10, 1), { 'content-type': 'image/jpeg' });
  assert.equal((await call<Detail>('GET', `/api/videos/${v.json.id}`)).json.job?.kind, 'agent');
});

test('Gentle Return: my voice makes the video without Claude, and Approve waits for the sources', async () => {
  const page = await call<{ id: string; slug: string }>('POST', '/api/pages', { name: 'Gentle Return' });
  assert.equal(page.json.slug, 'gentle-return');
  const made = await call<V>('POST', '/api/videos', { pageId: page.json.id, title: 'Two steps', plan: 'film', go: false });
  const id = made.json.id;
  const jobs = () => call<Detail>('GET', `/api/videos/${id}`).then((d) => d.json);
  const send = (name: string) => call('PUT', `/api/videos/${id}/inputs?name=${name}&mime=audio/mp4`, Buffer.from('not sound'), { 'content-type': 'audio/mp4' });

  // Nothing sent: Go doesn't start Claude. A recording with no script: said in the thread, nothing started.
  assert.equal((await call('POST', `/api/videos/${id}/go`, {})).status, 409);
  await send('early.m4a');
  assert.equal((await jobs()).job, null);
  assert.match((await jobs()).thread.at(-1)!.text, /no script/);

  await call('PUT', `/api/videos/${id}/script`, { text: 'Angry? Sit down.\n\n## Notes\n\nDrawings: none\n' });
  await call('POST', `/api/videos/${id}/make-when-uploaded`, { count: 1 });
  await send('voice.m4a');
  const d = await jobs();
  assert.equal(d.job?.kind, 'voice');
  assert.equal(d.video.status, 'making');
  assert.equal(get<{ c: number }>("SELECT COUNT(*) AS c FROM jobs WHERE video_id = ? AND kind = 'agent'", id)!.c, 0);
  await call('POST', `/api/videos/${id}/stop`, {});
  assert.equal((await jobs()).job, null);

  // A source not ticked keeps Approve back.
  const source = (x: string) => `Angry? Sit down.\n\n## Notes\n\nSources (check each one before posting):\n- [${x}] Abu Dawud 4782 (graded Sahih): https://sunnah.com/abudawud:4782\n`;
  await call('PUT', `/api/videos/${id}/script`, { text: source(' ') });
  const refused = await call<{ error: string }>('POST', `/api/videos/${id}/approve`, { n: 1 });
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /Abu Dawud 4782/);
  await call('PUT', `/api/videos/${id}/script`, { text: source('x') });
  assert.doesNotMatch((await call<{ error: string }>('POST', `/api/videos/${id}/approve`, { n: 1 })).json.error, /source/);
});

test('a recording against its script: the last full take of each line, spelled as the script', () => {
  const said = 'the mill hurt her hands the mill hurt her hands every day she asked for a servent'.split(' ');
  const words = said.map((word, i) => ({ word: ` ${word}`, start: i * 0.4 + (i > 4 ? 1 : 0), end: i * 0.4 + 0.3 + (i > 4 ? 1 : 0) }));
  const plan = planVoice('The mill hurt her hands every day.\nShe asked for a servant.', { segments: [{ text: said.join(' '), words }] });
  assert.equal(plan.lines.map((l) => l.words.map((w) => w[0]).join(' ')).join(' | '), 'The mill hurt her hands every day. | She asked for a servant.');
  assert.equal(plan.stretches.length, 1);
  assert.ok(plan.stretches[0]!.a > 2);
  assert.match(plan.notes.join(), /5 words of retakes/);
  // What I wrote under the list of sources stays there.
  assert.match(withSources('Mine\n\nSources (check each one before posting):\n- [x] A: https://a\nBelow', [{ citation: 'A', url: 'https://a', grade: 'Sahih', quote: { kind: 'hadith', ref: 'A' } } as never]), /Mine[\s\S]*- \[x\] A[\s\S]*Below/);
});

test('a quote is the source word for word', () => {
  const ayah = 'For indeed, with hardship [will be] ease. Indeed, with hardship [will be] ease.';
  assert.ok(quotes('For indeed, with hardship will be ease. Indeed, with hardship will be ease.', ayah, true));
  assert.ok(quotes('For indeed, with hardship ease. Indeed, with hardship ease.', ayah, true));
  assert.ok(!quotes('For indeed, with sadness will be ease. Indeed, with hardship will be ease.', ayah, true));
  assert.ok(!quotes('For indeed, with hardship will be ease.', ayah, true));
  const hadith = `Narrated Ali:The Prophet (ﷺ) said:"Say 'Subhan Allah' thirty three times (before sleep), and do not forget it, for that is better."`;
  assert.ok(quotes('Say SubhanAllah thirty-three times, and do not forget it', hadith, false));
  assert.ok(quotes('The Prophet said: Say Subhan Allah', hadith, false));
  assert.ok(quotes('Say SubhanAllah thirty-three times… for that is better.', hadith, false));
  assert.ok(!quotes('Say SubhanAllah thirty-three times, and do forget it', hadith, false));
  assert.ok(!quotes('for that is better… Say Subhan Allah', hadith, false));
});

test('scenery: the look, what plays behind, and the Kdenlive project', async () => {
  assert.equal(lookOf('Drawings: none'), 'ink');
  assert.equal(lookOf('Look: scenery\nScenery: night sky, rain'), 'scenery');
  assert.equal(lookOf('Look: paper'), 'paper');
  assert.equal(lookOf('look:  Cut paper'), 'paper');
  assert.equal(lookOf('Look: patterns'), 'pattern');
  assert.equal(lookOf('Look: ink on paper'), 'ink');
  assert.deepEqual(sceneryWishes('Scenery: night sky, rain'), ['night sky', 'rain']);
  // A sunrise starts black: only what can be seen is kept.
  assert.deepEqual(brightStretch([0, 1, 2, 30, 40, 50, 60, 1]), [3, 7]);

  const clips = ['rain', 'night sky stars', 'desert'].map((name) => ({ file: `/k/${name}.mp4`, name, tags: name.split(' '), seconds: 20 }));
  const lines = [0, 5, 10].map((t) => ({ words: [['Word', t, t + 4.5]] as [string, number, number][] }));
  const shots = planShots(clips, lines, 16, ['night sky', 'rain'], 'v');
  assert.deepEqual(shots.map((s) => s.clip.name), ['night sky stars', 'rain', 'night sky stars']);
  // They fill the whole video, one after the other.
  assert.ok(Math.abs(shots.reduce((t, s) => (assert.ok(Math.abs(s.at - t) < 0.02), t + s.length), 0) - 16) < 0.02);
  assert.deepEqual(planShots(clips, lines, 16, [], 'v'), planShots(clips, lines, 16, [], 'v'));
  assert.throws(() => planShots([], lines, 16, [], 'v'), /no scenery clips/);
  // Every shot has spare footage on both sides, so one can fade into the next; beside a short one the fade is shorter.
  assert.ok(shots.every((s) => s.from >= 0.4 && s.from + s.length + 0.4 <= s.clip.seconds));
  assert.deepEqual(fadesOf([{ length: 5 }, { length: 5 }, { length: 0.6 }]), [12, 6]);
  const joined = [{ file: 'a.mp4', at: 0, in: 30, len: 150, fileLen: 600 }, { file: 'b.mp4', at: 150, in: 30, len: 150, fileLen: 600 }];
  overlap(joined, [12]);
  assert.deepEqual(joined.map((s) => [s.at, s.in, s.len]), [[0, 30, 162], [138, 18, 162]]);

  // The captions never overlap each other or a quote's card, and the last one stays a moment.
  const w = (text: string, at: number) => ({ words: text.split(' ').map((x, i): [string, number, number] => [x, at + i * 0.3, at + i * 0.3 + 0.35]) });
  const times = [...captions([w('one two three four five', 0), { ...w('a quote', 3), quote: { citation: 'x' } }, w('the end.', 5)], 8).matchAll(/Dialogue: 0,0:00:([\d.]+),0:00:([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.deepEqual(times, [[0, 0.9], [0.9, 2.75], [5, 6.85]]);

  const item = (file: string, at: number, len: number) => ({ file, at, in: 0, len, fileLen: len + 30 });
  const xml = projectXml(
    { title: 'A & B', made: 'j', total: 300, voice: item('voice.flac', 0, 300), shots: [item('shot 1.mp4', 0, 150), item('shot 2.mp4', 150, 150)], cards: [item('card 1.mov', 60, 90)], captions: '' },
    { folder: '/v', media: '/v/media', name: 'A & B', project: '/v/a.kdenlive' },
  );
  assert.ok(!xml.includes('A & B'));
  for (const f of ['voice.flac', 'shot 1.mp4', 'shot 2.mp4', 'card 1.mov']) assert.ok(xml.includes(f), f);
  const mixed = projectXml(
    { title: 'M', made: 'j', total: 300, voice: item('voice.flac', 0, 300), shots: joined, cards: [], captions: '' },
    { folder: '/v', media: '/v/media', name: 'M', project: '/v/m.kdenlive' },
  );
  assert.match(mixed, /<transition id="fade1-1" in="138" out="162">/);

  const page = (await call<{ id: string; slug: string }[]>('GET', '/api/pages')).json.find((p) => p.slug === 'gentle-return')!;
  const v = await call<V>('POST', '/api/videos', { pageId: page.id, title: 'No parts', plan: 'film', go: false });
  assert.equal((await call('GET', `/api/videos/${v.json.id}/kdenlive`)).status, 409);
  assert.ok((await call('GET', `/api/videos/${v.json.id}/kdenlive/..%2F..%2Fscript.md`)).status >= 400);
  assert.equal((await call('PUT', '/api/gr/scenery?tags=', Buffer.from('x'), { 'content-type': 'application/octet-stream' })).status, 400);
});

test('the grade keeps every column of the picture', { skip: !hasFfmpeg }, async () => {
  const clip = join(dir, 'grey.mp4');
  spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=gray:s=1080x1920:r=30:d=1', '-pix_fmt', 'yuv420p', clip]);
  const graded = await gradeClip(clip);
  // How bright a strip 8 columns wide is: FFmpeg once left the last one black.
  const strip = (x: number) => spawnSync('ffmpeg', ['-v', 'error', '-i', graded, '-vf', `crop=8:1920:${x}:0,format=gray`, '-frames:v', '1', '-f', 'rawvideo', '-']).stdout.reduce((a, b) => a + b, 0) / (8 * 1920);
  assert.ok(Math.abs(strip(1072) - strip(536)) < 4, `${strip(1072)} at the right edge, ${strip(536)} in the middle`);
});

test('the board: ideas, series and planned days; Claude starting ends the plan', async () => {
  type C = V & { plan: string | null; seriesId: string | null; episode: number | null; plannedFor: string | null; status: string; reason: string };
  const page = (await call<{ id: string }>('POST', '/api/pages', { name: 'Board page' })).json;
  const other = (await call<{ id: string }>('POST', '/api/pages', { name: 'Other page' })).json;
  const idea = (await call<C>('POST', '/api/videos', { pageId: page.id, title: 'An idea', plan: 'idea', go: false })).json;
  assert.deepEqual([idea.status, idea.plan, idea.reason], ['plan', 'idea', 'Idea']);
  assert.equal((await call('PATCH', `/api/videos/${idea.id}`, { plan: 'posted' })).status, 400);
  assert.equal((await call('PATCH', `/api/videos/${idea.id}`, { plannedFor: 'tomorrow' })).status, 400);

  const s = (await call<{ id: string }>('POST', '/api/series', { pageId: page.id, name: 'Life hacks', about: 'One hadith each.' })).json;
  const moved = (await call<C>('PATCH', `/api/videos/${idea.id}`, { plan: 'film', seriesId: s.id, plannedFor: '2026-12-10' })).json;
  assert.deepEqual([moved.plan, moved.episode, moved.plannedFor], ['film', 1, '2026-12-10']);
  const second = (await call<C>('POST', '/api/videos', { pageId: page.id, title: 'Second', plan: 'idea', seriesId: s.id, go: false })).json;
  assert.equal(second.episode, 2);
  const far = (await call<C>('POST', '/api/videos', { pageId: other.id, title: 'Elsewhere', plan: 'idea', go: false })).json;
  assert.equal((await call('PATCH', `/api/videos/${far.id}`, { seriesId: s.id })).status, 400);

  // Claude's first run gets the series, and the card leaves the planned columns.
  await call('PUT', `/api/videos/${idea.id}/script`, { text: 'Say this.' });
  const job = (await call<{ id: string }>('POST', `/api/videos/${idea.id}/messages`, { text: 'Make it' })).json;
  const prompt = JSON.parse(get<{ input: string }>('SELECT input FROM jobs WHERE id = ?', job.id)!.input).prompt as string;
  assert.match(prompt, /Episode 1 of the series "Life hacks"[\s\S]*One hadith each\.[\s\S]*script\.md/);
  const after = (await call<{ video: C }>('GET', `/api/videos/${idea.id}`)).json.video;
  assert.deepEqual([after.status, after.plan], ['making', null]);
  assert.equal((await call('PATCH', `/api/videos/${idea.id}`, { plan: 'idea' })).status, 409);
  await call('POST', `/api/videos/${idea.id}/stop`, {});

  // The series goes; its videos stay.
  assert.equal((await call('DELETE', `/api/series/${s.id}`)).status, 200);
  assert.equal((await call<{ video: C }>('GET', `/api/videos/${second.id}`)).json.video.episode, null);
});

test('a new page: its setup studio, how far Claude builds, samples first, its kit, Done once approved', async () => {
  type Pg = { id: string; slug: string; name: string; setupId: string | null };
  const prompt = (videoId: string) => JSON.parse(get<{ input: string }>("SELECT input FROM jobs WHERE video_id = ? AND kind = 'agent' ORDER BY created_at DESC LIMIT 1", videoId)?.input ?? '{}').prompt as string | undefined;

  // No name yet: the folder is named after what I said; Claude suggests names and builds from scratch.
  const fresh = (await call<Pg>('POST', '/api/pages', { about: 'Islamic life hacks for busy Muslims. Calm, warm, practical.', mode: 'fresh' })).json;
  assert.equal(fresh.name, 'New page');
  assert.equal(fresh.slug, 'islamic-life-hacks-for');
  const setup = (await call<Detail>('GET', `/api/videos/${fresh.setupId}`)).json;
  assert.equal(setup.video.folder, join(dir, 'studio/islamic-life-hacks-for/setup'));
  assert.ok(existsSync(join(dir, 'studio/islamic-life-hacks-for/kit')));
  assert.match(readFileSync(join(dir, 'studio/islamic-life-hacks-for/CLAUDE.md'), 'utf8'), /## Lessons/);
  assert.equal(setup.job?.kind, 'agent');
  assert.equal(setup.thread[0]?.kind, 'you');
  assert.match(prompt(fresh.setupId!) ?? '', /none yet \(suggest 3[\s\S]*scratch[\s\S]*Islamic life hacks/);

  // The page keeps setup/ and kit/ for itself.
  const named = await call<V>('POST', '/api/videos', { pageId: fresh.id, title: 'Setup', go: false });
  assert.equal(named.json.folder, join(dir, 'studio/islamic-life-hacks-for/setup-2'));

  // The setup may clear out the page's kit, nothing else outside its folder.
  const kit = [join(dir, 'studio/islamic-life-hacks-for/kit')];
  assert.equal(refusal('Bash', { command: 'rm ../kit/old-logo.svg && rm -rf work/board' }, setup.video.folder, kit), null);
  assert.ok(refusal('Bash', { command: 'rm -rf ../setup-2' }, setup.video.folder, kit));

  // With samples on the way, Claude waits for them, then gets my words and how far to build.
  const mine = (await call<Pg>('POST', '/api/pages', { name: 'Qalam & Siwaak', about: 'Luxury miswak pen.', mode: 'mine', files: 1 })).json;
  assert.equal(mine.slug, 'qalam-siwaak');
  assert.equal((await call<Detail>('GET', `/api/videos/${mine.setupId}`)).json.job, null);
  await call('PUT', `/api/videos/${mine.setupId}/inputs?name=logo.png&mime=image/png`, Buffer.alloc(10, 1), { 'content-type': 'image/png' });
  const after = (await call<Detail>('GET', `/api/videos/${mine.setupId}`)).json;
  assert.equal(after.job?.kind, 'agent');
  assert.equal(after.inputs[0]?.role, 'reference');
  assert.match(prompt(mine.setupId!) ?? '', /"Qalam & Siwaak"[\s\S]*from what I gave[\s\S]*logo\.png/);

  // A setup is never posted; approved, it's Done (out of the inbox's lists).
  assert.equal((await call('POST', `/api/videos/${mine.setupId}/posted`, {})).status, 409);
  if (hasFfmpeg) {
    const png = join(dir, 'board.png');
    spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=white:s=108x135', '-frames:v', '1', png]);
    await saveVersion(mine.setupId!, { slides: [png], note: 'Board' });
    assert.equal((await call<V>('POST', `/api/videos/${mine.setupId}/approve`, { n: 1 })).json.status, 'done');
  }

  // A page goes only without videos (its setup goes with it).
  assert.equal((await call('DELETE', `/api/pages/${fresh.id}`)).status, 409);
  assert.equal((await call('DELETE', `/api/pages/${mine.id}`)).status, 200);
});

test('pages set up in bulk (later) wait for spare usage and go one at a time, oldest first', async () => {
  const { runAgent } = await import('./engine/agent.ts');
  const { JobWait } = await import('./jobs/queue.ts');
  const { setSetting } = await import('./db/db.ts');
  const jobs: { id: string; input: string; video_id: string }[] = [];
  for (const name of ['Later one', 'Later two']) {
    const page = (await call<{ id: string }>('POST', '/api/pages', { name })).json;
    const setup = (await call<V>('POST', `/api/pages/${page.id}/setup`, { about: `${name}: calm, practical tips.`, mode: 'mine', later: true })).json;
    jobs.push(get<{ id: string; input: string; video_id: string }>("SELECT id, input, video_id FROM jobs WHERE video_id = ? AND kind = 'agent'", setup.id)!);
  }
  assert.ok(jobs.every((j) => JSON.parse(j.input).background === true));
  // Only the waiting is tried here (a run that goes would start Claude).
  const wait = (id: string) => runAgent({ job: { id }, input: { background: true } } as never).then(() => 'ran', (e: unknown) => (e instanceof JobWait ? e.message : String(e)));
  assert.match(await wait(jobs[1]!.id), /run before it/);
  setSetting('claudeUsage', { sevenDay: { utilization: 0.97, resetsAt: Date.now() + 3_600_000 }, updatedAt: Date.now() });
  assert.match(await wait(jobs[0]!.id), /weekly usage to come down \(97 %\)/);
  setSetting('claudeUsage', null);
  // Go (what I press never waits) starts a held one now, with what it was going to say.
  const now = (await call<{ id: string }>('POST', `/api/videos/${jobs[1]!.video_id}/go`)).json;
  assert.equal(get<{ status: string }>('SELECT status FROM jobs WHERE id = ?', jobs[1]!.id)!.status, 'cancelled');
  const input = JSON.parse(get<{ input: string }>('SELECT input FROM jobs WHERE id = ?', now.id)!.input);
  assert.equal(input.background, undefined);
  assert.match(input.prompt, /^Set this page up\.[\s\S]*from what I gave[\s\S]*Later two: calm, practical tips\.[\s\S]*Go: set it up/);
});

test('the brain is files: halal locked in the studio CLAUDE.md, ticked lessons copied into it', async () => {
  const md = () => readFileSync(join(dir, 'studio/CLAUDE.md'), 'utf8');
  assert.match(md(), /No music or instruments/);
  assert.doesNotMatch(md(), /@lessons\.md/);
  await call('POST', '/api/brain/lessons', { scope: 'all', text: 'Cut at the end of the breath, never on it' });
  let brain = (await call<{ lessons: { text: string; on: boolean; line: number }[] }>('GET', '/api/brain')).json;
  assert.equal(brain.lessons[0]?.on, true);
  assert.match(md(), /^- Cut at the end of the breath, never on it$/m);
  brain = (await call<typeof brain>('PATCH', '/api/brain/lessons', { scope: 'all', line: brain.lessons[0]!.line, on: false })).json;
  assert.equal(brain.lessons[0]?.on, false);
  assert.match(readFileSync(join(dir, 'studio/lessons.md'), 'utf8'), /- \[ \] Cut at the end of the breath/);
  assert.doesNotMatch(md(), /Cut at the end of the breath/);
});

test("Claude's guard rails: anything in the studio, nothing to the machine", () => {
  const cwd = join(dir, 'studio/personal-page/day-12');
  assert.equal(refusal('Bash', { command: 'ffmpeg -i files/take1.mp4 work/a.wav && rm -rf work/tmp' }, cwd), null);
  assert.equal(refusal('Bash', { command: 'rm work/*.wav /tmp/x' }, cwd), null);
  assert.ok(refusal('Bash', { command: 'sudo apt install x' }, cwd));
  assert.ok(refusal('Bash', { command: 'docker ps' }, cwd));
  assert.ok(refusal('Bash', { command: 'curl localhost:3000 # open-webui' }, cwd));
  assert.ok(refusal('Bash', { command: 'nmcli radio wifi off' }, cwd));
  assert.ok(refusal('Bash', { command: 'systemctl --user restart content-studio' }, cwd));
  assert.equal(refusal('Bash', { command: 'systemctl --user status content-studio' }, cwd), null);
  assert.ok(refusal('Bash', { command: 'rm -rf ~/Documents' }, cwd));
  assert.ok(refusal('Bash', { command: 'cd .. && rm -rf ../other-video' }, cwd));
  assert.ok(refusal('Bash', { command: 'rm -rf $DIR' }, cwd));
  assert.ok(refusal('Bash', { command: 'cat ~/.config/content-studio/keys.env' }, cwd));
  assert.ok(refusal('Write', { file_path: join(dir, 'studio/CLAUDE.md') }, cwd));
  assert.equal(refusal('Write', { file_path: 'work/plan.md' }, cwd), null);
  assert.equal(refusal('Edit', { file_path: join(dir, 'studio/lessons.md') }, cwd), null);
  assert.ok(refusal('Write', { file_path: '/home/someone/.bashrc' }, cwd));
});

test('only the tailnet, paired devices and this machine get in', async () => {
  assert.equal((await call('GET', '/api/videos', undefined, { 'x-forwarded-for': '100.64.0.9' })).status, 401);
  assert.equal((await call('GET', '/api/videos', undefined, { 'x-forwarded-for': '100.64.0.9', 'tailscale-user-login': 'me@example.com' })).status, 200);
  assert.equal((await call('GET', '/api/videos', undefined, { 'tailscale-funnel-request': '?1', 'tailscale-user-login': 'me@example.com' })).status, 401);
  assert.equal((await call('GET', '/api/health', undefined, { 'x-forwarded-for': '100.64.0.9' })).status, 200);

  const code = await call<{ code: string }>('POST', '/api/pair/code', {});
  const paired = await call<{ token: string }>('POST', '/api/pair', { code: code.json.code, name: 'Pixel' }, { 'x-forwarded-for': '100.64.0.9' });
  assert.ok(paired.json.token);
  assert.equal((await call('GET', '/api/videos', undefined, { 'x-forwarded-for': '100.64.0.9', authorization: `Bearer ${paired.json.token}` })).status, 200);
  // A code works once.
  assert.equal((await call('POST', '/api/pair', { code: code.json.code }, { 'x-forwarded-for': '100.64.0.9' })).status, 401);
  // From the internet (Funnel) only a paired device gets in, even straight from loopback, which is where Funnel's proxy connects from.
  const funnel = { 'tailscale-funnel-request': '?1' };
  assert.equal((await call('GET', '/api/signed-in', undefined, funnel)).status, 401);
  assert.equal((await call('GET', '/api/signed-in', undefined, { ...funnel, authorization: 'Bearer nope' })).status, 401);
  assert.equal((await call('GET', '/api/signed-in', undefined, { ...funnel, authorization: `Bearer ${paired.json.token}` })).status, 200);
  assert.equal((await call('GET', `/api/signed-in?t=${paired.json.token}`, undefined, funnel)).status, 200);
  assert.equal((await call('POST', '/api/pair/code', {}, funnel)).status, 401);
  // Wrong codes run out: ten in 10 minutes (one above), then even a right one waits.
  for (let i = 0; i < 9; i++) assert.equal((await call('POST', '/api/pair', { code: 'WRONG123' }, funnel)).status, 401);
  const fresh = await call<{ code: string }>('POST', '/api/pair/code', {});
  assert.equal((await call('POST', '/api/pair', { code: fresh.json.code }, funnel)).status, 429);
});

test('a script that retells its quote is refused', () => {
  const quote = '> [Bukhari 6412] There are two blessings that many people are deceived into losing: health and free time';
  assert.equal(saidTwice(parseScript(`The Prophet taught that there are two blessings many people are deceived into losing: health and free time.\n${quote}`)).length, 1);
  assert.equal(saidTwice(parseScript(`The Prophet ﷺ warned about two things.\n${quote}\nSo today, use one of them well.`)).length, 0);
});

const heard = (text: string, from = 0) => text.split(' ').map((word, i) => ({ word, start: from + i * 0.4, end: from + i * 0.4 + 0.3 }));

test('a lecture: its link, its sentences, and my words found again in what was heard', () => {
  assert.equal(youtubeId('https://www.youtube.com/watch?v=7LyoBs9SCYc&list=PL1&index=1'), '7LyoBs9SCYc');
  assert.equal(youtubeId('clip this https://youtu.be/ISa4G8yoZWo?t=3 please'), 'ISa4G8yoZWo');
  assert.equal(youtubeId('https://www.youtube.com/shorts/ISa4G8yoZWo'), 'ISa4G8yoZWo');
  assert.equal(youtubeId('make a video about patience'), null);

  const words = heard('He is the most merciful. So um turn to Allah today. And never give up hope.');
  const s = sentencesOf(words);
  assert.deepEqual(s.map((x) => x.text), ['He is the most merciful.', 'So um turn to Allah today.', 'And never give up hope.']);

  // A line deleted shortens the clip; a dropped "um" isn't shown; a spelling put right keeps the heard time.
  const found = alignWords('So turn to Allāh today.\nAnd never give up hope.', words)!;
  assert.equal(found.first, 5);
  assert.equal(found.last, words.length - 1);
  assert.deepEqual(found.words.map((w) => w[0]).join(' '), 'So turn to Allāh today. And never give up hope.');
  assert.equal(found.words[3]![1], words[9]!.start);
  assert.equal(alignWords('Words nobody said in this lecture at all', words), null);

  const sentences = sentencesOf(heard(Array.from({ length: 12 }, () => 'one two three four five six seven eight nine ten.').join(' ')));
  const moment = (from: number, to: number) => ({ title: 't', from, to, why: '', post: '', ayat: [], hadith: [], fixes: [] });

  // Arabic shows only as the app's copy of the ayah has it.
  const arabic = (t: string) => t.split(' ').map((w, i): [string, number, number] => [w, i, i + 1]);
  assert.deepEqual(safeArabic(arabic('say وما خلقت الجن then اي ليعرفون end'), ['وَمَا خَلَقْتُ ٱلْجِنَّ وَٱلْإِنسَ']).map((w) => w[0]), ['say', 'وَمَا', 'خَلَقْتُ', 'ٱلْجِنَّ', 'then', 'end']);
  // Whole sentences, a sensible length, no overlaps.
  assert.deepEqual(usable(sentences, [moment(0, 4), moment(3, 8), moment(6, 6), moment(9, 20), moment(5, 11)]).map((m) => [m.from, m.to]), [[0, 4], [5, 11]]);
  assert.equal(momentText(s, { from: 1, to: 1, fixes: [{ heard: 'Allah', said: 'Allāh' }, { heard: 'turn to Allah today and more than six words', said: 'x' }] }), 'So um turn to Allāh today.');

  const notes = clipNotes('Speaker: Ustadh A\nChannel: A Centre\nCut: 7LyoBs9SCYc 61.20-99.00\nLook: scenery\nAyah: 7:180 @ 70.0-80.5')!;
  assert.deepEqual([notes.source, notes.start, notes.end, notes.look, notes.speaker], ['7LyoBs9SCYc', 61.2, 99, 'scenery', 'Ustadh A']);
  assert.deepEqual(notes.ayat, [{ ref: '7:180', start: 70, end: 80.5 }]);
  assert.equal(clipNotes('Look: scenery'), null);
});

test('the upright frame stays still on the speaker, and moves when they do', () => {
  const at = (t: number, x: number, cut = false) => ({ t, faces: [[x, 300, 160, 200] as [number, number, number, number]], cut });
  const still = framing(Array.from({ length: 40 }, (_, i) => at(i / 4, 900 + (i % 2) * 8)), 1920, 1080, 10);
  assert.equal(still.length, 1);
  assert.equal(still[0]!.xs.length, 1);
  assert.ok(Math.abs(still[0]!.xs[0]![1] + still[0]!.w / 2 - 984) < 12);
  const leans = framing(Array.from({ length: 40 }, (_, i) => at(i / 4, i < 20 ? 600 : 1100)), 1920, 1080, 10);
  assert.ok(leans[0]!.xs.length > 1 && leans[0]!.xs.at(-1)![1] > leans[0]!.xs[0]![1] + 400);
  assert.match(xExpr(leans[0]!), /^if\(lt\(t,/);
  assert.equal(framing([at(0, 500), at(5, 1400, true)], 1920, 1080, 10).length, 2);
});

test('Gentle Return: a link makes clips without Claude Code, and a clip is made on my go', async () => {
  const pages = await call<{ id: string; slug: string }[]>('GET', '/api/pages');
  const page = pages.json.find((p) => p.slug === 'gentle-return')!;
  const made = await call<V>('POST', '/api/videos', { pageId: page.id, text: 'https://www.youtube.com/watch?v=7LyoBs9SCYc' });
  const detail = () => call<Detail & { clip: boolean }>('GET', `/api/videos/${made.json.id}`).then((d) => d.json);
  assert.equal((await detail()).job?.kind, 'lecture');
  assert.equal((await detail()).clip, false);
  await call('POST', `/api/videos/${made.json.id}/stop`, {});

  await call('PUT', `/api/videos/${made.json.id}/script`, { text: 'Turn to Allah.\n\n## Notes\n\nCut: 7LyoBs9SCYc 10.00-40.00\nLook: footage\n' });
  assert.equal((await detail()).clip, true);
  assert.equal((await call('POST', `/api/videos/${made.json.id}/go`, {})).status, 200);
  assert.equal((await detail()).job?.kind, 'clip');
  assert.equal(get<{ c: number }>("SELECT COUNT(*) AS c FROM jobs WHERE video_id = ? AND kind = 'agent'", made.json.id)!.c, 0);
  await call('POST', `/api/videos/${made.json.id}/stop`, {});
});

test("a page's ideas: ideas.md, and a video started from one takes its words and leaves the file", async () => {
  const { writeFileSync } = await import('node:fs');
  const page = await call<{ id: string; slug: string }>('POST', '/api/pages', { name: 'Ideas page' });
  writeFileSync(join(dir, 'studio', page.json.slug, 'ideas.md'), '# Ideas\n\n- Quick one\n\n## The long one\n\nWhat I say.\n\n- [ ] a box, not an idea\n\n## Last\n');
  const ideas = await call<{ title: string; text: string }[]>('GET', `/api/pages/${page.json.id}/ideas`);
  assert.deepEqual(ideas.json, [
    { title: 'Quick one', text: '' },
    { title: 'The long one', text: 'What I say.\n\n- [ ] a box, not an idea' },
    { title: 'Last', text: '' },
  ]);
  const v = await call<V>('POST', '/api/videos', { pageId: page.json.id, idea: 'The long one', go: false });
  assert.equal(v.json.title, 'The long one');
  assert.equal(readFileSync(join(v.json.folder, 'script.md'), 'utf8'), 'What I say.\n\n- [ ] a box, not an idea\n');
  assert.deepEqual((await call<{ title: string }[]>('GET', `/api/pages/${page.json.id}/ideas`)).json.map((i) => i.title), ['Quick one', 'Last']);
  // Nothing to post yet.
  assert.equal((await call('POST', `/api/videos/${v.json.id}/posted`, {})).status >= 400, true);
});
