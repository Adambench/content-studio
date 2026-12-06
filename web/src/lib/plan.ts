// What a page's board, calendar and series share: which page it is, its videos, and days as YYYY-MM-DD.

import { useParams } from 'react-router';
import type { VideoSummary } from '@shared/types';
import { usePages, useVideos } from './queries';

const LAST = 'cs-plan-page';

/** The page last looked at: where the phone's Pages tab goes. */
export function lastPage(): string | null {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null; // Remembering is a convenience.
  }
}

export function rememberPage(id: string) {
  try {
    localStorage.setItem(LAST, id);
  } catch {
    // As above.
  }
}

/** The page in the address (/p/:pageId/…). */
export function usePlanPage() {
  const { pageId } = useParams();
  const pages = usePages();
  return pages.data?.find((p) => p.id === pageId) ?? null;
}

/** A page's videos (its setup isn't one). */
export function usePlanVideos(pageId: string | undefined) {
  const videos = useVideos();
  return { pending: videos.isPending, list: (videos.data ?? []).filter((v) => v.kind !== 'page' && v.pageId === pageId) };
}

export const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Where a video is on the calendar: the day it was posted, else the day planned. */
export const onDay = (v: VideoSummary) => (v.postedAt ? dayOf(new Date(v.postedAt)) : v.plannedFor);

export const dayLabel = (day: string, long = false) => new Date(`${day}T12:00`).toLocaleDateString([], { weekday: long ? 'long' : 'short', month: long ? 'long' : 'short', day: 'numeric' });
