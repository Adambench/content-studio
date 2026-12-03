// Gentle Return from Claude Code, on few tokens: a week of scripts written in one go, every ayah and hadith taken from
// the app's own copies (never from memory), and each video made from my voice with no model call.
//   npm run gr                          the brief: today in the Hijri calendar and what's ahead, the series, what waits
//                                       for my voice, what's in the works, the lessons, and how to write
//   npm run gr -- ayah <ref>            an ayah or a few (94:5-6): the Arabic and the meaning to quote, word for word
//   npm run gr -- hadith <ref>          a hadith (Bukhari 6416, Muslim 2564b, Tirmidhi 2516): its words, grades, link
//   npm run gr -- find <words…> [--all] hadith that say these words, ṣaḥīḥ and ḥasan only (--all: weak ones too)
//   npm run gr -- check <file>          check a file of scripts (every quote against the copies), saving nothing
//   npm run gr -- add <file>            a card for each script in the file, Ready to film, with its sources in Notes
//   npm run gr -- make <card> [--here]  the card's video again, from its voice recording: the running app makes it (on the
//                                       home PC when it's on); --here: this terminal does. The app also makes it by
//                                       itself once a recording is transcribed
//   npm run gr -- scenery               the scenery library; `scenery add <file|folder> "<what it shows>"` adds my own
//   npm run gr -- pexels <key>          a free Pexels API key (pexels.com/api), for stock scenery with nobody in it
// <card> is an id, an id prefix or words of the title.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { desc, eq } from 'drizzle-orm';
import { BOARD_STAGES, normalizeDraft } from '../../shared/types';
import { db, runMigrations, schema } from '../src/db';
import { lookupHadith, searchHadith } from '../src/islamic/hadith';
import { lookupAyat, TRANSLATION } from '../src/islamic/quran';
import { addScenery, listScenery, pexelsKey } from '../src/islamic/scenery';
import { checkScript, withSources } from '../src/islamic/script';
import { makeForEditing, voiceOf } from '../src/islamic/voice-video';
import { enqueue } from '../src/jobs/queue';
import { lessonsText } from '../src/knowledge/lessons';
import { setSetting } from '../src/lib/settings';
import { createPiece, getPiece, updateWorking } from '../src/services/pieces';
import { addEpisode, listSeries } from '../src/services/series';

runMigrations();
const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));
const [cmd, ...args] = argv.filter((a) => !a.startsWith('--'));

function page() {
  const all = db.select().from(schema.workspaces).all();
  const w = all.find((x) => x.kind === 'islamic' && /gentle/i.test(x.name)) ?? all.find((x) => x.kind === 'islamic');
  if (!w) throw new Error('No Islamic page in the app.');
  return w;
}

function card(ref: string) {
  const ws = page();
  const rows = db.select().from(schema.pieces).where(eq(schema.pieces.workspaceId, ws.id)).all();
  const byId = rows.filter((p) => p.id.startsWith(ref));
  if (byId.length === 1) return byId[0];
  const words = ref.toLowerCase().split(/\s+/);
  const byTitle = rows.filter((p) => words.every((w) => p.title.toLowerCase().includes(w)));
  if (byTitle.length === 1) return byTitle[0];
  throw new Error(byTitle.length ? `Which one? ${byTitle.map((p) => `${p.title} [${p.id.slice(0, 8)}]`).join(', ')}` : `No Gentle Return card “${ref}”.`);
}

const stageName = (id: string) => BOARD_STAGES.find((s) => s.id === id)?.name ?? id;
const hijri = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' });
const hijriParts = (d: Date) => Object.fromEntries(new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'long' }).formatToParts(d).map((p) => [p.type, p.value]));
const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

const HOW = `How to write (one file for the week, then \`npm run gr -- add <file>\`):
  # <title>
  Series: <series id or name>            (optional)
  <the script, line by line, exactly as I'll read it: 30 to 60 seconds, about 80 to 150 words>
  > [94:5-6] <the meaning exactly as \`gr ayah 94:5-6\` prints it>
  > [Bukhari 6416] <the Prophet's ﷺ words exactly as \`gr hadith\` / \`gr find\` print them (the narrator left out)>
  Notes:
  Drawings: no door, no moon                      (optional; "none" leaves every drawing out)
  Look: scenery                                   (optional: clips behind the words, in a Kdenlive project, instead of ink)
  Scenery: night sky, desert dunes, ocean waves   (with Look: scenery; what plays behind, in turn; nobody in it)
  <anything else for me>
  Caption:
  <the Instagram caption: a line that makes them stop, the lesson in a sentence or two; the sources are added>
  Hashtags: #islam #reminder …                     (five at most)
Each script teaches one clear thing. It opens with a hook taken from the source itself (a question, or a surprising
true fact), gives the story or the meaning, and ends with one thing to do today. Quote only from the copies (the check
refuses anything else), never a ruling or a contested matter, no Arabic typed by hand (the ayah card shows it).
I record my voice; the app makes the video by itself (retakes cut, then ink on paper: my words written as I say them,
ayat and hadith in a gold frame with the source, "33 times" counted in dots, and a small drawing when a line names a
thing it can draw: mill, mosque, door, house, moon, sun, tents, lantern, book, palm, tree, seed, mountain, waves, boat,
cup, bread, rain, road, mat, coins, letter, phone, clock, key, heart, wall). Plain concrete words make better videos.
Sources go into Notes for me to tick on quran.com / sunnah.com before posting.`;

function brief() {
  const ws = page();
  const now = new Date();
  console.log(`# ${ws.name} · ${day.format(now)} · ${hijri.format(now)}`);
  // The first day of each Hijri month in the next 100 days (the moon decides the real day).
  const ahead: string[] = [];
  for (let i = 1; i <= 100; i++) {
    const d = new Date(now.getTime() + i * 86400000);
    const p = hijriParts(d);
    if (p.day === '1') ahead.push(`1 ${p.month} ≈ ${day.format(d)}`);
  }
  console.log(`Ahead (the moon decides the exact day): ${ahead.join(' · ')}`);
  const series = listSeries(ws.id);
  if (series.length) {
    console.log('\n## Series');
    for (const s of series) console.log(`[${s.id.slice(0, 8)}] ${s.name} (${s.episodes.length} episodes)${s.about ? `: ${s.about.replace(/\s+/g, ' ').slice(0, 300)}` : ''}`);
  }
  const pieces = db.select().from(schema.pieces).where(eq(schema.pieces.workspaceId, ws.id)).orderBy(desc(schema.pieces.updatedAt)).all();
  const group = (title: string, list: typeof pieces) => {
    if (!list.length) return;
    console.log(`\n## ${title}`);
    for (const p of list.slice(0, 20)) console.log(`- ${p.title} [${p.id.slice(0, 8)}] · ${stageName(p.stage)}${p.stage === 'film' && voiceOf(p.id) ? ' · voice on it' : ''}`);
  };
  group('Waiting for my voice (Ready to film)', pieces.filter((p) => p.stage === 'film'));
  group('Written, not ready (Ideas, Writing)', pieces.filter((p) => ['idea', 'script'].includes(p.stage)));
  group('In the works (Making → Approved)', pieces.filter((p) => ['making', 'edit', 'fixing', 'review', 'ready'].includes(p.stage)));
  const recent = Date.now() - 21 * 86400000;
  group('Scheduled and posted (3 weeks): don’t repeat these', pieces.filter((p) => ['scheduled', 'posted'].includes(p.stage) && p.updatedAt >= recent));
  const lessons = lessonsText(ws.id);
  if (lessons) console.log(`\n${lessons}`);
  console.log(`\n## Scenery: ${listScenery(ws.id).length} clips${pexelsKey() ? ', Pexels on' : ', no Pexels key'}`);
  console.log(`\n${HOW}`);
}

/** Scripts in a file: each starts at a `# title` line; `Notes:`, `Caption:` and `Hashtags:` lines start those parts. */
function readScripts(file: string) {
  const text = readFileSync(file, 'utf8');
  const out: { title: string; series?: string; script: string; notes: string; caption: string; hashtags: string }[] = [];
  for (const block of text.split(/^#\s+/m).slice(1)) {
    const lines = block.split('\n');
    const title = lines.shift()!.trim();
    let series: string | undefined;
    const parts: Record<'script' | 'notes' | 'caption' | 'hashtags', string[]> = { script: [], notes: [], caption: [], hashtags: [] };
    let into: keyof typeof parts = 'script';
    for (const l of lines) {
      if (/^\s*---+\s*$/.test(l)) continue;
      const s = /^series:\s*(.+)$/i.exec(l.trim());
      if (s && into === 'script' && !parts.script.some((x) => x.trim())) {
        series = s[1].trim();
        continue;
      }
      const head = /^(notes|caption|hashtags):\s*(.*)$/i.exec(l.trim());
      if (head) {
        into = head[1].toLowerCase() as keyof typeof parts;
        if (head[2]) parts[into].push(head[2]);
        continue;
      }
      parts[into].push(l);
    }
    const join = (k: keyof typeof parts) => parts[k].join('\n').trim();
    out.push({ title, series, script: join('script'), notes: join('notes'), caption: join('caption'), hashtags: join('hashtags') });
  }
  if (!out.length) throw new Error('No scripts in the file: each starts with a line “# <title>”.');
  return out;
}

/** The caption, with every source cited (as Gentle Return always does) when it doesn't name one already. */
function captionWithSources(caption: string, sources: { citation: string; quote: { kind: string }; grade: string }[]) {
  const missing = [...new Set(sources.map((s) => (s.quote.kind === 'ayah' ? `Qur'an ${s.citation} (${s.grade})` : s.citation)))].filter((c) => !caption.includes(c.replace(/^Qur'an /, '').replace(/ \(.*\)$/, '')));
  return missing.length ? `${caption.replace(/\s+$/, '')}${caption.trim() ? '\n\n' : ''}${missing.join(' · ')}` : caption;
}

async function checkFile(file: string) {
  const scripts = readScripts(file);
  const checked = [];
  let bad = 0;
  for (const s of scripts) {
    const c = await checkScript(s.script);
    const words = s.script.replace(/^>\s*\[[^\]]*\]/gm, '').split(/\s+/).filter(Boolean).length;
    console.log(`${c.problems.length ? '✗' : '✓'} ${s.title}: ${words} words (~${Math.round(words / 2.3)} s), ${c.sources.length} source${c.sources.length === 1 ? '' : 's'}${s.series ? `, series ${s.series}` : ''}`);
    for (const p of c.problems) console.log(`    ${p}`);
    bad += c.problems.length;
    checked.push({ ...s, sources: c.sources });
  }
  return { checked, bad };
}

function seriesId(name: string) {
  const ws = page();
  const list = listSeries(ws.id);
  const s = list.find((x) => x.id.startsWith(name)) ?? list.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (!s) throw new Error(`No series “${name}” on ${ws.name}: ${list.map((x) => `${x.name} [${x.id.slice(0, 8)}]`).join(', ') || 'none yet'} (npm run series -- new "${ws.name}" "<name>")`);
  return s.id;
}

async function add(file: string) {
  const { checked, bad } = await checkFile(file);
  if (bad) {
    console.log(`\nNothing saved: fix the ${bad} problem${bad === 1 ? '' : 's'} above and add the file again.`);
    process.exitCode = 1;
    return;
  }
  const ws = page();
  for (const s of checked) {
    const notes = withSources(s.notes, s.sources);
    let pieceId: string;
    let label = '';
    if (s.series) {
      const made = addEpisode(seriesId(s.series), { title: s.title, script: s.script, notes, author: 'claude' });
      pieceId = made.pieceId;
      label = `Ep ${made.episode}: `;
    } else pieceId = createPiece(ws.id, { title: s.title, stage: 'film', content: { script: s.script, notes }, author: 'claude', message: 'Claude’s script' }).pieceId;
    db.update(schema.pieces).set({ stage: 'film' }).where(eq(schema.pieces.id, pieceId)).run();
    // The post's words for Instagram, its sources cited.
    const piece = getPiece(pieceId);
    const branch = piece.activeBranchId ? db.select().from(schema.branches).where(eq(schema.branches.id, piece.activeBranchId)).get() : undefined;
    if (branch) {
      const draft = normalizeDraft(branch.working);
      const caption = captionWithSources(s.caption, s.sources);
      if (caption || s.hashtags) updateWorking(branch.id, { ...draft, platforms: { ...draft.platforms, instagram: { caption, hashtags: s.hashtags } } }, 'claude');
    }
    console.log(`+ ${label}${s.title} [${pieceId.slice(0, 8)}] · Ready to film${s.caption ? '' : ' (no caption written)'}`);
  }
}

function sceneryList() {
  const list = listScenery(page().id);
  if (!list.length) return console.log(`No scenery yet.${pexelsKey() ? '' : ' Add a free Pexels key (npm run gr -- pexels <key>) or my own clips (scenery add).'}`);
  for (const m of list) console.log(`[${m.id.slice(0, 8)}] ${Math.round((m.durationMs ?? 0) / 1000)} s · ${m.notes}`);
}

async function sceneryAdd(path: string, tags: string) {
  if (!path || !tags) throw new Error('Usage: gr scenery add <file|folder> "<what it shows>"');
  const files = statSync(path).isDirectory()
    ? readdirSync(path)
        .filter((f) => /\.(mp4|mov|mkv|webm|m4v)$/i.test(f))
        .map((f) => join(path, f))
    : [path];
  for (const f of files) {
    const m = await addScenery(page().id, f, f.split('/').pop()!, tags);
    console.log(`+ [${m.id.slice(0, 8)}] ${m.originalName}: ${tags}`);
  }
}

switch (cmd) {
  case undefined:
  case 'brief':
    brief();
    break;
  case 'help':
    console.log(HOW);
    break;
  case 'ayah': {
    const p = await lookupAyat(args.join(' '));
    console.log(`${p.citation} (Surah ${p.name}, “${p.english}”)\nArabic: ${p.arabic}\nMeaning (${TRANSLATION}), quote it exactly:\n> [${p.surah}:${p.from}${p.to > p.from ? `-${p.to}` : ''}] ${p.meaning}`);
    break;
  }
  case 'hadith': {
    const h = await lookupHadith(args.join(' '));
    console.log(`${h.citation} · ${h.allowed ? 'can be quoted' : 'NOT to be quoted'} · ${h.grade}${h.grades.length ? ` (${h.grades.map((g) => `${g.name}: ${g.grade}`).join('; ')})` : ''}\n${h.url}\n${h.text}`);
    break;
  }
  case 'find': {
    const found = await searchHadith(args.join(' '), { all: flags.has('--all') });
    if (!found.length) console.log('Nothing in the copies says that (ṣaḥīḥ or ḥasan). Try other words, or --all.');
    for (const h of found) console.log(`\n${h.citation} · ${h.grade}${h.allowed ? '' : ' (not to be quoted)'}\n${h.text.length > 420 ? `${h.text.slice(0, 420)}…` : h.text}`);
    break;
  }
  case 'check':
    if (!args[0] || !existsSync(args[0])) throw new Error('Usage: gr check <file>');
    if ((await checkFile(args[0])).bad) process.exitCode = 1;
    break;
  case 'add':
    if (!args[0] || !existsSync(args[0])) throw new Error('Usage: gr add <file>');
    await add(args[0]);
    break;
  case 'make': {
    const p = card(args.join(' '));
    // The running app has the home PC connected; a job waits for it when it's closed.
    if (!flags.has('--here')) {
      if (!voiceOf(p.id)) throw new Error('There is no voice recording on this card yet.');
      enqueue('islamic.make', { pieceId: p.id }, { maxAttempts: 1 });
      console.log(`${p.title}: the app is making it (if the app is closed, it starts when you open it). It lands in Review.`);
      break;
    }
    const made = await makeForEditing(p.id);
    console.log(`${getPiece(p.id).title}: v${made.version}, ${made.seconds} s${made.project ? `, Kdenlive project: ${made.project}` : ''}${made.renderQueued ? ', rendering (the app renders it)' : ''}${made.notes.map((n) => `\n  · ${n}`).join('')}`);
    break;
  }
  case 'scenery':
    if (args[0] === 'add') await sceneryAdd(args[1], args.slice(2).join(' '));
    else sceneryList();
    break;
  case 'pexels':
    if (!args[0]) throw new Error('Usage: gr pexels <key>');
    setSetting('pexelsKey', args[0].trim());
    console.log('Saved the Pexels key.');
    break;
  default:
    throw new Error(`Unknown: ${cmd}. Try: npm run gr -- help`);
}
