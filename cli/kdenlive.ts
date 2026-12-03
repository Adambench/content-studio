// `cs gr kdenlive`: a "scenery" video as a Kdenlive project on this computer, each part on its own track, in
// ~/Videos/Content Studio/<title>/. The slow camera moves are Kdenlive's own Transform effect and the captions its own
// subtitles, so everything can be changed there. A project I may have worked on is never written over: a video made
// again gets a new, numbered one. The video I export into that folder goes back as a new version.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { KdenliveItem, KdenliveParts } from '../shared/kdenlive.ts';

const APP = 'org.kde.kdenlive';
const META = '.studio.json';
const VIDEO = /\.mp4$/i;
const [W, H, FPS] = [1080, 1920, 30];

type Meta = { videoId: string; projects: { file: string; made: string }[]; sent: string[] };

const root = () => process.env.CS_KDENLIVE_DIR ?? join(homedir(), 'Videos', 'Content Studio');

function readMeta(folder: string): Meta | null {
  try {
    const m = JSON.parse(readFileSync(join(folder, META), 'utf8')) as Partial<Meta>;
    return m.videoId && m.projects && m.sent ? (m as Meta) : null;
  } catch {
    return null;
  }
}
const writeMeta = (folder: string, meta: Meta) => writeFileSync(join(folder, META), JSON.stringify(meta, null, 1));

function folderOf(videoId: string) {
  if (!existsSync(root())) return null;
  for (const d of readdirSync(root(), { withFileTypes: true })) {
    const folder = join(root(), d.name);
    const meta = d.isDirectory() ? readMeta(folder) : null;
    if (meta?.videoId === videoId) return { folder, meta };
  }
  return null;
}

/** The project of the video's newest making, written if there's none yet; returns its file. */
export async function writeProject(server: string, videoId: string, parts: KdenliveParts): Promise<{ project: string; isNew: boolean }> {
  const title = parts.title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/^[. ]+/, '').trim().slice(0, 80) || 'Video';
  const known = folderOf(videoId);
  const there = known?.meta.projects.find((p) => p.made === parts.made);
  if (known && there && existsSync(join(known.folder, there.file))) return { project: join(known.folder, there.file), isNew: false };
  const folder = known?.folder ?? join(root(), existsSync(join(root(), title)) ? `${title} (${videoId.slice(0, 6)})` : title);
  const meta: Meta = known?.meta ?? { videoId, projects: [], sent: [] };
  let n = 1;
  const named = (k: number) => (k > 1 ? `${title} ${k}` : title);
  const mediaOf = (k: number) => (k > 1 ? `media ${k}` : 'media');
  while (existsSync(join(folder, `${named(n)}.kdenlive`)) || existsSync(join(folder, mediaOf(n)))) n++;
  const name = named(n);
  const media = mediaOf(n);
  mkdirSync(join(folder, media), { recursive: true });
  for (const file of new Set([parts.voice, ...parts.shots, ...parts.cards].map((i) => i.file))) {
    if (file.includes('/') || file.startsWith('.')) throw new Error(`Not a file name: ${file}`);
    const res = await fetch(`${server}/api/videos/${videoId}/kdenlive/${encodeURIComponent(file)}`);
    if (!res.ok || !res.body) throw new Error(`Couldn’t download ${file} (${res.status})`);
    await pipeline(Readable.fromWeb(res.body as never), createWriteStream(join(folder, media, file)));
  }
  const project = join(folder, `${name}.kdenlive`);
  writeFileSync(`${project}.ass`, parts.captions);
  writeFileSync(project, projectXml(parts, { folder, media, name, project }), { flag: 'wx' });
  meta.projects.push({ file: `${name}.kdenlive`, made: parts.made });
  writeMeta(folder, meta);
  return { project, isNew: true };
}

const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const prop = (o: Record<string, string | number>) => Object.entries(o).map(([k, v]) => `  <property name="${k}">${x(String(v))}</property>`).join('\n');

/** Kdenlive's own format (generation 5). */
export function projectXml(parts: KdenliveParts, at: { folder: string; media: string; name: string; project: string }): string {
  const { total } = parts;
  type Bin = { id: number; pid: string; file: string; len: number; type: number; extra: Record<string, string | number> };
  const bins = new Map<string, Bin>();
  const bin = (i: KdenliveItem, type: number, extra: Bin['extra']) => {
    if (!bins.has(i.file)) bins.set(i.file, { id: bins.size + 4, pid: `producer${bins.size}`, file: `${at.media}/${i.file}`, len: i.fileLen, type, extra });
    return bins.get(i.file)!;
  };
  const silent = { audio_index: -1, mute_on_pause: 1 };
  bin(parts.voice, 1, { video_index: -1 });
  for (const s of parts.shots) bin(s, 2, silent);
  for (const c of parts.cards) bin(c, 2, silent);
  const producers = [...bins.values()]
    .map((b) => `<producer id="${b.pid}" in="0" out="${b.len - 1}">
${prop({ length: b.len, eof: 'pause', resource: b.file, mlt_service: 'avformat-novalidate', 'kdenlive:id': b.id, 'kdenlive:clip_type': b.type, 'kdenlive:folderid': -1, 'kdenlive:clipname': b.file.split('/').pop()!.replace(/\.\w+$/, ''), ...b.extra })}
</producer>`)
    .join('\n');
  // Kdenlive's Transform effect: each place slowly comes nearer, or goes away.
  const move = (i: KdenliveItem, k: number) => {
    const rect = (s: number) => `${Math.round((W - W * s) / 2)} ${Math.round((H - H * s) / 2)} ${Math.round(W * s)} ${Math.round(H * s)} 1`;
    const both = (from: string, to: string) => `0=${from};${i.len - 1}=${to}`;
    const [a, b] = k % 2 ? [1.1, 1.02] : [1.02, 1.1];
    return `
    <filter id="move${k}" in="${i.in}" out="${i.in + i.len - 1}">
${prop({ mlt_service: 'qtblend', kdenlive_id: 'qtblend', rect: both(rect(a), rect(b)), rotation: both('0', '0'), rotate_anchor: both('50% 50%', '50% 50%'), compositing: 0, distort: 0 })}
    </filter>`;
  };
  // A track has two playlists. Shots that fade into each other take turns on them, and Kdenlive's "mix" joins them.
  const track = (t: number, label: string, items: KdenliveItem[], audio: boolean, moves = false) => {
    const sides: string[][] = [[], []];
    const ends = [0, 0];
    const mixes: string[] = [];
    let side = 0;
    items.forEach((i, k) => {
      if (i.fade) {
        const before = items[k - 1]!;
        mixes.push(`  <transition id="fade${t}-${k}" in="${i.at}" out="${before.at + before.len}">
${prop({ a_track: 0, b_track: 1, mlt_service: 'luma', kdenlive_id: 'luma', 'kdenlive:mixcut': i.fade, reverse: side, alpha_over: 1 })}
  </transition>`);
        side = 1 - side;
      }
      const b = bins.get(i.file)!;
      const gap = i.at - ends[side]!;
      ends[side] = i.at + i.len;
      sides[side]!.push(`${gap > 0 ? `  <blank length="${gap}"/>\n` : ''}  <entry producer="${b.pid}" in="${i.in}" out="${i.in + i.len - 1}">
    <property name="kdenlive:id">${b.id}</property>${moves ? move(i, k) : ''}
  </entry>`);
    });
    const mark = audio ? '  <property name="kdenlive:audio_track">1</property>\n' : '';
    const hide = audio ? 'video' : 'audio';
    return `<playlist id="playlist${t * 2}">\n${mark}${sides[0]!.join('\n')}\n</playlist>
<playlist id="playlist${t * 2 + 1}">\n${mark}${sides[1]!.join('\n')}\n</playlist>
<tractor id="tractor${t}" in="0" out="${total - 1}">
${prop({ 'kdenlive:track_name': label, 'kdenlive:trackheight': 50, 'kdenlive:timeline_active': 1, ...(audio && { 'kdenlive:audio_track': 1 }) })}
  <track hide="${hide}" producer="playlist${t * 2}"/>
  <track hide="${hide}" producer="playlist${t * 2 + 1}"/>
${mixes.join('\n')}
</tractor>`;
  };
  const uuid = `{${randomUUID()}}`;
  const mix = (i: number, b: number, service: string, extra: Record<string, string | number>) => `  <transition id="transition${i}">
${prop({ a_track: 0, b_track: b, mlt_service: service, kdenlive_id: service, internal_added: 237, always_active: 1, ...extra })}
  </transition>`;
  return `<?xml version="1.0" encoding="utf-8"?>
<mlt LC_NUMERIC="C" producer="main_bin" version="7.33.0" root="${x(at.folder)}">
<profile description="Vertical HD 30 fps" width="${W}" height="${H}" progressive="1" sample_aspect_num="1" sample_aspect_den="1" display_aspect_num="9" display_aspect_den="16" frame_rate_num="${FPS}" frame_rate_den="1" colorspace="709"/>
${producers}
<producer id="black_track" in="0" out="${total - 1}">
${prop({ length: total, eof: 'continue', resource: 'black', aspect_ratio: 1, mlt_service: 'color', mlt_image_format: 'rgba', set_test_audio: 0 })}
</producer>
${track(0, 'My voice', [parts.voice], true)}
${track(1, 'Places', parts.shots, false, true)}
${track(2, 'Ayah and hadith', parts.cards, false)}
<tractor id="${uuid}" in="0" out="${total - 1}">
${prop({ 'kdenlive:uuid': uuid, 'kdenlive:clipname': at.name, 'kdenlive:producer_type': 17, 'kdenlive:id': 3, 'kdenlive:clip_type': 0, 'kdenlive:folderid': 2, 'kdenlive:duration': total, 'kdenlive:sequenceproperties.hasAudio': 1, 'kdenlive:sequenceproperties.hasVideo': 1, 'kdenlive:sequenceproperties.tracksCount': 3, 'kdenlive:sequenceproperties.documentuuid': uuid, 'kdenlive:sequenceproperties.groups': '[]', 'kdenlive:sequenceproperties.guides': '[]', 'kdenlive:sequenceproperties.subtitlesList': JSON.stringify([{ id: 0, name: 'Captions', file: `${at.name}.kdenlive.ass` }]) })}
  <track producer="black_track"/>
  <track producer="tractor0"/>
  <track producer="tractor1"/>
  <track producer="tractor2"/>
${mix(0, 1, 'mix', { sum: 1, accepts_blanks: 1 })}
${mix(1, 2, 'qtblend', { compositing: 0, distort: 0, rotate_center: 0 })}
${mix(2, 3, 'qtblend', { compositing: 0, distort: 0, rotate_center: 0 })}
  <filter id="subtitles">
${prop({ mlt_service: 'avfilter.subtitles', internal_added: 237, 'av.filename': `${at.project}.ass`, 'kdenlive:locked': 1 })}
  </filter>
</tractor>
<playlist id="main_bin">
${prop({ 'kdenlive:folder.-1.2': 'Sequences', 'kdenlive:sequenceFolder': 2, 'kdenlive:docproperties.version': '1.1', 'kdenlive:docproperties.profile': 'vertical_hd_30', 'kdenlive:docproperties.kdenliveversion': '26.08.3', 'kdenlive:docproperties.uuid': uuid, 'kdenlive:docproperties.activetimeline': uuid, 'kdenlive:docproperties.opensequences': uuid, 'kdenlive:docproperties.renderurl': join(at.folder, `${at.name}.mp4`), xml_retain: 1 })}
  <entry producer="${uuid}" in="0" out="0"/>
${[...bins.values()].map((b) => `  <entry producer="${b.pid}" in="0" out="${b.len - 1}"/>`).join('\n')}
</playlist>
<tractor id="projectTractor" in="0" out="${total - 1}">
  <property name="kdenlive:projectTractor">1</property>
  <track producer="${uuid}" in="0" out="${total - 1}"/>
</tractor>
</mlt>
`;
}

export function openKdenlive(project: string) {
  const flat = ['/var/lib/flatpak/app', join(homedir(), '.local/share/flatpak/app')].some((d) => existsSync(join(d, APP)));
  const child = flat ? spawn('flatpak', ['run', APP, project], { detached: true, stdio: 'ignore' }) : spawn('kdenlive', [project], { detached: true, stdio: 'ignore' });
  child.on('error', () => console.error('Kdenlive isn’t installed on this computer.'));
  child.unref();
}

/** The videos exported into the folder that haven't been sent yet and have stopped growing. */
export async function exportsToSend(videoId: string): Promise<{ file: string; done: () => void }[]> {
  const found = folderOf(videoId);
  if (!found) return [];
  const { folder } = found;
  const list = () => readdirSync(folder).filter((f) => VIDEO.test(f)).map((f) => ({ f, s: statSync(join(folder, f)) }));
  const before = new Map(list().map((v) => [v.f, v.s.size]));
  await new Promise((r) => setTimeout(r, 3000));
  return list()
    .filter(({ f, s }) => s.size > 0 && before.get(f) === s.size && Date.now() - s.mtimeMs > 5000 && !readMeta(folder)!.sent.includes(`${f}:${Math.round(s.mtimeMs)}`))
    .sort((a, b) => a.s.mtimeMs - b.s.mtimeMs)
    .map(({ f, s }) => ({
      file: join(folder, f),
      done: () => {
        const meta = readMeta(folder)!;
        writeMeta(folder, { ...meta, sent: [...meta.sent, `${f}:${Math.round(s.mtimeMs)}`] });
      },
    }));
}
