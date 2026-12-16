// "Which video?": for footage shared from the phone or dropped on the laptop. A video already started, one of the
// page's ideas (ideas.md), or a new name. The page is fixed (a page's Videos) or picked here (a share).

import { ArrowUp } from 'lucide-react';
import { useState } from 'react';
import type { Page, Video } from '@shared/types';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { keys, queryClient, useIdeas, usePages, useVideos } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { CLIPS_SLUG } from '@/pages/ClipsPage';

const LAST = 'cs-last-page';

/** The pages footage can go to: every page but the lecture clips. */
export const videoPages = (pages: Page[] | undefined) => (pages ?? []).filter((p) => p.slug !== CLIPS_SLUG);

export function WhichVideo({ pageId, onPick, suggested = '' }: { pageId?: string; onPick: (v: { id: string; pageId: string }) => void; suggested?: string }) {
  const pages = videoPages(usePages().data);
  const [picked, setPicked] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST);
    } catch {
      return null;
    }
  });
  const page = pageId ?? (pages.find((p) => p.id === picked) ?? pages[0])?.id;
  const ideas = useIdeas(page);
  const videos = useVideos();
  const [name, setName] = useState(suggested);
  const [busy, setBusy] = useState(false);
  const started = (videos.data ?? []).filter((v) => v.pageId === page && v.kind !== 'page' && (v.status === 'turn' || v.status === 'making')).slice(0, 8);

  const make = async (body: { title?: string; idea?: string }) => {
    if (!page || busy) return;
    setBusy(true);
    try {
      const v = await api<Video>('/api/videos', { body: { pageId: page, go: false, ...body } });
      void queryClient.invalidateQueries({ queryKey: keys.videos });
      onPick(v);
    } finally {
      setBusy(false);
    }
  };
  const choosePage = (id: string) => {
    setPicked(id);
    try {
      localStorage.setItem(LAST, id);
    } catch {
      // Remembering is a convenience.
    }
  };
  const row = 'flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm hover:border-foreground/30 disabled:opacity-50';

  return (
    <div className="flex min-h-0 flex-col gap-3">
      {!pageId && pages.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {pages.map((p) => (
            <button key={p.id} type="button" onClick={() => choosePage(p.id)} className={cn('flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs', page === p.id ? 'border-foreground text-foreground' : 'text-muted-foreground')}>
              <span className="size-2 rounded-full" style={{ background: p.color }} /> {p.name}
            </button>
          ))}
        </div>
      )}
      <form
        className="flex items-center gap-2 rounded-xl border px-3 py-1.5 focus-within:border-foreground/30"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) void make({ title: name.trim() });
        }}
      >
        <input value={name} onChange={(e) => setName(e.currentTarget.value)} placeholder="New video’s name" aria-label="New video’s name" className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
        <Button type="submit" size="icon" className="size-7" disabled={!name.trim() || busy} aria-label="Start it">
          <ArrowUp className="size-4" />
        </Button>
      </form>
      <div className="flex min-h-0 flex-col gap-1.5 overflow-y-auto">
        {started.length > 0 && <div className="pt-1 text-xs text-muted-foreground">Started</div>}
        {started.map((v) => (
          <button key={v.id} type="button" disabled={busy} onClick={() => onPick(v)} className={row}>
            <span className="min-w-0 flex-1 truncate">{v.title}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{v.reason}</span>
          </button>
        ))}
        {(ideas.data ?? []).length > 0 && <div className="pt-1 text-xs text-muted-foreground">Ideas</div>}
        {(ideas.data ?? []).map((i) => (
          <button key={i.title} type="button" disabled={busy} onClick={() => void make({ idea: i.title })} className={row}>
            <span className="min-w-0 flex-1 truncate">{i.title}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
