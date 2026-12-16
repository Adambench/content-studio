#!/usr/bin/env node
// cs: the app from the terminal (Claude Code uses it). Short, plain output: one line per thing.
//
// Server: $CS_SERVER, else ~/.config/content-studio/cli.json {"server": "..."}, else the ai-server on the tailnet.

import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { basename, extname, join, resolve as resolvePath } from 'node:path';
import { Readable } from 'node:stream';
import type { KdenliveParts } from '../shared/kdenlive.ts';
import type { Brain, ClaudeCall, Job, Page, Plan, Series, ThreadItem, Video, VideoDetail, VideoSummary } from '../shared/types.ts';
import { exportsToSend, openKdenlive, writeProject } from './kdenlive.ts';

const HELP = `cs — Content Studio from the terminal

  cs status                           server, Claude, tools, what's running
  cs pages · cs page "<name>" ["what it is"] [--mode mine|mix|fresh] [--color #hex]
                                      a new page; with "what it is", Claude sets it up
  cs setup <page> ["what it is"] [--mode mine|mix|fresh] [--later]
                                      the page's setup (a video: say, add, note, approve work on it); with "what it
                                      is", Claude sets it up from what's in files/ (--later: once usage allows, one
                                      page at a time)
  cs videos [page]                    by status, newest first
  cs video <video>                    folder, files, versions, notes, the last of the thread
  cs new <page> "<what I want>" [--kind talking-head|voiceover|carousel|ugc|explainer|graded] [--no-go]
  cs idea <page> "<title>" [--stage idea|writing|film] [--series <series>] [--episode n] [--on YYYY-MM-DD] [--script <file>]
                                      a card on the board; nothing runs. The file: what I say, then "## Notes"
  cs plan <video> [the same flags]    move or change one
  cs script <video> [file]            print its script, or write it from a file
  cs series [page] · cs series new <page> "<name>" [--about <file>] · cs series about <series> <file>
  cs add <video> <file…> [--role take|voice|proof|product|broll|logo|reference] [--make]
  cs say <video> "<message>"          Claude starts on it           (--wait to follow it)
  cs go <video> · cs fix <video> · cs stop <video>
  cs note <video> <v> <m:ss.s|s3> "<note>"
  cs thread <video> [--all]           the conversation (--all: with tool calls)
  cs approve <video> <n> · cs posted <video>
  cs test-render <video> [--seconds 10] [--input <file id>] [--cpu]
  cs jobs [video] · cs cancel <job> · cs pair
  cs gr                               Gentle Return: the brief (Hijri dates, series, what waits for my voice, how to write)
  cs gr ayah <94:5-6> · cs gr hadith <Bukhari 6416> · cs gr find <words…> [--all]
                                      the words to quote, from the app's copies (find: hadith that say these words)
  cs gr check <file> · cs gr add <file>   a week of scripts: every quote checked, then a card to record for each
  cs gr lecture <youtube link> ["what to look for"]
                                      moments of a lecture as cards to make or delete           (--wait to follow it)
  cs gr make <video>                  its video again: a lecture clip from its card, else from its newest voice
  cs gr scenery · cs gr scenery add <file> "<what it shows>"
                                      the places behind the words ("Look: scenery" in the notes); only clips with nobody
                                      in them, that are free to use
  cs gr kdenlive <video> [--send]     open one made with that look in Kdenlive on this computer, and send back what I
                                      export (--send: only send what's already exported)
In a video's terminal (its Claude Code; --video <video> elsewhere):
  cs save <file.mp4 | slide.png…> [--note "what changed"]   the next version to watch
  cs fixed <version> <note id…> [--reply "one line"]       notes fixed in that version
  cs lesson page|all "<one sentence>"                      a rule for every next video (this page, or all)
  cs render <project folder> [out.mp4]                     HyperFrames on the GPU, one at a time; prints the file
  cs title "<a few words>" · cs caption "<Instagram caption>"
  cs runs [video]                     what each Claude run cost: turns, biggest context, weighted tokens, usage
  cs todo                             pipeline fixes the videos' Claude asked for (~/studio/pipeline-todo.md)

<video> is the start of its id, folder name or title.`;

function server(): string {
  if (process.env.CS_SERVER) return process.env.CS_SERVER.replace(/\/$/, '');
  const file = join(homedir(), '.config/content-studio/cli.json');
  if (existsSync(file)) {
    const s = (JSON.parse(readFileSync(file, 'utf8')) as { server?: string }).server;
    if (s) return s.replace(/\/$/, '');
  }
  return hostname() === 'ai-server' ? 'http://127.0.0.1:8787' : 'https://ai-server.tail1e2ac8.ts.net:8443';
}

async function api<T>(path: string, init: { method?: string; body?: unknown; raw?: Readable; headers?: Record<string, string> } = {}): Promise<T> {
  const headers: Record<string, string> = { ...init.headers };
  let body: RequestInit['body'];
  if (init.raw) body = Readable.toWeb(init.raw) as unknown as RequestInit['body'];
  else if (init.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(init.body);
  }
  const res = await fetch(server() + path, { method: init.method ?? (body ? 'POST' : 'GET'), headers, body, ...(init.raw ? { duplex: 'half' } : {}) } as RequestInit);
  const text = await res.text();
  const data = text ? (JSON.parse(text) as T & { error?: string }) : (undefined as T);
  if (!res.ok) throw new Error((data as { error?: string } | undefined)?.error ?? `${res.status} ${res.statusText}`);
  return data;
}

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const next = args[i + 1];
  const value = next === undefined || next.startsWith('--') ? 'true' : next;
  args.splice(i, value === 'true' && next !== 'true' ? 1 : 2);
  return value;
};
const short = (id: string) => id.slice(0, 8);
const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

async function pageId(q: string): Promise<string> {
  const pages = await api<Page[]>('/api/pages');
  const b = pages.find((x) => x.id.startsWith(q) || x.slug.startsWith(q.toLowerCase()) || x.name.toLowerCase().startsWith(q.toLowerCase()));
  if (!b) throw new Error(`No page "${q}". Pages: ${pages.map((x) => x.name).join(', ') || 'none (cs page "<name>")'}`);
  return b.id;
}

async function videoId(q: string | undefined): Promise<string> {
  // In a video's terminal, that video.
  if (!q && process.env.CS_VIDEO) return process.env.CS_VIDEO;
  if (!q) throw new Error('Which video?');
  const all = await api<VideoSummary[]>('/api/videos');
  const l = q.toLowerCase();
  const hits = all.filter((v) => v.id.startsWith(q) || v.slug.startsWith(l) || v.title.toLowerCase().startsWith(l));
  if (hits.length !== 1) throw new Error(hits.length ? `"${q}" matches ${hits.length}: ${hits.map((v) => v.title).join(', ')}` : `No video "${q}"`);
  return hits[0]!.id;
}

async function seriesOf(q: string): Promise<Series> {
  const hits = (await api<Series[]>('/api/series')).filter((s) => s.id.startsWith(q) || s.name.toLowerCase().startsWith(q.toLowerCase()));
  if (hits.length !== 1) throw new Error(hits.length ? `"${q}" matches ${hits.map((s) => s.name).join(', ')}` : `No series "${q}"`);
  return hits[0]!;
}

/** Stage, series, episode, day and script, as given; what isn't given stays. */
async function planIt(id: string, o: { stage?: string; series?: string; episode?: string; on?: string; script?: string }) {
  const patch = {
    ...(o.stage && { plan: o.stage as Plan }),
    ...(o.series && { seriesId: o.series === 'none' ? null : (await seriesOf(o.series)).id }),
    ...(o.episode && { episode: Number(o.episode) }),
    ...(o.on && { plannedFor: o.on === 'none' ? null : o.on }),
  };
  if (o.script) await api(`/api/videos/${id}/script`, { method: 'PUT', body: { text: readFileSync(o.script, 'utf8') } });
  if (Object.keys(patch).length) await api(`/api/videos/${id}`, { method: 'PATCH', body: patch });
  return (await api<VideoDetail>(`/api/videos/${id}`)).video;
}

const line = (v: VideoSummary) => `${short(v.id)} ${v.status.padEnd(6)} ${v.title}${v.reason ? ` — ${v.reason}` : ''}`;

function itemLine(i: ThreadItem): string {
  const who = { you: 'you', claude: 'claude', step: '  ·', tool: '   ', question: 'asks', version: 'saved', lesson: 'lesson', sys: '--', error: 'ERROR' }[i.kind];
  const opts = i.kind === 'question' ? ` [${((i.data.options as string[]) ?? []).join(' | ')}]` : '';
  return `${who} ${i.text.replace(/\s+/g, ' ').slice(0, i.kind === 'claude' || i.kind === 'you' ? 2000 : 300)}${opts}`;
}

/** Follow a run until it ends, printing the thread as it grows. */
async function follow(id: string, job: Job, all: boolean) {
  const seen = new Set((await api<VideoDetail>(`/api/videos/${id}`)).thread.map((i) => i.id));
  for (;;) {
    const d = await api<VideoDetail>(`/api/videos/${id}`);
    for (const i of d.thread) if (!seen.has(i.id)) {
      seen.add(i.id);
      if (all || i.kind !== 'tool') console.log(itemLine(i));
    }
    const j = await api<Job>(`/api/jobs/${job.id}`);
    if (!['queued', 'waiting', 'running'].includes(j.status)) return console.log(`-- ${j.status}${j.error ? `: ${j.error}` : ''}`);
    await new Promise((r) => setTimeout(r, 2000));
  }
}

async function main() {
  const wait = flag('wait') === 'true';
  const all = flag('all') === 'true';
  const opt = { kind: flag('kind'), role: flag('role'), color: flag('color'), seconds: flag('seconds'), input: flag('input'), cpu: flag('cpu') === 'true', mode: flag('mode'), noGo: flag('no-go') === 'true', make: flag('make') === 'true' };
  const plan = { stage: flag('stage'), series: flag('series'), episode: flag('episode'), on: flag('on'), script: flag('script') };
  const about = flag('about');
  const send = args[0] === 'gr' && flag('send') === 'true';
  const noOpen = args[0] === 'gr' && flag('no-open') === 'true';
  const here = { video: flag('video'), note: flag('note'), reply: flag('reply') };
  const [cmd, ...rest] = args;
  switch (cmd) {
    case undefined:
    case 'help':
    case '--help':
      return console.log(HELP);
    case 'status': {
      const s = await api<{ version: string; host: string; gpu: string | null; studioDir: string; tools: { name: string; ok: boolean }[]; claude: { loggedIn: boolean; detail: string }; usage: { fiveHour?: { utilization: number } } | null }>('/api/system');
      console.log(`${s.host} · v${s.version} · ${s.gpu ?? 'no GPU'} · studio ${s.studioDir}`);
      console.log(`Claude: ${s.claude.detail}${s.usage?.fiveHour ? ` · 5-hour ${Math.round(s.usage.fiveHour.utilization * 100)} %` : ''}`);
      console.log(s.tools.map((t) => `${t.name} ${t.ok ? 'ok' : 'MISSING'}`).join(' · '));
      for (const j of await api<Job[]>('/api/jobs?active=1')) console.log(`${short(j.id)} ${j.kind} ${j.status} ${j.step ?? ''} ${Math.round(j.progress * 100)} %`);
      return;
    }
    case 'pages':
      for (const b of await api<Page[]>('/api/pages')) console.log(`${short(b.id)} ${b.name} · ~/studio/${b.slug}`);
      return;
    case 'page': {
      const [name, about] = rest;
      const b = await api<Page>('/api/pages', { body: { name, about, mode: opt.mode ?? 'mix', go: !!about, ...(opt.color ? { color: opt.color } : {}) } });
      return console.log(`${short(b.id)} ${b.name} · ~/studio/${b.slug} · setup ${short(b.setupId ?? '')}${about ? ' (Claude is setting it up)' : ''}`);
    }
    case 'setup': {
      const [page, about] = rest;
      const v = await api<Video>(`/api/pages/${await pageId(page ?? '')}/setup`, { body: about ? { about, mode: opt.mode ?? 'mix', later: flag('later') === 'true' } : {} });
      return console.log(`${short(v.id)} · ${v.folder} · ${v.reason}`);
    }
    case 'videos': {
      const q = rest[0] ? `?pageId=${await pageId(rest[0])}` : '';
      const vs = await api<VideoSummary[]>(`/api/videos${q}`);
      for (const s of ['plan', 'turn', 'making', 'ready', 'posted'] as const) for (const v of vs.filter((x) => x.status === s)) console.log(line(v));
      return;
    }
    case 'video': {
      const d = await api<VideoDetail>(`/api/videos/${await videoId(rest[0])}`);
      console.log(`${d.video.title} · ${d.video.status} · ${d.video.reason}\n${d.video.folder}`);
      for (const i of d.inputs) console.log(`  file ${short(i.id)} ${i.name} (${i.role ?? '-'}${i.meta?.duration ? `, ${i.meta.duration.toFixed(1)} s` : ''})`);
      for (const v of d.versions) console.log(`  v${v.n} ${v.kind}${v.duration ? ` ${v.duration.toFixed(1)} s` : ''}${v.slides ? ` ${v.slides} slides` : ''}${v.note ? ` · ${v.note}` : ''}`);
      for (const n of d.notes.filter((x) => x.status !== 'fixed')) console.log(`  note v${n.versionN} ${n.slide ? `slide ${n.slide}` : fmt(n.at ?? 0)} ${n.status}: ${n.text}`);
      for (const i of d.thread.filter((x) => x.kind !== 'tool').slice(-8)) console.log(`  ${itemLine(i)}`);
      return;
    }
    case 'new': {
      const [b, ...words] = rest;
      const text = words.join(' ');
      const v = await api<VideoSummary>('/api/videos', { body: { pageId: await pageId(b ?? ''), text, kind: opt.kind ?? 'auto', go: !opt.noGo } });
      return console.log(line(v));
    }
    case 'idea': {
      const [p, ...words] = rest;
      const v = await api<VideoSummary>('/api/videos', { body: { pageId: await pageId(p ?? ''), title: words.join(' '), kind: opt.kind ?? 'auto', plan: plan.stage ?? 'idea', go: false } });
      return console.log(line(await planIt(v.id, { ...plan, stage: undefined })));
    }
    case 'plan':
      return console.log(line(await planIt(await videoId(rest[0]), plan)));
    case 'script': {
      const id = await videoId(rest[0]);
      if (rest[1]) await planIt(id, { script: rest[1] });
      return console.log((await api<{ text: string }>(`/api/videos/${id}/script`)).text.trimEnd() || '(no script)');
    }
    case 'series': {
      if (rest[0] === 'new') {
        const s = await api<Series>('/api/series', { body: { pageId: await pageId(rest[1] ?? ''), name: rest[2], about: about ? readFileSync(about, 'utf8').trim() : '' } });
        return console.log(`${short(s.id)} ${s.name}`);
      }
      if (rest[0] === 'about') {
        const s = await seriesOf(rest[1] ?? '');
        await api(`/api/series/${s.id}`, { method: 'PATCH', body: { about: readFileSync(rest[2]!, 'utf8').trim() } });
        return console.log(`${short(s.id)} ${s.name}: saved`);
      }
      const p = rest[0] ? await pageId(rest[0]) : null;
      const vs = await api<VideoSummary[]>('/api/videos');
      for (const s of (await api<Series[]>('/api/series')).filter((x) => !p || x.pageId === p)) {
        console.log(`${short(s.id)} ${s.name}${s.about ? `\n${s.about.replace(/^/gm, '  | ')}` : ''}`);
        for (const v of vs.filter((x) => x.seriesId === s.id).sort((a, b) => (a.episode ?? 1e9) - (b.episode ?? 1e9))) console.log(`  ${v.episode ?? '-'}. ${line(v)}`);
      }
      return;
    }
    case 'add': {
      const [q, ...files] = rest;
      const id = await videoId(q);
      for (const f of files) {
        const size = statSync(f).size;
        const ext = extname(f).toLowerCase();
        const mime = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[ext] ?? 'application/octet-stream';
        const params = new URLSearchParams({ name: basename(f), mime, ...(opt.role ? { role: opt.role } : {}) });
        const input = await api<{ id: string; name: string; role: string }>(`/api/videos/${id}/inputs?${params}`, { method: 'PUT', raw: createReadStream(f), headers: { 'content-type': mime, 'content-length': String(size) } });
        console.log(`${short(input.id)} ${input.name} (${input.role})`);
      }
      if (opt.make) console.log(`started ${short((await api<Job>(`/api/videos/${id}/go`, { body: {} })).id)}`);
      return;
    }
    case 'say':
    case 'go':
    case 'fix': {
      const id = await videoId(rest[0]);
      const job = cmd === 'say' ? await api<Job | { ok: true }>(`/api/videos/${id}/messages`, { body: { text: rest.slice(1).join(' ') } }) : await api<Job | { ok: true }>(`/api/videos/${id}/${cmd}`, { body: {} });
      if ('ok' in job) return console.log('typed into its Claude Code (watch it in the app’s terminal)');
      if (wait) return follow(id, job, all);
      return console.log(`${short(job.id)} ${job.status}`);
    }
    case 'save': {
      if (!rest.length) throw new Error('Usage: cs save <file.mp4 | slide.png…> [--note "…"]');
      const files = rest.map((f) => resolvePath(f));
      for (const f of files) if (!existsSync(f)) throw new Error(`No file ${f}`);
      const video = /\.(mp4|mov|webm|mkv)$/i.test(files[0]!);
      const v = await api<{ n: number; duration: number | null }>(`/api/videos/${await videoId(here.video)}/versions`, { body: video ? { file: files[0], note: here.note } : { slides: files, note: here.note } });
      return console.log(`saved v${v.n}${v.duration ? ` (${v.duration.toFixed(1)} s)` : ''}: it's in the app`);
    }
    case 'fixed': {
      const [vn, ...ids] = rest;
      if (!vn || !ids.length) throw new Error('Usage: cs fixed <version> <note id…> [--reply "…"]');
      await api(`/api/videos/${await videoId(here.video)}/notes/fixed`, { body: { version: Number(vn.replace(/^v/, '')), ids, reply: here.reply } });
      return console.log(`${ids.length} marked fixed in v${vn.replace(/^v/, '')}`);
    }
    case 'lesson': {
      const [scope, ...words] = rest;
      if ((scope !== 'page' && scope !== 'all') || !words.length) throw new Error('Usage: cs lesson page|all "<one sentence>"');
      const d = await api<VideoDetail>(`/api/videos/${await videoId(here.video)}`);
      await api('/api/brain/lessons', { body: { scope: scope === 'all' ? 'all' : d.video.pageId, text: words.join(' ') } });
      return console.log('recorded');
    }
    case 'render': {
      const [project, out] = rest;
      if (!project) throw new Error('Usage: cs render <project folder> [out.mp4]');
      const id = await videoId(here.video);
      const target = resolvePath(out ?? `work/render-${Date.now()}.mp4`);
      let j = await api<Job>(`/api/videos/${id}/render`, { body: { project: resolvePath(project), out: target, gpu: !opt.cpu } });
      while (['queued', 'waiting', 'running'].includes(j.status)) {
        await new Promise((r) => setTimeout(r, 2000));
        j = await api<Job>(`/api/jobs/${j.id}`);
      }
      if (j.status !== 'done') throw new Error(`render ${j.status}${j.error ? `: ${j.error}` : ''}`);
      return console.log(target);
    }
    case 'title':
    case 'caption': {
      const text = rest.join(' ').trim();
      if (!text) throw new Error(`Usage: cs ${cmd} "<text>"`);
      await api(`/api/videos/${await videoId(here.video)}`, { method: 'PATCH', body: { [cmd]: text } });
      return console.log(`${cmd} set`);
    }
    case 'stop':
      await api(`/api/videos/${await videoId(rest[0])}/stop`, { body: {} });
      return console.log('stopped');
    case 'note': {
      const [q, vn, where, ...words] = rest;
      const slide = where?.startsWith('s') ? Number(where.slice(1)) : null;
      const at = slide ? null : where?.includes(':') ? Number(where.split(':')[0]) * 60 + Number(where.split(':')[1]) : Number(where);
      const n = await api<{ id: string }>(`/api/videos/${await videoId(q)}/notes`, { body: { versionN: Number(String(vn).replace(/^v/, '')), at, slide, text: words.join(' ') } });
      return console.log(`note ${short(n.id)} (cs fix sends the open notes)`);
    }
    case 'thread': {
      const d = await api<VideoDetail>(`/api/videos/${await videoId(rest[0])}`);
      for (const i of d.thread) if (all || i.kind !== 'tool') console.log(itemLine(i));
      return;
    }
    case 'approve':
      return console.log(line(await api<VideoSummary>(`/api/videos/${await videoId(rest[0])}/approve`, { body: { n: Number(String(rest[1]).replace(/^v/, '')) } })));
    case 'posted':
      return console.log(line(await api<VideoSummary>(`/api/videos/${await videoId(rest[0])}/posted`, { body: { posted: true } })));
    case 'test-render': {
      const id = await videoId(rest[0]);
      let inputId: string | undefined;
      if (opt.input) {
        const hits = (await api<VideoDetail>(`/api/videos/${id}`)).inputs.filter((i) => i.id.startsWith(opt.input!) || i.name.startsWith(opt.input!));
        if (hits.length !== 1) throw new Error(`--input ${opt.input} matches ${hits.length} files`);
        inputId = hits[0]!.id;
      }
      const job = await api<Job>(`/api/videos/${id}/test-render`, { body: { seconds: Number(opt.seconds ?? 10), inputId, gpu: !opt.cpu } });
      return follow(id, job, true);
    }
    case 'gr': {
      const [sub, ...words] = rest;
      const get = async (path: string) => console.log((await api<{ text: string }>(path)).text);
      const q = `q=${encodeURIComponent(words.join(' '))}`;
      if (!sub || sub === 'brief' || sub === 'help') return get('/api/gr/brief');
      if (sub === 'ayah' || sub === 'hadith') return get(`/api/gr/${sub}?${q}`);
      if (sub === 'find') return get(`/api/gr/find?${q}${all ? '&all=1' : ''}`);
      if (sub === 'check' || sub === 'add') {
        if (!words[0]) throw new Error(`Usage: cs gr ${sub} <file>`);
        const r = await api<{ text: string; bad: number }>(`/api/gr/${sub}`, { body: { text: readFileSync(words[0], 'utf8') } });
        console.log(r.text);
        if (r.bad) process.exitCode = 1;
        return;
      }
      if (sub === 'lecture') {
        if (!words[0]) throw new Error('Usage: cs gr lecture <youtube link> ["what to look for"]');
        const v = await api<Video>('/api/gr/lecture', { body: { url: words[0], said: words.slice(1).join(' ') } });
        const job = (await api<VideoDetail>(`/api/videos/${v.id}`)).job;
        return wait && job ? follow(v.id, job, all) : console.log(`The server is on it: ${short(v.id)}`);
      }
      if (sub === 'make') {
        const id = await videoId(words.join(' '));
        const job = await api<Job>(`/api/videos/${id}/make-from-voice`, { body: {} });
        return wait ? follow(id, job, all) : console.log('The server is making it.');
      }
      if (sub === 'scenery') {
        if (words[0] !== 'add') return get('/api/gr/scenery');
        const [, file, ...tags] = words;
        if (!file || !tags.length) throw new Error('Usage: cs gr scenery add <file> "<what it shows>"');
        const r = await api<{ name: string }>(`/api/gr/scenery?tags=${encodeURIComponent(tags.join(' '))}`, { method: 'PUT', raw: createReadStream(file), headers: { 'content-type': 'application/octet-stream' } });
        return console.log(`Added: ${r.name}`);
      }
      if (sub === 'kdenlive') {
        const id = await videoId(words.join(' '));
        const sendExports = async () => {
          const found = await exportsToSend(id);
          for (const e of found) {
            const v = await api<{ n: number }>(`/api/videos/${id}/export`, { method: 'PUT', raw: createReadStream(e.file), headers: { 'content-type': 'application/octet-stream' } });
            e.done();
            console.log(`Sent ${basename(e.file)}: it's version ${v.n}.`);
          }
          return found.length;
        };
        if (send) {
          if (!(await sendExports())) console.log('Nothing new is exported in its folder.');
          return;
        }
        const { project, isNew } = await writeProject(server(), id, await api<KdenliveParts>(`/api/videos/${id}/kdenlive`));
        console.log(`${isNew ? 'New project' : 'The project'}: ${project}`);
        if (noOpen) return;
        openKdenlive(project);
        console.log('Kdenlive is opening. Export the video into the same folder and it comes back as a new version (Ctrl+C stops waiting; later: --send).');
        while (!(await sendExports())) await new Promise((r) => setTimeout(r, 7000));
        return;
      }
      throw new Error(`Unknown: cs gr ${sub}`);
    }
    case 'jobs': {
      const q = rest[0] ? `?videoId=${await videoId(rest[0])}` : '?active=1';
      for (const j of await api<Job[]>(`/api/jobs${q}`)) console.log(`${short(j.id)} ${j.kind} ${j.status} ${j.step ?? ''}${j.error ? ` — ${j.error}` : ''}`);
      return;
    }
    case 'runs': {
      const q = rest[0] ? `?videoId=${await videoId(rest[0])}` : '';
      const k = (n: number) => `${Math.round(n / 1000)}k`;
      const pct = (what: string, a: number | null, b: number | null) => (a == null || b == null ? '' : ` · ${what} ${b >= a ? '+' : ''}${Math.round((b - a) * 100)} %`);
      for (const c of (await api<ClaudeCall[]>(`/api/claude/calls${q}`)).reverse()) {
        // API prices as the stand-in for the plan's usage: output x5, cache write x1.25, cache read x0.1.
        const weighted = c.inputTokens + c.outputTokens * 5 + c.cacheWrite * 1.25 + c.cacheRead * 0.1;
        const when = new Date(c.createdAt).toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
        console.log(
          `${when} ${(c.videoTitle ?? c.task).slice(0, 28).padEnd(28)} ${String(c.turns).padStart(3)} turns · peak ${k(c.peakContext)} · ≈${k(weighted)} weighted · $${c.costUsd.toFixed(2)}` +
            `${pct('5h', c.fiveBefore, c.fiveAfter)}${pct('week', c.weekBefore, c.weekAfter)}${c.fresh ? ' · new session' : ''}${c.ok ? '' : ' · FAILED'}`,
        );
      }
      return;
    }
    case 'todo': {
      const t = (await api<Brain>('/api/brain')).todo.trim();
      return console.log(t || 'Nothing: the pipeline-todo is empty.');
    }
    case 'cancel':
      await api(`/api/jobs/${rest[0]}/cancel`, { body: {} });
      return console.log('cancelled');
    case 'pair': {
      const c = await api<{ code: string }>('/api/pair/code', { body: {} });
      return console.log(`Code: ${c.code} (Settings → Phone in the app, valid 10 minutes)`);
    }
    default:
      console.log(HELP);
      process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
