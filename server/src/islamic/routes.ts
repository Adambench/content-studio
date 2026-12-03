// What `cs gr` asks for: plain text back, as short as it can be (Claude reads it).
import type { FastifyInstance } from 'fastify';
import { lookupHadith, searchHadith } from './hadith.ts';
import { lookupAyat, TRANSLATION } from './quran.ts';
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

  app.post<{ Params: { id: string } }>('/api/videos/:id/make-from-voice', async (req) => queueVoice(req.params.id));
}
