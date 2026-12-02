import { execFile as execFileCb } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { and, eq } from 'drizzle-orm';
import { config } from '../config';
import { db, newId, schema } from '../db';
import { requireBinary } from '../lib/bin';
import { getSetting } from '../lib/settings';
import { clipToolsInstalled } from '../services/cliptools';
import { adoptFile, deleteMedia, type MediaRow } from '../services/media';
import { speakersOf } from '../studio/reframe';

// Gentle Return's scenery: calm clips with nobody in them, behind my voice. A page's library is its media with the
// asset type `scenery`; a clip's tags (what it shows) are in its notes, "scenery: night sky stars". In order: my own
// footage (`npm run gr -- scenery add <file|folder> "<tags>"`), then free stock clips from Pexels when a key is set
// (downloaded the first time a script asks for something the library hasn't got, their sound taken off; one whose
// page name says a person may be in it is never taken, and with the clip tools installed one where the face scan
// finds a face is thrown away), and when
// the library is empty, three slow gradients in the page's colours made here, so a video can always be made.

const execFile = promisify(execFileCb);

/** What a Gentle Return video shows when its Notes name no scenery. */
export const DEFAULT_SCENERY = ['night sky stars', 'desert dunes', 'mountains clouds', 'ocean waves', 'forest light', 'rain window', 'sunrise horizon', 'lantern night', 'mosque architecture', 'calm lake'];

/**
 * Words in a stock clip's page name that mean a person may be in it: never used. Faces are never seen, women never
 * shown, and a prophet or companion is never pictured, so anything that might hold a person is left out.
 */
const PEOPLE = /\b(man|men|woman|women|girl|girls|boy|boys|lady|ladies|person|people|couple|family|child|children|kid|kids|baby|mother|father|bride|groom|guy|guys|friends?|crowd|hiker|tourists?|travell?er|model|dancer|dancing|dance|selfie|portrait|face|hands?|feet|foot|legs?|body|muslims?|praying|prayer|worshipp?ers?|pilgrims?|students?|teacher|worker|farmer|fisherman|silhouette|walking|running|sitting|standing|player|surfer|swimmer|cyclist|rider|driver|wedding|party|concert|music|musician|guitar|piano|singer|dj)\b/i;

const tagsOf = (m: Pick<MediaRow, 'notes'>) => (/scenery:\s*([^;\n]*)/i.exec(m.notes)?.[1] ?? '').toLowerCase();
const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2);

export function listScenery(workspaceId: string) {
  return db
    .select()
    .from(schema.media)
    .where(and(eq(schema.media.workspaceId, workspaceId), eq(schema.media.assetType, 'scenery'), eq(schema.media.kind, 'video')))
    .all()
    .filter((m) => (m.durationMs ?? 0) >= 3000 || m.durationMs === null);
}

/** How well a clip's tags answer a wish ("night sky"): the share of its words they hold. */
function fit(m: MediaRow, wish: string) {
  const want = words(wish);
  const have = new Set(words(tagsOf(m)));
  return want.length ? want.filter((w) => have.has(w)).length / want.length : 0;
}

/** A clip from my own folder or file into the library, with what it shows. */
export async function addScenery(workspaceId: string, file: string, name: string, tags: string) {
  const tmp = join(config.tmpDir, `${newId()}.mp4`);
  await mkdir(config.tmpDir, { recursive: true });
  // Kept without its sound: scenery is always muted, and no music can come in with it.
  await execFile(requireBinary('ffmpeg'), ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', file, '-map', '0:v:0', '-an', '-c', 'copy', '-movflags', '+faststart', tmp]);
  const m = await adoptFile(workspaceId, tmp, name.replace(/\.[^.]+$/, '') + '.mp4', 'video/mp4', { assetType: 'scenery', source: 'upload' });
  return setNotes(m.id, `scenery: ${tags.toLowerCase()}; mine`);
}

function setNotes(id: string, notes: string) {
  db.update(schema.media).set({ notes }).where(eq(schema.media.id, id)).run();
  return db.select().from(schema.media).where(eq(schema.media.id, id)).get()!;
}

type PexelsVideo = { id: number; width: number; height: number; duration: number; url: string; user?: { name?: string }; video_files: { quality: string | null; file_type: string; width: number; height: number; link: string }[] };

const pexelsBase = () => process.env.CS_PEXELS_API ?? 'https://api.pexels.com';
export const pexelsKey = () => process.env.PEXELS_API_KEY || getSetting('pexelsKey') || '';

/** Up to `count` new Pexels clips for a wish, with nobody in them, into the library. */
async function fromPexels(workspaceId: string, wish: string, count: number, have: Set<string>): Promise<MediaRow[]> {
  const key = pexelsKey();
  if (!key) return [];
  const res = await fetch(`${pexelsBase()}/videos/search?query=${encodeURIComponent(wish)}&orientation=portrait&size=medium&per_page=30`, { headers: { Authorization: key }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Pexels answered ${res.status}${res.status === 401 ? ' (check the key)' : ''}`);
  const found = ((await res.json()) as { videos?: PexelsVideo[] }).videos ?? [];
  const out: MediaRow[] = [];
  for (const v of found) {
    if (out.length >= count) break;
    if (have.has(`pexels:${v.id}`) || v.duration < 6 || PEOPLE.test(v.url.replace(/[-/]/g, ' '))) continue;
    // Full HD upright when there is one, else the nearest size at least 1280 tall.
    const files = v.video_files.filter((f) => f.file_type === 'video/mp4' && f.height >= f.width && f.height >= 1280).sort((a, b) => Math.abs(a.height - 1920) - Math.abs(b.height - 1920));
    const file = files[0];
    if (!file) continue;
    await mkdir(config.tmpDir, { recursive: true });
    const raw = join(config.tmpDir, `pexels-${v.id}.raw.mp4`);
    try {
      const got = await fetch(file.link, { signal: AbortSignal.timeout(180_000) });
      if (!got.ok || !got.body) continue;
      await pipeline(Readable.fromWeb(got.body as import('node:stream/web').ReadableStream), createWriteStream(raw));
      const slug = /\/video\/([^/]+?)-\d+\/?$/.exec(v.url)?.[1]?.replace(/-/g, ' ') ?? wish;
      const m = await addScenery(workspaceId, raw, `pexels-${v.id}.mp4`, `${wish} ${slug}`);
      have.add(`pexels:${v.id}`);
      // A face anywhere in it (when the clip tools are here to look): never used.
      if (clipToolsInstalled()) {
        const scan = await speakersOf(m.id).catch(() => null);
        if (scan?.shots.some((shot) => shot.tracks.some((t) => t.n >= 1))) {
          await deleteMedia(m.id);
          continue;
        }
      }
      out.push(setNotes(m.id, `scenery: ${`${wish} ${slug}`.toLowerCase()}; pexels:${v.id} by ${v.user?.name ?? 'unknown'} (Pexels licence) ${v.url}`));
    } finally {
      await rm(raw, { force: true });
    }
  }
  return out;
}

/** Slow gradients in the page's colours, for when there's no scenery at all (made once). */
const BACKDROPS = [
  { name: 'Emerald night', c0: '0x1d6b54', c1: '0x06140f', tags: 'generated emerald night' },
  { name: 'Navy night', c0: '0x24467a', c1: '0x060b18', tags: 'generated navy night' },
  { name: 'Deep teal', c0: '0x1a6670', c1: '0x08121a', tags: 'generated teal night' },
];

async function makeBackdrops(workspaceId: string) {
  const out: MediaRow[] = [];
  await mkdir(config.tmpDir, { recursive: true });
  for (const b of BACKDROPS) {
    const tmp = join(config.tmpDir, `${newId()}.mp4`);
    const src = `gradients=s=1080x1920:r=30:d=24:c0=${b.c0}:c1=${b.c1}:x0=540:y0=0:x1=540:y1=1920:speed=0.004:type=linear`;
    await execFile(requireBinary('ffmpeg'), ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-f', 'lavfi', '-i', src, '-vf', 'noise=alls=4:allf=t,vignette=PI/6,format=yuv420p', '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-movflags', '+faststart', tmp]);
    const m = await adoptFile(workspaceId, tmp, `${b.name}.mp4`, 'video/mp4', { assetType: 'scenery', source: 'generated' });
    out.push(setNotes(m.id, `scenery: ${b.tags}; made here`));
  }
  return out;
}

/**
 * The library ready for these wishes (gaps filled from Pexels when a key is set), and `next(wish, seconds)`: the best
 * clip for a wish not used yet in this video, one at least that long first. `notes` says what it couldn't find.
 */
export async function pickScenery(workspaceId: string, wishes: string[], seed: string): Promise<{ next: (wish: string, seconds?: number) => MediaRow; notes: string[] }> {
  const notes: string[] = [];
  // The gradients made here stand in only while there's nothing else.
  const made = (m: MediaRow) => /made here/.test(m.notes);
  let library = listScenery(workspaceId).filter((m) => !made(m));
  const have = new Set(library.flatMap((m) => /pexels:\d+/.exec(m.notes)?.[0] ?? []));
  const distinct = [...new Set(wishes)];
  let downloads = 0;
  for (const wish of distinct) {
    const matches = library.filter((m) => fit(m, wish) >= 0.5).length;
    const want = Math.min(2, wishes.filter((w) => w === wish).length + 1) - matches;
    if (want <= 0 || downloads >= 8 || !pexelsKey()) continue;
    try {
      const got = await fromPexels(workspaceId, wish, want, have);
      downloads += got.length;
      library = [...library, ...got];
      if (!got.length) notes.push(`Pexels had nothing without people for “${wish}”`);
    } catch (err) {
      notes.push(`Pexels: ${err instanceof Error ? err.message : String(err)}`);
      break;
    }
  }
  if (!library.length) {
    const old = listScenery(workspaceId).filter(made);
    library = old.length ? old : await makeBackdrops(workspaceId);
    notes.push(pexelsKey() ? 'No scenery found: plain gradients for now' : 'No scenery yet: plain gradients. Add my own clips (`npm run gr -- scenery add`) or a free Pexels key (`npm run gr -- pexels <key>`)');
  }
  // A fixed order per video (its id), so making it again picks the same clips.
  const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const used = new Map<string, number>();
  const long = (m: MediaRow, seconds: number) => ((m.durationMs ?? 20000) / 1000 >= seconds ? 1 : 0);
  const next = (wish: string, seconds = 0) => {
    const ranked = [...library].sort(
      (a, b) => (used.get(a.id) ?? 0) - (used.get(b.id) ?? 0) || Math.sign(fit(b, wish) - fit(a, wish)) || long(b, seconds) - long(a, seconds) || hash(seed + a.id) - hash(seed + b.id),
    );
    const best = ranked.find((m) => !used.has(m.id) && fit(m, wish) > 0) ?? ranked[0];
    used.set(best.id, (used.get(best.id) ?? 0) + 1);
    return best;
  };
  return { next, notes };
}
