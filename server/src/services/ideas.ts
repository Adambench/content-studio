// A page's ideas: ideas.md in its folder, one `## Title` each with its notes or script under it (a `- Title` line is
// an idea too). Claude and I both write it. Starting a video from one takes it out of the file, and its words become
// the video's script.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { all, get, getSetting, setSetting } from '../db/db.ts';
import { emit } from '../lib/util.ts';
import { getPage, listPages, pageDir } from './pages.ts';
import type { Video } from '../../../shared/types.ts';
import { createVideo, endPlan, getVideo, readScript, writeScript } from './videos.ts';

export type Idea = { title: string; text: string };

const file = (pageId: string) => join(pageDir(getPage(pageId)), 'ideas.md');

type Block = Idea & { from: number; to: number };

function blocks(lines: string[]): Block[] {
  const out: Block[] = [];
  let cur = null as Block | null;
  for (const [i, line] of lines.entries()) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    const b = !cur && /^[-*]\s+(?!\[[ x]\])(.+?)\s*$/.exec(line);
    if (h || /^#\s/.test(line)) {
      if (cur) out.push({ ...cur, to: i });
      cur = h ? { title: h[1]!, text: '', from: i, to: lines.length } : null;
    } else if (b) out.push({ title: b[1]!, text: '', from: i, to: i + 1 });
    else if (cur) cur.text += `${line}\n`;
  }
  if (cur) out.push(cur);
  return out.map((x) => ({ ...x, text: x.text.trim() }));
}

export function listIdeas(pageId: string): Idea[] {
  const f = file(pageId);
  if (!existsSync(f)) return [];
  return blocks(readFileSync(f, 'utf8').split('\n')).map(({ title, text }) => ({ title, text }));
}

export function writeIdeas(pageId: string, ideas: Idea[], intro = '') {
  const page = getPage(pageId);
  const body = ideas.map((i) => `## ${i.title}\n${i.text ? `\n${i.text}\n` : ''}`).join('\n');
  writeFileSync(file(pageId), `# Ideas for ${page.name}\n\n${intro}${body}`);
  emit('page', pageId);
}

/** A video from an idea: an old planned card of that name if there is one, else a new video with the idea's words. */
export function startIdea(pageId: string, title: string): Video {
  const f = file(pageId);
  const lines = existsSync(f) ? readFileSync(f, 'utf8').split('\n') : [];
  const idea = blocks(lines).find((b) => b.title === title);
  const old = get<{ id: string }>('SELECT id FROM videos WHERE page_id = ? AND title = ? AND plan IS NOT NULL ORDER BY created_at DESC LIMIT 1', pageId, title);
  const video = old ? getVideo(old.id) : createVideo({ pageId, title });
  if (old) endPlan(old.id);
  if (idea?.text && !readScript(video.id).trim()) writeScript(video.id, idea.text);
  if (idea) {
    lines.splice(idea.from, idea.to - idea.from);
    writeFileSync(f, lines.join('\n').replace(/\n{3,}/g, '\n\n'));
    emit('page', pageId);
  }
  return getVideo(video.id);
}

/** Once (2026-12-16): the boards' planned cards and the series become files, ideas.md and series.md in each page's
 * folder. Nothing is deleted: a planned card stays, and starting its idea picks it up again. */
export function exportPlans() {
  if (getSetting('ideas-exported', false)) return;
  for (const page of listPages()) {
    const planned = all<{ id: string; title: string }>("SELECT id, title FROM videos WHERE page_id = ? AND plan IS NOT NULL AND kind != 'page' AND NOT EXISTS (SELECT 1 FROM versions WHERE video_id = videos.id) ORDER BY plan_pos", page.id);
    const have = new Set(listIdeas(page.id).map((i) => i.title));
    const fresh = planned.filter((p) => !have.has(p.title)).map((p) => ({ title: p.title, text: readScript(p.id).trim() }));
    if (fresh.length) writeIdeas(page.id, [...listIdeas(page.id), ...fresh]);
    const series = all<{ id: string; name: string; about: string }>('SELECT id, name, about FROM series WHERE page_id = ? ORDER BY created_at', page.id);
    if (series.length) {
      const text = series
        .map((s) => {
          const eps = all<{ title: string; episode: number | null }>('SELECT title, episode FROM videos WHERE series_id = ? ORDER BY episode', s.id);
          return `## ${s.name}\n\n${s.about.trim() ? `${s.about.trim()}\n\n` : ''}${eps.map((e) => `${e.episode ?? '?'}. ${e.title}`).join('\n')}\n`;
        })
        .join('\n');
      writeFileSync(join(pageDir(page), 'series.md'), `# Series of ${page.name}\n\n${text}`);
    }
  }
  setSetting('ideas-exported', true);
}
