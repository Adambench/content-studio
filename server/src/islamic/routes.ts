// What `cs gr` asks for: plain text back, as short as it can be (Claude reads it).
import { createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { newId } from '../lib/util.ts';
import { isClip, queueClip } from './clip.ts';
import { startLecture } from './lecture.ts';
import { lookupHadith, searchHadith } from './hadith.ts';
import { partFile, readParts, saveExport } from './kdenlive.ts';
import { lookupAyat, TRANSLATION } from './quran.ts';
import { addScenery, listScenery } from './scenery.ts';
import { queueVoice } from './voice-video.ts';
import { addWeek, brief, checkWeek } from './week.ts';

type Q = { Querystring: { q?: string; all?: string } };

export function registerIslamic(app: FastifyInstance) {
  app.get('/api/gr/brief', async () => ({ text: brief() }));

  app.get<Q>('/api/gr/ayah', async (req) => {
    const p = await lookupAyat(req.query.q ?? '');
    return { text: `${p.citation} (Surah ${p.name}, “${p.english}”)\nArabic: ${p.arabic}\nMeaning (${TRANSLATION}), quote it exactly:\n> [${p.surah}:${p.from}${p.to > p.from ? `-${p.to}` : ''}] ${p.meaning}` };
  });

  app.get<Q>('/api/gr/hadith', async (req) => {
    const h = await lookupHadith(req.query.q ?? '');
    const grades = h.grades.length ? ` (${h.grades.map((g) => `${g.name}: ${g.grade}`).join('; ')})` : '';
    return { text: `${h.citation} · ${h.allowed ? 'can be quoted' : 'NOT to be quoted'} · ${h.grade}${grades}\n${h.url}\n${h.text}` };
  });

  app.get<Q>('/api/gr/find', async (req) => {
    const found = await searchHadith(req.query.q ?? '', { all: req.query.all === '1' });
    if (!found.length) return { text: 'Nothing in the copies says that (ṣaḥīḥ or ḥasan). Try other words, or --all.' };
    return { text: found.map((h) => `${h.citation} · ${h.grade}${h.allowed ? '' : ' (not to be quoted)'}\n${h.text.length > 420 ? `${h.text.slice(0, 420)}…` : h.text}`).join('\n\n') };
  });

  app.post('/api/gr/check', async (req) => {
    const { text, bad } = await checkWeek(req.body);
    return { text, bad };
  });
  app.post('/api/gr/add', async (req) => addWeek(req.body));

  // Its video again without a model: a clip of a lecture from its card, else from my voice.
  app.post<{ Params: { id: string } }>('/api/videos/:id/make-from-voice', async (req) => (isClip(req.params.id) ? queueClip(req.params.id) : queueVoice(req.params.id)));
  app.post('/api/gr/lecture', async (req) => {
    const body = z.object({ url: z.string().max(500), said: z.string().max(2000).default(''), count: z.number().int().min(1).max(8).default(3) }).parse(req.body ?? {});
    return startLecture(body.url, body.said, body.count);
  });

  // The places behind the words ("Look: scenery").
  app.get('/api/gr/scenery', async () => {
    const clips = await listScenery();
    return { text: clips.length ? clips.map((c) => `${c.name} · ${Math.round(c.seconds)} s`).join('\n') : 'No scenery clips yet: cs gr scenery add <file> "<what it shows>"' };
  });
  app.put<{ Querystring: { tags?: string } }>('/api/gr/scenery', async (req) => {
    const file = join(tmpdir(), `scenery-${newId()}`);
    try {
      await pipeline(req.body as Readable, createWriteStream(file));
      return { name: await addScenery(file, req.query.tags ?? '') };
    } finally {
      await rm(file, { force: true });
    }
  });

  // Finishing one in Kdenlive: its parts, and the video I export coming back as a version.
  app.get<{ Params: { id: string } }>('/api/videos/:id/kdenlive', async (req) => readParts(req.params.id));
  app.get<{ Params: { id: string; file: string } }>('/api/videos/:id/kdenlive/:file', async (req, reply) => {
    const file = partFile(req.params.id, req.params.file);
    return file ? reply.sendFile(basename(file), dirname(file)) : reply.code(404).send({ error: 'Not found' });
  });
  app.put<{ Params: { id: string } }>('/api/videos/:id/export', async (req) => saveExport(req.params.id, req.body as Readable, 'Finished in Kdenlive'));
}
