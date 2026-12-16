// Lecture clips (Gentle Return): a YouTube link, what to look for if anything, how many clips. They're made at once;
// each opens to watch, comment and fix, copy its caption and download it.

import { Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import type { Video } from '@shared/types';
import { VideoGrid } from '@/components/VideoCard';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import { usePages, useVideos, queryClient, keys } from '@/lib/queries';
import { useMutation } from '@tanstack/react-query';

export const CLIPS_SLUG = 'gentle-return';

export function ClipsPage() {
  const pages = usePages();
  const videos = useVideos();
  const page = pages.data?.find((p) => p.slug === CLIPS_SLUG);
  const [url, setUrl] = useState('');
  const [said, setSaid] = useState('');
  const [count, setCount] = useState(3);
  const start = useMutation({
    mutationFn: () => api<Video>('/api/gr/lecture', { body: { url: url.trim(), said: said.trim(), count } }),
    onSuccess: () => {
      setUrl('');
      setSaid('');
      void queryClient.invalidateQueries({ queryKey: keys.videos });
    },
  });
  const list = (videos.data ?? []).filter((v) => v.pageId === page?.id && v.status !== 'plan');
  const ok = /youtu\.?be/.test(url);

  if (pages.data && !page) return <div className="grid h-full place-items-center text-sm text-muted-foreground">There’s no Gentle Return page on this server.</div>;
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-6 md:px-8">
        <form
          className="mx-auto flex w-full max-w-2xl flex-col gap-2 rounded-2xl border bg-card p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (ok) start.mutate();
          }}
        >
          <input value={url} onChange={(e) => setUrl(e.currentTarget.value)} placeholder="YouTube link to the lecture" aria-label="YouTube link" inputMode="url" className="h-10 rounded-lg bg-transparent px-2 text-base outline-none placeholder:text-muted-foreground" />
          <textarea value={said} onChange={(e) => setSaid(e.currentTarget.value)} rows={2} placeholder="What to look for (optional)" aria-label="What to look for" className="resize-none rounded-lg bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground" />
          <div className="flex items-center gap-2 border-t pt-2">
            <span className="px-2 text-sm text-muted-foreground">Clips</span>
            <Button type="button" size="icon" variant="ghost" className="size-8" onClick={() => setCount(Math.max(1, count - 1))} aria-label="Fewer">
              <Minus className="size-4" />
            </Button>
            <span className="w-5 text-center font-mono text-sm tabular-nums">{count}</span>
            <Button type="button" size="icon" variant="ghost" className="size-8" onClick={() => setCount(Math.min(8, count + 1))} aria-label="More">
              <Plus className="size-4" />
            </Button>
            <Button type="submit" className="ml-auto" disabled={!ok || start.isPending}>
              {start.isPending && <Spinner />} Make them
            </Button>
          </div>
        </form>
        {videos.isPending && <Spinner className="mx-auto" />}
        <VideoGrid list={list} />
        {!videos.isPending && !list.length && <p className="text-center text-sm text-muted-foreground">Paste a lecture above.</p>}
      </div>
    </div>
  );
}
