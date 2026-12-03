// Gentle Return's scripts, a week in one go and on few tokens (`cs gr`): the brief says what there is to know, the file
// I get from Claude is checked against the app's copies, and each script in it becomes a card ready to record.
import { z } from 'zod';
import { HttpError } from '../lib/util.ts';
import { getPage, listPages } from '../services/pages.ts';
import { brain } from '../services/brain.ts';
import { listSeries } from '../services/series.ts';
import { createVideo, getVideo, listVideos, updateVideo, writeScript } from '../services/videos.ts';
import { checkScript, withSources, type CheckedSource } from './script.ts';
import { joinScript, voiceOf } from './voice-video.ts';

export function gentleReturn() {
  const p = listPages().find((x) => x.slug === 'gentle-return');
  if (!p) throw new HttpError(404, 'There is no Gentle Return page here');
  return getPage(p.id);
}

const hijri = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' });
const hijriParts = (d: Date) => Object.fromEntries(new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'long' }).formatToParts(d).map((p) => [p.type, p.value])) as Record<string, string>;
const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

export const HOW = `How to write (one file for the week, then \`cs gr add <file>\`):
  # <title>
  Series: <series name>                  (optional)
  <the script, line by line, exactly as I'll read it: 30 to 60 seconds, about 80 to 150 words>
  > [94:5-6] <the meaning exactly as \`cs gr ayah 94:5-6\` prints it>
  > [Bukhari 6416] <the Prophet's ﷺ words exactly as \`cs gr hadith\` / \`cs gr find\` print them (the narrator left out)>
  Notes:
  Drawings: no door, no moon             (optional; "none" leaves every drawing out)
  Look: paper                            (optional: "paper", "pattern" or "scenery" instead of ink on paper)
  Scenery: night sky, desert, rain       (optional, with "Look: scenery": what plays behind, in this order; \`cs gr scenery\` lists what there is)
  <anything else for me>
  Caption:
  <the Instagram caption: a line that makes them stop, the lesson in a sentence or two; the sources are added>
  Hashtags: #islam #reminder …           (five at most)
Each script teaches one clear thing. It opens with a hook taken from the source itself (a question, or a surprising
true fact), gives the story or the meaning, and ends with one thing to do today. Quote only from the copies, word for
word (the check refuses one changed word; translators' brackets may be left out, "…" marks words left out of a hadith). Never say a quote's words twice: lead into it ("The Prophet ﷺ warned about two things:"), never retell it first or after. Never a ruling or a contested matter, no Arabic typed by hand (the ayah's frame shows it).
I record my voice and add it to the card; the server makes the video by itself, with no model call (retakes cut, then
ink on paper: my words written as I say them, ayat and hadith in a gold frame with the source, "33 times" counted in
dots, and a small drawing when a line names a thing it can draw: mill, mosque, door, house, moon, sun, tents, lantern,
book, palm, tree, seed, mountain, waves, boat, cup, bread, rain, road, mat, coins, letter, phone, clock, key, heart,
wall). With "Look: paper" it is a land cut out of paper, lit from behind: the camera walks on as I speak, the sky goes
from night to dawn, and each stretch shows what the words name (mosque, palm, house, door, mountain, sea, tree, tents,
book, well, rain, road; "Drawings: no …" works here too). With "Look: pattern" gold lines draw star patterns while I speak (one for each stretch, nothing pictured), and dots count along with "33 times". With "Look: scenery" it is my words over real places, with the same quotes and counts and no drawings; it can be
finished in Kdenlive. Plain concrete words make better videos. Sources go into the notes for me to tick (\`- [x]\`) after reading them
on quran.com / sunnah.com: Approve waits for them.`;

export function brief(): string {
  const page = gentleReturn();
  const now = new Date();
  // The first day of each Hijri month in the next 100 days (the moon decides the real day).
  const ahead: string[] = [];
  for (let i = 1; i <= 100; i++) {
    const d = new Date(now.getTime() + i * 86_400_000);
    const p = hijriParts(d);
    if (p.day === '1') ahead.push(`1 ${p.month} ≈ ${day.format(d)}`);
  }
  const out = [`# ${page.name} · ${day.format(now)} · ${hijri.format(now)}`, `Ahead (the moon decides the exact day): ${ahead.join(' · ')}`];
  const videos = listVideos({ pageId: page.id }).filter((v) => v.kind !== 'page');
  const series = listSeries().filter((s) => s.pageId === page.id);
  if (series.length) out.push('\n## Series', ...series.map((s) => `${s.name} (${videos.filter((v) => v.seriesId === s.id).length} episodes)${s.about ? `: ${s.about.replace(/\s+/g, ' ').slice(0, 300)}` : ''}`));
  const group = (title: string, list: typeof videos) => {
    if (list.length) out.push(`\n## ${title}`, ...list.slice(0, 20).map((v) => `- ${v.title} [${v.id.slice(0, 8)}]${v.status === 'plan' ? '' : ` · ${v.reason}`}${v.status === 'plan' && voiceOf(v.id) ? ' · voice on it' : ''}`));
  };
  group('Waiting for my voice (Ready to film)', videos.filter((v) => v.plan === 'film'));
  group('Written, not ready', videos.filter((v) => v.plan && v.plan !== 'film'));
  group('In the works', videos.filter((v) => !v.plan && v.status !== 'posted'));
  group('Posted (3 weeks): don’t repeat these', videos.filter((v) => v.postedAt && v.postedAt > Date.now() - 21 * 86_400_000));
  const b = brain();
  const lessons = [...b.lessons, ...(b.pages.find((x) => x.pageId === page.id)?.lessons ?? [])].filter((l) => l.on);
  if (lessons.length) out.push('\n## Lessons', ...lessons.map((l) => `- ${l.text}`));
  return `${out.join('\n')}\n\n${HOW}`;
}

type Script = { title: string; series?: string; script: string; notes: string; caption: string; hashtags: string };

/** Scripts in a text: each starts at a `# title` line; `Notes:`, `Caption:` and `Hashtags:` lines start those parts. */
export function readScripts(text: string): Script[] {
  const out: Script[] = [];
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
        series = s[1]!.trim();
        continue;
      }
      const head = /^(notes|caption|hashtags):\s*(.*)$/i.exec(l.trim());
      if (head) {
        into = head[1]!.toLowerCase() as keyof typeof parts;
        if (head[2]) parts[into].push(head[2]);
        continue;
      }
      parts[into].push(l);
    }
    const join = (k: keyof typeof parts) => parts[k].join('\n').trim();
    out.push({ title, ...(series && { series }), script: join('script'), notes: join('notes'), caption: join('caption'), hashtags: join('hashtags') });
  }
  if (!out.length) throw new HttpError(400, 'No scripts in the file: each starts with a line “# <title>”.');
  return out;
}

/** The caption, with every source cited (as Gentle Return always does) when it doesn't name one already. */
function captionWithSources(caption: string, sources: CheckedSource[]) {
  const cited = [...new Set(sources.map((s) => (s.quote.kind === 'ayah' ? `Qur'an ${s.citation} (${s.grade})` : s.citation)))].filter((c) => !caption.includes(c.replace(/^Qur'an /, '').replace(/ \(.*\)$/, '')));
  return [caption.trim(), cited.join(' · ')].filter(Boolean).join('\n\n');
}

const weekInput = z.object({ text: z.string().min(1).max(200_000) });

/** Every quote in the file against the copies; nothing is saved. */
export async function checkWeek(input: unknown) {
  const { text } = weekInput.parse(input);
  const lines: string[] = [];
  const scripts: (Script & { sources: CheckedSource[] })[] = [];
  let bad = 0;
  for (const s of readScripts(text)) {
    const c = await checkScript(s.script);
    const words = s.script.replace(/^>\s*\[[^\]]*\]/gm, '').split(/\s+/).filter(Boolean).length;
    lines.push(`${c.problems.length ? '✗' : '✓'} ${s.title}: ${words} words (~${Math.round(words / 2.3)} s), ${c.sources.length} source${c.sources.length === 1 ? '' : 's'}${s.series ? `, series ${s.series}` : ''}`, ...c.problems.map((p) => `    ${p}`));
    bad += c.problems.length;
    scripts.push({ ...s, sources: c.sources });
  }
  return { text: lines.join('\n'), bad, scripts };
}

/** A card ready to record for each script in the file, in the file's order; nothing is saved when a quote is wrong. */
export async function addWeek(input: unknown) {
  const week = await checkWeek(input);
  if (week.bad) return { text: `${week.text}\n\nNothing saved: fix the ${week.bad} problem${week.bad === 1 ? '' : 's'} above and add the file again.`, bad: week.bad };
  const page = gentleReturn();
  const all = listSeries().filter((s) => s.pageId === page.id);
  const seriesId = (name: string) => {
    const s = all.find((x) => x.id.startsWith(name) || x.name.toLowerCase() === name.toLowerCase());
    if (!s) throw new HttpError(404, `No series “${name}” on ${page.name}: ${all.map((x) => x.name).join(', ') || 'none yet'}`);
    return s.id;
  };
  const ids = week.scripts.map((s) => (s.series ? seriesId(s.series) : undefined));
  const made = week.scripts.map((s, i) => {
    const v = createVideo({ pageId: page.id, title: s.title, plan: 'film', ...(ids[i] && { seriesId: ids[i] }) });
    writeScript(v.id, joinScript(s.script, withSources(s.notes, s.sources)));
    const caption = [captionWithSources(s.caption, s.sources), s.hashtags].filter(Boolean).join('\n\n');
    return caption ? updateVideo(v.id, { caption }) : getVideo(v.id);
  });
  // New cards go on top one by one, so the last would be first: the file's order instead.
  const places = made.map((v) => v.planPos ?? 0).sort((a, b) => a - b);
  made.forEach((v, i) => updateVideo(v.id, { planPos: places[i] }));
  return { text: `${week.text}\n\n${made.map((v) => `+ ${v.episode != null ? `Ep ${v.episode}: ` : ''}${v.title} [${v.id.slice(0, 8)}] · Ready to film`).join('\n')}`, bad: 0 };
}
