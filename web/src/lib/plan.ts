// What the board, the calendar and the series share: which page they show (remembered), and days as YYYY-MM-DD.

import { useSearchParams } from 'react-router';
import type { VideoSummary } from '@shared/types';
import { usePages, useVideos } from './queries';

const LAST = 'cs-plan-page';

/** The page shown: ?page=, else the last one picked; null is all of them. */
export function usePlanPage() {
  const pages = usePages();
  const [params, setParams] = useSearchParams();
  let picked = params.get('page');
  if (picked === null) {
    try {
      picked = localStorage.getItem(LAST);
    } catch {
      // Remembering is a convenience.
    }
  }
  const page = pages.data?.find((p) => p.id === picked) ?? null;
  const pick = (id: string | null) => {
    try {
      localStorage.setItem(LAST, id ?? 'all');
    } catch {
      // As above.
    }
    setParams({ page: id ?? 'all' }, { replace: true });
  };
  return { pages: pages.data ?? [], page, pick };
}

/** The videos of the page shown (a page's setup isn't one). */
export function usePlanVideos(pageId: string | null) {
  const videos = useVideos();
  return { pending: videos.isPending, list: (videos.data ?? []).filter((v) => v.kind !== 'page' && (!pageId || v.pageId === pageId)) };
}

export const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Where a video is on the calendar: the day it was posted, else the day planned. */
export const onDay = (v: VideoSummary) => (v.postedAt ? dayOf(new Date(v.postedAt)) : v.plannedFor);

export const dayLabel = (day: string, long = false) => new Date(`${day}T12:00`).toLocaleDateString([], { weekday: long ? 'long' : 'short', month: long ? 'long' : 'short', day: 'numeric' });
