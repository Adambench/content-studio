// Series: a name, an About every episode follows, and the page's videos numbered in its order.

import { z } from 'zod';
import type { Series } from '../../../shared/types.ts';
import { all, get, run } from '../db/db.ts';
import { emit, HttpError, newId, notFound, now } from '../lib/util.ts';
import { getPage } from './pages.ts';

type SeriesRow = { id: string; page_id: string; name: string; about: string; created_at: number; updated_at: number };
const toSeries = (r: SeriesRow): Series => ({ id: r.id, pageId: r.page_id, name: r.name, about: r.about, createdAt: r.created_at, updatedAt: r.updated_at });

export const listSeries = () => all<SeriesRow>('SELECT * FROM series ORDER BY created_at').map(toSeries);

export function getSeries(id: string): Series {
  const r = get<SeriesRow>('SELECT * FROM series WHERE id = ?', id);
  if (!r) throw notFound('Series');
  return toSeries(r);
}

const fields = { name: z.string().trim().min(1).max(80), about: z.string().max(20_000) };

export function createSeries(input: unknown): Series {
  const s = z.object({ pageId: z.string(), name: fields.name, about: fields.about.default('') }).parse(input);
  getPage(s.pageId);
  const id = newId();
  run('INSERT INTO series (id, page_id, name, about, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', id, s.pageId, s.name, s.about, now(), now());
  emit('series', id);
  return getSeries(id);
}

export function updateSeries(id: string, input: unknown): Series {
  const p = z.object({ name: fields.name.optional(), about: fields.about.optional() }).parse(input);
  const cur = getSeries(id);
  run('UPDATE series SET name = ?, about = ?, updated_at = ? WHERE id = ?', p.name ?? cur.name, p.about ?? cur.about, now(), id);
  emit('series', id);
  return getSeries(id);
}

/** The series goes; its videos stay, without a number. */
export function deleteSeries(id: string) {
  getSeries(id);
  run('UPDATE videos SET series_id = NULL, episode = NULL WHERE series_id = ?', id);
  run('DELETE FROM series WHERE id = ?', id);
  emit('series', id);
  emit('video', id);
}

/** The number a video gets when it joins: after the last one. */
export function nextEpisode(seriesId: string, pageId: string): number {
  if (getSeries(seriesId).pageId !== pageId) throw new HttpError(400, 'That series is on another page');
  return (get<{ n: number | null }>('SELECT MAX(episode) AS n FROM videos WHERE series_id = ?', seriesId)?.n ?? 0) + 1;
}
