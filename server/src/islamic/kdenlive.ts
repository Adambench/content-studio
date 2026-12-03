import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import { eq } from 'drizzle-orm';
import { EDIT_FORMATS, LOUDNESS_TARGET, emptyEdit, normalizeEdit, type EditClip, type EditSpec } from '../../../shared/edit';
import { config } from '../config';
import { db, newId, now, schema } from '../db';
import { findBinary } from '../lib/bin';
import { emit } from '../lib/events';
import { normalizeLoudness, probe } from '../lib/ffmpeg';
import { badRequest, notFound } from '../lib/http';
import { notify } from '../lib/push';
import { enqueue } from '../jobs/queue';
import { getMedia, mediaPath, readTranscript } from '../services/media';
import { getPiece, getWorkspace } from '../services/pieces';
import { ensureRenderer } from '../studio/browser';
import { BUNDLED_FONTS, composeEdit } from '../studio/compose';
import { motionState } from '../studio/motion';
import { GSAP_FILES, gsapFilePath, runWorker } from '../studio/render';

// Gentle Return's videos open in Kdenlive: what the app prepared from my voice (the cleaned voice, the captions, the
// ayah and hadith cards, the scenery) is written out as a project in ~/Videos/Content Studio/<card>/, each part on its
// own track. The cards are see-through videos that move; the fades between backgrounds and the slow camera moves are
// Kdenlive's own (a mix, a Transform effect), so they can be changed there. I change what I like and render there; a video that appears in that folder comes back to the card as its
// render, in Review. A project I may have worked on is never written over: a new recording makes a new, numbered one.

const FPS = 30;
const APP = 'org.kde.kdenlive';
const META = '.studio.json';
const VIDEO = /\.(mp4|mov|mkv|webm)$/i;
/** Half a fade between two backgrounds, in frames (0.8 s in all). */
const HALF_FADE = 12;
const run = promisify(execFile);

type Meta = {
  pieceId: string;
  projects: { file: string; editId: string; versionId: string; versionNumber: number }[];
  /** Exports already brought back, as `name:mtime`. */
  imported: string[];
};

/** Where the projects live: with my videos, or inside the data folder when it's moved (tests). */
// (The desktop app always sets CONTENT_STUDIO_DATA_DIR, so the folder itself is compared.)
const usualData = () => join(process.env.XDG_DATA_HOME ?? join(homedir(), '.local/share'), 'content-studio');
const root = () => (config.dataDir === usualData() ? join(homedir(), 'Videos', 'Content Studio') : join(config.dataDir, 'kdenlive'));

/** How to start Kdenlive here, or null if it isn't installed. */
export function kdenliveCommand(): string[] | null {
  const own = findBinary('kdenlive');
  if (own) return [own];
  const flatpak = findBinary('flatpak');
  const installed = [join(homedir(), '.local/share/flatpak/app', APP), join('/var/lib/flatpak/app', APP)].some((d) => existsSync(d));
  return flatpak && installed ? [flatpak, 'run', APP] : null;
}

function readMeta(folder: string): Meta | null {
  try {
    return JSON.parse(readFileSync(join(folder, META), 'utf8')) as Meta;
  } catch {
    return null;
  }
}
const writeMeta = (folder: string, meta: Meta) => writeFileSync(join(folder, META), JSON.stringify(meta, null, 1));

function folders(): { folder: string; meta: Meta }[] {
  if (!existsSync(root())) return [];
  return readdirSync(root(), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => {
      const folder = join(root(), d.name);
      const meta = readMeta(folder);
      return meta ? [{ folder, meta }] : [];
    });
}

/** The card's newest project file, if it has one. */
export function projectOf(pieceId: string) {
  const found = folders().find((f) => f.meta.pieceId === pieceId);
  const last = found?.meta.projects.at(-1);
  const file = found && last ? join(found.folder, last.file) : null;
  return file && existsSync(file) ? file : null;
}

export function openProject(pieceId: string) {
  const project = projectOf(pieceId);
  if (!project) throw notFound('This card has no Kdenlive project.');
  const command = kdenliveCommand();
  if (!command) throw badRequest('Kdenlive isn’t installed on this computer.');
  const child = spawn(command[0], [...command.slice(1), project], { detached: true, stdio: 'ignore' });
  child.on('error', (err) => console.error('[kdenlive] could not open', err));
  child.unref();
}

/** The edit's scene cards as see-through videos, moving as they do in the app's render. */
async function drawCards(spec: EditSpec, workspaceId: string, into: string, media: string) {
  const scenes = spec.overlays.filter((o) => o.type === 'scene');
  if (!scenes.length) return [];
  await mkdir(config.tmpDir, { recursive: true });
  const work = await mkdtemp(join(config.tmpDir, 'kdenlive-'));
  const chrome = await ensureRenderer();
  try {
    const cards: { file: string; start: number; end: number }[] = [];
    const count: Record<string, number> = {};
    for (const [i, o] of scenes.entries()) {
      const len = o.end - o.start;
      const { html } = composeEdit({
        spec: { ...emptyEdit(), format: spec.format, captions: { ...spec.captions, enabled: false }, clips: [], overlays: [{ ...o, start: 0, end: len }] },
        mascot: getWorkspace(workspaceId).mascot,
        media: new Map(),
        transcripts: {},
        clipSource: () => null,
        brollSource: () => null,
        fileUrl: (id) => id,
        fontUrl: (f) => `fonts/${f}`,
        scripts: GSAP_FILES,
        preview: false,
        length: len,
      });
      const dir = join(work, `card${i}`);
      await mkdir(join(dir, 'fonts'), { recursive: true });
      for (const f of BUNDLED_FONTS.flatMap((f) => f.files)) await copyFile(join(config.assetsDir, 'fonts', f), join(dir, 'fonts', f));
      for (const f of GSAP_FILES) await copyFile(gsapFilePath(f), join(dir, f));
      const clear = '<style>html,body,#root,[data-composition-id]{background:transparent !important}</style>';
      await writeFile(join(dir, 'index.html'), html.replace(/<audio [^>]*><\/audio>/g, '').replace('</head>', `${clear}</head>`));
      const kind = ('preset' in o && typeof o.preset === 'string' && o.preset) || 'scene';
      count[kind] = (count[kind] ?? 0) + 1;
      const name = `${kind} card${count[kind] > 1 ? ` ${count[kind]}` : ''}.mov`;
      const drawn = join(dir, 'drawn.mov');
      await runWorker({ projectDir: dir, output: drawn, format: 'mov' }, chrome, () => {}, () => {}, new AbortController().signal);
      // The same picture, see-through parts and all, in about a tenth of the space (lossless QuickTime Animation).
      await run(findBinary('ffmpeg') ?? 'ffmpeg', ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', drawn, '-an', '-c:v', 'qtrle', '-pix_fmt', 'argb', join(into, media, name)]);
      cards.push({ file: `${media}/${name}`, start: o.start, end: o.end });
    }
    return cards;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

const assTime = (t: number) => new Date(Math.round(t * 1000)).toISOString().slice(12, 22);
/** "#RRGGBB" as an ASS colour. */
const assColour = (hex: string) => `&H00${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase();

/** The captions as a styled subtitle file, a few words a line, each word lighting up as it's said; none while a card shows the words itself. */
async function captionsFile(spec: EditSpec, hidden: { start: number; end: number }[]) {
  const voice = spec.audio.voiceover;
  const transcript = voice ? await readTranscript(voice.mediaId) : null;
  const { width: W, height: H } = EDIT_FORMATS[spec.format];
  const lines: { start: number; end: number; text: string }[] = [];
  const centi = (t: number) => Math.round(t * 100);
  for (const segment of transcript?.segments ?? []) {
    let line: { start: number; end: number; word: string }[] = [];
    const words = segment.words ?? [];
    words.forEach((w, i) => {
      line.push(w);
      if (line.length >= (spec.captions.maxWords || 6) || i === words.length - 1 || /[.?!:,]$/.test(w.word)) {
        // \k<centiseconds> before a word: how long until the next one lights.
        const lit = line.map((x, j) => `{\\k${Math.max(0, centi(line[j + 1]?.start ?? x.end) - centi(x.start))}}${x.word.trim().replace(/[{}\n\\]/g, ' ')}`);
        lines.push({ start: line[0].start, end: line[line.length - 1].end, text: lit.join(' ').replace(/ (\{\\k\d+\})-/g, '$1-') });
        line = [];
      }
    });
  }
  const shown = lines.flatMap((l) => {
    const middle = (l.start + l.end) / 2;
    if (hidden.some((c) => middle > c.start && middle < c.end)) return [];
    // A line that starts while a card is still leaving waits for it, its first word lighting that much sooner.
    const card = hidden.find((c) => l.start >= c.start && l.start < c.end);
    if (!card) return [l];
    const late = centi(card.end) - centi(l.start);
    return [{ ...l, start: card.end, text: l.text.replace(/\\k(\d+)/, (_, n) => `\\k${Math.max(0, Number(n) - late)}`) }];
  });
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Inter,${Math.round(56 * spec.captions.size)},${assColour(spec.captions.highlight)},${assColour(spec.captions.color)},&H00101010,&H80000000,-1,0,0,0,100,100,0,0,1,3,2,2,90,90,${Math.round(H * (1 - spec.captions.position))},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${shown.map((l) => `Dialogue: 0,${assTime(l.start)},${assTime(l.end)},Default,,0,0,0,,${l.text}`).join('\n')}
`;
}

type Bin = { id: number; pid: string; file: string; len: number; service: string; type: number; extra?: Record<string, string | number> };
type Item = { bin: Bin; at: number; in: number; len: number; motion?: EditClip['motion']; fade?: boolean };

const x = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fr = (t: number) => Math.round(t * FPS);
const prop = (o: Record<string, string | number>) => Object.entries(o).map(([k, v]) => `  <property name="${k}">${x(String(v))}</property>`).join('\n');
const seconds = async (file: string) => Number((await run(findBinary('ffprobe') ?? 'ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])).stdout);

/** Write the card's edit (a version of it) out as a new Kdenlive project; returns the project file. */
export async function exportProject(pieceId: string, edit: { editId: string; version: number }) {
  const piece = getPiece(pieceId);
  const version = db
    .select()
    .from(schema.editVersions)
    .where(eq(schema.editVersions.editId, edit.editId))
    .all()
    .find((v) => v.number === edit.version);
  if (!version) throw notFound('Version not found');
  const spec = normalizeEdit(version.spec);
  const { width: W, height: H } = EDIT_FORMATS[spec.format];

  const title = piece.title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Video';
  const known = folders().find((f) => f.meta.pieceId === pieceId);
  const folder = known?.folder ?? (existsSync(join(root(), title)) ? join(root(), `${title} (${pieceId.slice(0, 6)})`) : join(root(), title));
  const meta: Meta = known?.meta ?? { pieceId, projects: [], imported: [] };
  let n = meta.projects.length + 1;
  while (existsSync(join(folder, `${title}${n > 1 ? ` ${n}` : ''}.kdenlive`))) n++;
  const name = `${title}${n > 1 ? ` ${n}` : ''}`;
  const media = n > 1 ? `media ${n}` : 'media';
  await mkdir(join(folder, media), { recursive: true });
  const project = join(folder, `${name}.kdenlive`);

  // ---- the parts ----
  const bins: Bin[] = [];
  const add = (file: string, service: string, type: number, len: number, extra?: Bin['extra']) => {
    const b = { id: bins.length + 4, pid: `producer${bins.length}`, file, len, service, type, extra };
    bins.push(b);
    return b;
  };
  const copy = async (mediaId: string, as: string) => {
    const from = mediaPath(getMedia(mediaId));
    const file = `${media}/${as}${extname(from)}`;
    await copyFile(from, join(folder, file));
    return file;
  };
  if (!spec.audio.voiceover) throw badRequest('This edit has no voice recording.');
  const voiceFile = await copy(spec.audio.voiceover.mediaId, 'voice');
  const voiceBin = add(voiceFile, 'avformat-novalidate', 1, Math.floor((await seconds(join(folder, voiceFile))) * FPS), { video_index: -1 });
  const backgrounds = new Map<string, Bin>();
  for (const clip of spec.clips) {
    if (backgrounds.has(clip.mediaId)) continue;
    const file = await copy(clip.mediaId, `background ${backgrounds.size + 1}`);
    backgrounds.set(clip.mediaId, add(file, 'avformat-novalidate', 3, Math.floor((await seconds(join(folder, file))) * FPS), { audio_index: -1, mute_on_pause: 1 }));
  }
  let clock = 0;
  const shots = spec.clips.map((c) => {
    const bin = backgrounds.get(c.mediaId)!;
    const at = fr(clock);
    clock += c.out - c.in;
    return { bin, at, in: fr(c.in), len: Math.min(fr(clock) - at, bin.len - fr(c.in)), motion: c.motion, wanted: c.transition?.type === 'fade' };
  });
  // A fade needs both shots to run half of it past the cut: only where their files are long enough.
  const roomy = (s: (typeof shots)[number]) => s.len > 4 * HALF_FADE && s.bin.len >= s.len + 2 * HALF_FADE;
  const fades = shots.map((s, i) => i > 0 && s.wanted && roomy(s) && roomy(shots[i - 1]) && shots[i - 1].at + shots[i - 1].len === s.at);
  const sceneItems: Item[] = shots.map((s, i) => {
    const lead = fades[i] ? HALF_FADE : 0;
    const len = lead + s.len + (fades[i + 1] ? HALF_FADE : 0);
    return { bin: s.bin, at: s.at - lead, in: Math.max(0, Math.min(s.in - lead, s.bin.len - len)), len, motion: s.motion, fade: fades[i] };
  });
  const total = Math.max(fr(clock), voiceBin.len);
  const cards = await drawCards(spec, piece.workspaceId, folder, media);
  const lengths = await Promise.all(cards.map(async (c) => Math.floor((await seconds(join(folder, c.file))) * FPS)));
  const cardItems: Item[] = cards.map((c, i) => ({ bin: add(c.file, 'avformat-novalidate', 2, lengths[i], { audio_index: -1, mute_on_pause: 1 }), at: fr(c.start), in: 0, len: Math.min(fr(c.end) - fr(c.start), lengths[i]) }));
  const voiceItems: Item[] = [{ bin: voiceBin, at: 0, in: 0, len: voiceBin.len }];
  // A picture that writes the words itself (ink on paper) has no captions: the whole of it counts as a card.
  await writeFile(`${project}.ass`, await captionsFile(spec, spec.captions.enabled ? spec.overlays.filter((o) => o.type === 'scene') : [{ start: 0, end: Infinity }]));

  // ---- the project (Kdenlive's own format, generation 5) ----
  const producers = bins
    .map((b) => `<producer id="${b.pid}" in="0" out="${b.len - 1}">
${prop({ length: b.len, eof: 'pause', resource: b.file, mlt_service: b.service, 'kdenlive:id': b.id, 'kdenlive:clip_type': b.type, 'kdenlive:folderid': -1, 'kdenlive:clipname': b.file.split('/').pop()!.replace(/\.\w+$/, ''), ...b.extra })}
</producer>`)
    .join('\n');
  // Kdenlive's Transform effect, from where the move starts to where it ends.
  const move = (it: Item) => {
    if (!it.motion || it.motion === 'none') return '';
    const rect = (end: 0 | 1) => {
      const m = motionState(it.motion!, end, W, H);
      return `${Math.round((W - W * m.scale) / 2 + m.x)} ${Math.round((H - H * m.scale) / 2 + m.y)} ${Math.round(W * m.scale)} ${Math.round(H * m.scale)} 1`;
    };
    const both = (from: string, to: string) => `0=${from};${it.len - 1}=${to}`;
    return `
    <filter id="move${it.at}" in="${it.in}" out="${it.in + it.len - 1}">
${prop({ mlt_service: 'qtblend', kdenlive_id: 'qtblend', rect: both(rect(0), rect(1)), rotation: both('0', '0'), rotate_anchor: both('50% 50%', '50% 50%'), compositing: 0, distort: 0 })}
    </filter>`;
  };
  const playlist = (id: string, items: Item[], audio: boolean) => {
    let at = 0;
    const body = items.map((it) => {
      const gap = it.at - at;
      at = it.at + it.len;
      return `${gap > 0 ? `  <blank length="${gap}"/>\n` : ''}  <entry producer="${it.bin.pid}" in="${it.in}" out="${it.in + it.len - 1}">
    <property name="kdenlive:id">${it.bin.id}</property>${move(it)}
  </entry>`;
    });
    return `<playlist id="${id}">\n${audio ? '  <property name="kdenlive:audio_track">1</property>\n' : ''}${body.join('\n')}\n</playlist>`;
  };
  // A track has two playlists. Shots that fade into each other take turns on them, and Kdenlive's "mix" joins them.
  const track = (t: number, label: string, items: Item[], audio: boolean) => {
    const sides: Item[][] = [[], []];
    const mixes: string[] = [];
    let side = 0;
    items.forEach((it, i) => {
      if (it.fade) {
        const from = side;
        side = 1 - side;
        const prev = items[i - 1];
        mixes.push(`  <transition id="fade${t}-${i}" in="${it.at}" out="${prev.at + prev.len}">
${prop({ a_track: 0, b_track: 1, mlt_service: 'luma', kdenlive_id: 'luma', 'kdenlive:mixcut': HALF_FADE, reverse: from, alpha_over: 1 })}
  </transition>`);
      }
      sides[side].push(it);
    });
    return `${playlist(`playlist${t * 2}`, sides[0], audio)}
${playlist(`playlist${t * 2 + 1}`, sides[1], audio)}
<tractor id="tractor${t}" in="0" out="${total - 1}">
${prop({ 'kdenlive:track_name': label, 'kdenlive:trackheight': 50, 'kdenlive:timeline_active': 1, ...(audio && { 'kdenlive:audio_track': 1 }) })}
  <track hide="${audio ? 'video' : 'audio'}" producer="playlist${t * 2}"/>
  <track hide="${audio ? 'video' : 'audio'}" producer="playlist${t * 2 + 1}"/>
${mixes.join('\n')}
</tractor>`;
  };
  const uuid = `{${randomUUID()}}`;
  const mix = (i: number, b: number, service: string, extra: Record<string, string | number>) => `  <transition id="transition${i}">
${prop({ a_track: 0, b_track: b, mlt_service: service, kdenlive_id: service, internal_added: 237, always_active: 1, ...extra })}
  </transition>`;
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<mlt LC_NUMERIC="C" producer="main_bin" version="7.33.0" root="${x(folder)}">
<profile description="Vertical HD 30 fps" width="${W}" height="${H}" progressive="1" sample_aspect_num="1" sample_aspect_den="1" display_aspect_num="9" display_aspect_den="16" frame_rate_num="${FPS}" frame_rate_den="1" colorspace="709"/>
${producers}
<producer id="black_track" in="0" out="${total - 1}">
${prop({ length: total, eof: 'continue', resource: 'black', aspect_ratio: 1, mlt_service: 'color', mlt_image_format: 'rgba', set_test_audio: 0 })}
</producer>
${track(0, 'My voice', voiceItems, true)}
${track(1, 'Background', sceneItems, false)}
${track(2, 'Ayah and hadith', cardItems, false)}
<tractor id="${uuid}" in="0" out="${total - 1}">
${prop({ 'kdenlive:uuid': uuid, 'kdenlive:clipname': name, 'kdenlive:producer_type': 17, 'kdenlive:id': 3, 'kdenlive:clip_type': 0, 'kdenlive:folderid': 2, 'kdenlive:duration': total, 'kdenlive:sequenceproperties.hasAudio': 1, 'kdenlive:sequenceproperties.hasVideo': 1, 'kdenlive:sequenceproperties.tracksCount': 3, 'kdenlive:sequenceproperties.documentuuid': uuid, 'kdenlive:sequenceproperties.groups': '[]', 'kdenlive:sequenceproperties.guides': '[]', 'kdenlive:sequenceproperties.subtitlesList': JSON.stringify([{ id: 0, name: 'Captions', file: `${name}.kdenlive.ass` }]) })}
  <track producer="black_track"/>
  <track producer="tractor0"/>
  <track producer="tractor1"/>
  <track producer="tractor2"/>
${mix(0, 1, 'mix', { sum: 1, accepts_blanks: 1 })}
${mix(1, 2, 'qtblend', { compositing: 0, distort: 0, rotate_center: 0 })}
${mix(2, 3, 'qtblend', { compositing: 0, distort: 0, rotate_center: 0 })}
  <filter id="subtitles">
${prop({ mlt_service: 'avfilter.subtitles', internal_added: 237, 'av.filename': `${project}.ass`, 'kdenlive:locked': 1 })}
  </filter>
</tractor>
<playlist id="main_bin">
${prop({ 'kdenlive:folder.-1.2': 'Sequences', 'kdenlive:sequenceFolder': 2, 'kdenlive:docproperties.version': '1.1', 'kdenlive:docproperties.profile': 'vertical_hd_30', 'kdenlive:docproperties.kdenliveversion': '26.08.3', 'kdenlive:docproperties.uuid': uuid, 'kdenlive:docproperties.activetimeline': uuid, 'kdenlive:docproperties.opensequences': uuid, 'kdenlive:docproperties.renderurl': join(folder, `${name}.mp4`), xml_retain: 1 })}
  <entry producer="${uuid}" in="0" out="0"/>
${bins.map((b) => `  <entry producer="${b.pid}" in="0" out="${b.len - 1}"/>`).join('\n')}
</playlist>
<tractor id="projectTractor" in="0" out="${total - 1}">
  <property name="kdenlive:projectTractor">1</property>
  <track producer="${uuid}" in="0" out="${total - 1}"/>
</tractor>
</mlt>
`;
  await writeFile(project, xml);
  meta.projects.push({ file: `${name}.kdenlive`, editId: edit.editId, versionId: version.id, versionNumber: version.number });
  writeMeta(folder, meta);
  emit({ type: 'changed', entity: 'pieces', workspaceId: piece.workspaceId, id: pieceId });
  return project;
}

// ---- the video I export comes back ----

/** Sizes seen last time: a file still growing waits. */
const sizes = new Map<string, number>();
const queued = new Set<string>();

async function look() {
  for (const { folder, meta } of folders()) {
    for (const file of readdirSync(folder).filter((f) => VIDEO.test(f))) {
      const path = join(folder, file);
      const s = statSync(path);
      const key = `${file}:${Math.round(s.mtimeMs)}`;
      if (meta.imported.includes(key) || queued.has(path)) continue;
      const before = sizes.get(path);
      sizes.set(path, s.size);
      if (before !== s.size || Date.now() - s.mtimeMs < 5000) continue;
      // An MP4 still being written can't be read yet.
      const info = await probe(path).catch(() => null);
      if (!info?.durationMs) continue;
      queued.add(path);
      enqueue('islamic.import', { folder, file }, { maxAttempts: 1 });
    }
  }
}

export function watchExports() {
  let busy = false;
  setInterval(() => {
    if (busy) return;
    busy = true;
    look()
      .catch((err) => console.warn('[kdenlive] could not look for exports', err))
      .finally(() => (busy = false));
  }, 10_000).unref();
}

/** A finished video becomes the card's render (its sound levelled like any other), and the card waits in Review. */
export async function saveFinished(piece: typeof schema.pieces.$inferSelect, path: string, made: { editId: string; versionId: string; versionNumber: number }, label: string) {
  const info = await probe(path);
  const mediaId = newId();
  const dir = join(config.mediaDir, piece.workspaceId);
  await mkdir(dir, { recursive: true });
  const ext = extname(path).toLowerCase();
  const fileName = `${mediaId}${ext}`;
  const out = join(dir, fileName);
  const levelled = ext === '.mp4' && info.hasAudio && (await normalizeLoudness(path, out, LOUDNESS_TARGET));
  if (!levelled) await copyFile(path, out);
  const title = piece.title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Video';
  db.insert(schema.media)
    .values({
      id: mediaId,
      workspaceId: piece.workspaceId,
      pieceId: piece.id,
      kind: 'video',
      source: 'render',
      originalName: `${title} · ${label}${ext}`,
      fileName,
      mime: ext === '.webm' ? 'video/webm' : ext === '.mov' ? 'video/quicktime' : ext === '.mkv' ? 'video/x-matroska' : 'video/mp4',
      size: (await stat(out)).size,
      durationMs: info.durationMs,
      width: info.width,
      height: info.height,
    })
    .run();
  enqueue('media.probe', { mediaId });
  const renderId = newId();
  db.insert(schema.renders)
    .values({ id: renderId, workspaceId: piece.workspaceId, editId: made.editId, pieceId: piece.id, versionId: made.versionId, versionNumber: made.versionNumber, status: 'done', progress: 1, stage: 'Done', mediaId, durationMs: info.durationMs, finishedAt: now() })
    .run();
  if (['film', 'making', 'edit', 'fixing'].includes(piece.stage)) db.update(schema.pieces).set({ stage: 'review', updatedAt: now() }).where(eq(schema.pieces.id, piece.id)).run();
  emit({ type: 'changed', entity: 'media', workspaceId: piece.workspaceId, id: mediaId });
  emit({ type: 'changed', entity: 'renders', workspaceId: piece.workspaceId, id: renderId, pieceId: piece.id });
  emit({ type: 'changed', entity: 'pieces', workspaceId: piece.workspaceId, id: piece.id });
  await notify('Ready to watch', `“${piece.title}”`, `/c/${piece.id}`);
}

/** A video exported into the card's folder comes back to the card. */
export async function importExportJob({ folder, file }: { folder: string; file: string }) {
  const path = join(folder, file);
  try {
    const meta = readMeta(folder);
    if (!meta) return;
    // A project saved under the same name as the video, else the newest.
    const made = meta.projects.find((p) => p.file.replace(/\.kdenlive$/, '') === file.replace(VIDEO, '')) ?? meta.projects.at(-1);
    const piece = db.select().from(schema.pieces).where(eq(schema.pieces.id, meta.pieceId)).get();
    if (!made || !piece) return;
    const mtime = Math.round(statSync(path).mtimeMs);
    await saveFinished(piece, path, made, 'Kdenlive');
    meta.imported.push(`${file}:${mtime}`);
    writeMeta(folder, meta);
  } finally {
    queued.delete(path);
  }
}
