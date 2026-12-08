import { copyFile, link, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
import { config } from '../config.ts';
import { withGpu } from '../engine/gpu.ts';
import { ensureChrome, renderProject } from '../engine/render.ts';
import { requireBinary, run } from '../lib/proc.ts';

// The picture of Gentle Return's videos, worked out from my words and their times by the look's page
// (assets/looks/<look>.js after common.js): no model call.
// "ink" (the usual one): a long sheet of paper writes my words as I say them, draws the things they name (never a
// person, an animal or the unseen), counts what is counted, and frames each ayah and hadith in gold with its source.
// "scenery" (`Look: scenery` in the notes): my words over real places (scenery.ts), each lighting up as I say it.
// "lecture": a clip of someone's lecture (clip.ts): footage or scenery, two-line captions, the speaker named.
// "paper" (`Look: paper`): a land cut out of paper, lit from behind, showing what my words name, night to dawn.

export type Look = 'ink' | 'scenery' | 'paper' | 'pattern' | 'lecture';
export type Unit = { words: [string, number, number][]; quote?: { citation: string; arabic?: string } };

/** "Look: scenery", "Look: paper" or "Look: pattern" in the notes; ink on paper when they name none. */
export function lookOf(notes: string): Look {
  const m = /^\s*look\s*:\s*(.+)$/im.exec(notes);
  const named = m ? m[1]!.trim().toLowerCase() : '';
  if (/^(scenery|footage|film)\b/.test(named)) return 'scenery';
  if (/^(paper|cut paper|lantern)\b/.test(named)) return 'paper';
  if (/^(patterns?|geometry|geometric)\b/.test(named)) return 'pattern';
  return 'ink';
}

/** "Drawings: none", or "Drawings: no door, no moon": what the sheet leaves out. */
export function skippedDrawings(notes: string) {
  const m = /^\s*drawings?\s*:\s*(.+)$/im.exec(notes);
  if (!m) return [];
  const list = m[1]!.toLowerCase().split(/[,;·]/).map((s) => s.trim());
  if (list.some((s) => /^(none|no|off)$/.test(s))) return ['all'];
  return list.flatMap((s) => (/^no\s+(\w+)/.exec(s) ? [/^no\s+(\w+)/.exec(s)![1]!] : []));
}

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
const ARABIC = 'U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC';
const FACES = [
  ['Playfair Display', '400 900', 'playfair-display-latin-wght-normal.woff2', LATIN],
  ['Playfair Display', '400 900', 'playfair-display-latin-ext-wght-normal.woff2', LATIN_EXT],
  ['Inter', '100 900', 'inter-latin-wght-normal.woff2', LATIN],
  ['Inter', '100 900', 'inter-latin-ext-wght-normal.woff2', LATIN_EXT],
  ['Noto Naskh Arabic', '400 700', 'noto-naskh-arabic-arabic-wght-normal.woff2', ARABIC],
  ['Noto Naskh Arabic', '400 700', 'noto-naskh-arabic-latin-wght-normal.woff2', LATIN],
  ['Noto Naskh Arabic', '400 700', 'noto-naskh-arabic-latin-ext-wght-normal.woff2', LATIN_EXT],
] as const;
const ASSETS = join(config.repoRoot, 'server/assets');

type Data = { units: Unit[]; duration: number; spokenUntil: number; skip: string[]; cuts?: number[]; card?: boolean; heights?: number[]; extra?: Record<string, unknown> };

// Each look: its type face, the colour under it, the files that draw it (after common.js) and what its page holds.
const STAGE = {
  ink: { family: 'Playfair Display', under: '#cbb994', scripts: ['ink.js'], body: () => '<div id="page"></div><div id="shade"></div>' },
  paper: { family: 'Playfair Display', under: '#0f1230', scripts: ['words.js', 'paper.js'], body: () => '<div id="stage"></div><div id="text"></div>' },
  pattern: { family: 'Playfair Display', under: '#04121a', scripts: ['words.js', 'pattern.js'], body: () => '<div id="stage"></div><div id="text"></div>' },
  scenery: {
    family: 'Inter',
    scripts: ['words.js', 'scenery.js'],
    under: '#000',
    body: (d: Data) =>
      `${d.card ? '' : `<div id="cam"><video id="bed" src="bed.mp4" muted playsinline data-start="0" data-duration="${d.duration}" data-track-index="0"></video></div><div id="leak"></div>`}<div id="text"></div>`,
  },
  lecture: {
    family: 'Inter',
    scripts: ['lecture.js'],
    under: '#000',
    body: (d: Data) => `<div id="cam"><video id="bed" src="bed.mp4" muted playsinline data-start="0" data-duration="${d.duration}" data-track-index="0"></video></div><div id="shade"></div><div id="text"></div>`,
  },
} satisfies Record<Look, unknown>;

/** The project folder HyperFrames draws: one page, its fonts and GSAP. */
async function writeProject(look: Look, dir: string, data: Data) {
  const stage = STAGE[look];
  const faces = FACES.filter(([family]) => family === stage.family || family === 'Noto Naskh Arabic').map(([family, weight, file, range]) => ({ file, css: `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:block;src:url(fonts/${file}) format('woff2');unicode-range:${range}}` }));
  await mkdir(join(dir, 'fonts'), { recursive: true });
  for (const f of faces) await copyFile(join(ASSETS, 'fonts', f.file), join(dir, 'fonts', f.file));
  await copyFile(createRequire(import.meta.url).resolve('gsap/dist/gsap.min.js'), join(dir, 'gsap.min.js'));
  const script = await Promise.all(['common.js', ...stage.scripts].map((f) => readFile(join(ASSETS, 'looks', f), 'utf8')));
  await writeFile(
    join(dir, 'index.html'),
    `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${look}</title><style>${faces.map((f) => f.css).join('')}
*{margin:0;padding:0;box-sizing:border-box}html,body{width:1080px;height:1920px;overflow:hidden;background:${data.card ? 'transparent' : stage.under}}
#main{position:absolute;inset:0;width:1080px;height:1920px;overflow:hidden}#shade,#cam,#stage,#text,#bed,#leak{position:absolute;inset:0}#leak{mix-blend-mode:screen;opacity:0}#bed{width:1080px;height:1920px;object-fit:cover}</style></head>
<body><div id="main" data-composition-id="main" data-start="0" data-duration="${data.duration}" data-width="1080" data-height="1920">${stage.body(data)}</div>
<script src="gsap.min.js"></script><script>window.LOOK=${JSON.stringify(data).replace(/</g, '\\u003c')}</script><script>${script.join('\n')}</script></body></html>`,
  );
}

/** Open the page in the renderer's browser: measures the lines, and takes stills at the times asked for. */
async function open(dir: string, stills: { at: number[]; into: string } | null) {
  const browser = await puppeteer.launch({ executablePath: await ensureChrome(), args: ['--allow-file-access-from-files', '--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 0.5 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e instanceof Error ? e.message : String(e)));
    await page.goto(pathToFileURL(join(dir, 'index.html')).href);
    if (errors.length) throw new Error(`The page failed: ${errors[0]!}`);
    const heights = (await page.evaluate('window.__heights()')) as number[];
    for (const [i, t] of (stills?.at ?? []).entries()) {
      await page.evaluate(`window.__seek(${t})`);
      await page.screenshot({ path: join(stills!.into, `${String(i).padStart(2, '0')}.png`) as `${string}.png` });
    }
    return heights;
  } finally {
    await browser.close();
  }
}

export type PictureInput = {
  units: Unit[];
  duration: number;
  /** ink: the drawings left out. */
  skip?: string[];
  /** scenery: the footage as one video of this length, and when each place starts. */
  bed?: { file: string; cuts: number[] };
  /** scenery: only the words, on nothing (a .mov with transparency), to lay on footage in an editor. */
  card?: boolean;
  /** lecture: who speaks, where from, and the references (assets/looks/lecture.js). */
  extra?: Record<string, unknown>;
};

/**
 * The video's picture (no sound), drawn into `output` in the project folder `dir`. With `stills`, pictures at those
 * times instead, quickly (`output` is then a folder; footage isn't in them).
 */
export async function drawPicture(look: Look, input: PictureInput, dir: string, output: string, opts: { stills?: number[]; signal?: AbortSignal; onProgress?: (value: number, stage: string) => void } = {}) {
  const data: Data = { units: input.units, duration: input.duration, spokenUntil: input.units.at(-1)!.words.at(-1)![2], skip: input.skip ?? [], ...(input.bed && { cuts: input.bed.cuts }), ...(input.card && { card: true }), ...(input.extra && { extra: input.extra }) };
  await rm(dir, { recursive: true, force: true });
  await writeProject(look, dir, data);
  // A real file: the renderer shows a symbolic link as black.
  if (input.bed) await link(input.bed.file, join(dir, 'bed.mp4')).catch(() => copyFile(input.bed!.file, join(dir, 'bed.mp4')));
  // Measured first, so every one of the render's browsers lays the page out the same.
  const heights = await open(dir, null);
  await writeProject(look, dir, { ...data, heights });
  if (opts.stills) {
    await mkdir(output, { recursive: true });
    await open(dir, { at: opts.stills, into: output });
    return;
  }
  await withGpu(() => renderProject(dir, output, { signal: opts.signal, onProgress: opts.onProgress }), () => opts.onProgress?.(0, 'Waiting for the GPU'));
}

/** How loud Instagram plays it. */
export const LOUDNESS = 'loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000';

/** The picture and the voice as one video, the voice as loud as Instagram plays it. */
export async function joinVoice(picture: string, voice: string, output: string, signal?: AbortSignal) {
  await run(requireBinary('ffmpeg'), ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', picture, '-i', voice, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-af', `${LOUDNESS},apad`, '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', output], { signal });
}
