import { execFile as execFileCb } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import puppeteer from 'puppeteer-core';
import { BUNDLED_FONTS } from '../../../shared/fonts';
import { config } from '../config';
import { newId } from '../db';
import { ensureRenderer } from '../studio/browser';
import { fontRange } from '../studio/compose';
import { GSAP_FILES, gsapFilePath, renderRemote, runWorker } from '../studio/render';

// "Ink on paper": the look Gentle Return's videos are made in. A long sheet of paper writes my words as I say them,
// draws the things they name (never a person, an animal or the unseen), counts what is counted, and frames each ayah
// and hadith in gold with its source. All of it is worked out from the words and their times by assets/ink/page.js:
// no model call. The frames are drawn by the home server when it's connected, else here.

const execFile = promisify(execFileCb);

export type InkUnit = { words: [string, number, number][]; quote?: { citation: string; arabic?: string } };

/** "Look: scenery" in the Notes keeps the earlier look; ink on paper otherwise. */
export const lookOf = (notes: string): 'ink' | 'scenery' => (/^\s*look\s*:\s*(scenery|footage)/im.test(notes) ? 'scenery' : 'ink');

/** "Drawings: none", or "Drawings: no door, no moon": what the sheet leaves out. */
export function skippedDrawings(notes: string) {
  const m = /^\s*drawings?\s*:\s*(.+)$/im.exec(notes);
  if (!m) return [];
  const list = m[1].toLowerCase().split(/[,;·]/).map((s) => s.trim());
  if (list.some((s) => /^(none|no|off)$/.test(s))) return ['all'];
  return list.flatMap((s) => (/^no\s+(\w+)/.exec(s) ? [/^no\s+(\w+)/.exec(s)![1]] : []));
}

const FAMILIES = ['Playfair Display', 'Noto Naskh Arabic'];

/** The project folder HyperFrames draws: one page, its fonts and GSAP. */
async function writeProject(dir: string, data: { units: InkUnit[]; duration: number; spokenUntil: number; skip: string[]; heights?: number[] }) {
  const faces = BUNDLED_FONTS.filter((f) => FAMILIES.includes(f.family)).flatMap((f) =>
    f.files.map((file, i) => ({ file, css: `@font-face{font-family:'${f.family}';font-style:normal;font-weight:${f.weight};font-display:block;src:url(fonts/${file}) format('woff2');unicode-range:${fontRange(f, i)}}` })),
  );
  await mkdir(join(dir, 'fonts'), { recursive: true });
  for (const f of faces) await copyFile(join(config.assetsDir, 'fonts', f.file), join(dir, 'fonts', f.file));
  await copyFile(gsapFilePath(GSAP_FILES[0]), join(dir, 'gsap.min.js'));
  const script = await readFile(join(config.assetsDir, 'ink', 'page.js'), 'utf8');
  await writeFile(
    join(dir, 'index.html'),
    `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Ink on paper</title><style>${faces.map((f) => f.css).join('')}
*{margin:0;padding:0;box-sizing:border-box}html,body{width:1080px;height:1920px;overflow:hidden;background:#cbb994}
#main{position:absolute;inset:0;width:1080px;height:1920px;overflow:hidden}#shade{position:absolute;inset:0}</style></head>
<body><div id="main" data-composition-id="main" data-start="0" data-duration="${data.duration}" data-width="1080" data-height="1920"><div id="page"></div><div id="shade"></div></div>
<script src="gsap.min.js"></script><script>window.INK=${JSON.stringify(data).replace(/</g, '\\u003c')}</script><script>${script}</script></body></html>`,
  );
}

/** Open the page in the renderer's browser: measures the lines, and takes stills at the times asked for. */
async function look(dir: string, stills: { at: number[]; into: string } | null) {
  const browser = await puppeteer.launch({ executablePath: await ensureRenderer(), args: ['--allow-file-access-from-files', '--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 0.5 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e instanceof Error ? e.message : String(e)));
    await page.goto(pathToFileURL(join(dir, 'index.html')).href);
    if (errors.length) throw new Error(`The ink page failed: ${errors[0]}`);
    const heights = (await page.evaluate('window.__heights()')) as number[];
    for (const [i, t] of (stills?.at ?? []).entries()) {
      await page.evaluate(`window.__seek(${t})`);
      await page.screenshot({ path: join(stills!.into, `ink-${String(i).padStart(2, '0')}.png`) as `${string}.png` });
    }
    return heights;
  } finally {
    await browser.close();
  }
}

export type InkInput = { units: InkUnit[]; duration: number; skip?: string[] };

/**
 * The ink video's picture (no sound), drawn into `output`. With `stills`, pictures at those times instead, quickly.
 * Returns where it was drawn.
 */
export async function drawInk(input: InkInput, output: string, opts: { stills?: number[]; onProgress?: (value: number, stage: string) => void } = {}): Promise<'server' | 'here' | 'stills'> {
  const dir = join(config.tmpDir, `ink-${newId()}`);
  const data = { units: input.units, duration: input.duration, spokenUntil: input.units.at(-1)!.words.at(-1)![2], skip: input.skip ?? [] };
  try {
    await writeProject(dir, data);
    // Measured here first, so every computer lays the sheet out the same.
    const heights = await look(dir, null);
    await writeProject(dir, { ...data, heights });
    if (opts.stills) {
      await mkdir(output, { recursive: true });
      await look(dir, { at: opts.stills, into: output });
      return 'stills';
    }
    const signal = new AbortController().signal;
    const progress = opts.onProgress ?? (() => {});
    if (await renderRemote(dir, output, input.duration, progress, signal)) return 'server';
    await runWorker({ projectDir: dir, output }, await ensureRenderer(), progress, () => {}, signal);
    return 'here';
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** The picture and the voice as one video. */
export async function joinVoice(ffmpeg: string, picture: string, voice: string, output: string) {
  await execFile(ffmpeg, ['-hide_banner', '-nostdin', '-y', '-v', 'error', '-i', picture, '-i', voice, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-af', 'apad', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', output]);
}
