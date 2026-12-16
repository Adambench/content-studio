// A video as a card: its newest frame (or its title), what it waits for, and progress while it's being made. A new
// version I haven't watched is ringed blue with New; watched ones are dimmed with a tick.

import { Check, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { VideoSummary } from '@shared/types';
import { Spinner } from '@/components/ui/spinner';
import { mediaUrl } from '@/lib/api';
import { secs } from '@/lib/format';
import { cn } from '@/lib/utils';

/** Where each video is: new versions to watch first, then what Claude is making, then what's watched; posted ones
 *  fold away at the bottom. */
export function VideoGrid({ list }: { list: VideoSummary[] }) {
  const [showPosted, setShowPosted] = useState(false);
  const making = list.filter((v) => v.status === 'making');
  const rest = list.filter((v) => v.status !== 'making' && v.status !== 'posted');
  const toWatch = rest.filter((v) => v.unseen || v.reason.startsWith('Claude asks'));
  const watched = rest.filter((v) => !toWatch.includes(v) && v.latest);
  const notMade = rest.filter((v) => !toWatch.includes(v) && !v.latest);
  const posted = list.filter((v) => v.status === 'posted');
  return (
    <div className="flex flex-col gap-7">
      <Group title="To watch" list={toWatch} tone="you" />
      <Group title="Being made" list={making} />
      <Group title="Not made yet" list={notMade} />
      <Group title="Watched" list={watched} />
      {posted.length > 0 && (
        <div className="flex flex-col gap-3">
          <button type="button" onClick={() => setShowPosted((o) => !o)} className="flex items-center gap-1.5 self-start text-sm text-muted-foreground hover:text-foreground">
            <ChevronRight className={cn('size-4 transition-transform', showPosted && 'rotate-90')} />
            Posted · {posted.length}
          </button>
          {showPosted && <Cards list={posted} />}
        </div>
      )}
    </div>
  );
}

function Group({ title, list, tone }: { title: string; list: VideoSummary[]; tone?: 'you' }) {
  if (!list.length) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className={cn('flex items-center gap-2 text-sm font-medium', tone === 'you' ? 'text-you' : 'text-muted-foreground')}>
        {tone === 'you' && <span className="size-2 rounded-full bg-you" />}
        {title} · {list.length}
      </h2>
      <Cards list={list} />
    </section>
  );
}

function Cards({ list }: { list: VideoSummary[] }) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] md:gap-x-4 md:gap-y-6">
      {list.map((v) => (
        <VideoCard key={v.id} v={v} />
      ))}
    </div>
  );
}

export function VideoCard({ v }: { v: VideoSummary }) {
  const navigate = useNavigate();
  const fresh = v.status !== 'making' && v.status !== 'posted' && (v.unseen || v.reason.startsWith('Claude asks'));
  const watched = !fresh && !!v.latest && v.status !== 'making';
  return (
    <button type="button" onClick={() => navigate(`/v/${v.id}`)} className="group flex flex-col gap-2 text-left">
      <Thumb v={v} fresh={fresh} watched={watched} />
      <div className={cn('line-clamp-2 text-sm leading-snug font-medium', watched && 'text-muted-foreground')}>{v.title}</div>
      {v.status === 'making' ? (
        <div className="flex flex-col gap-1">
          <div className="truncate text-xs text-muted-foreground">{v.reason}</div>
          {v.job && (
            <div className="h-0.5 overflow-hidden rounded bg-muted">
              <div className="h-full bg-foreground transition-[width] duration-700" style={{ width: `${Math.round(v.job.progress * 100)}%` }} />
            </div>
          )}
        </div>
      ) : (
        <div className={cn('flex items-center gap-1.5 text-xs', fresh ? 'text-you' : v.reason.startsWith('Stopped') ? 'text-destructive' : 'text-muted-foreground')}>
          <span className="line-clamp-2">{v.reason}</span>
        </div>
      )}
    </button>
  );
}

function Thumb({ v, fresh, watched }: { v: VideoSummary; fresh: boolean; watched: boolean }) {
  const l = v.latest;
  const src = l ? (l.kind === 'carousel' ? `/media/slide/${l.id}/0` : `/media/poster/${l.id}`) : null;
  return (
    <div className={cn('relative aspect-[9/16] w-full overflow-hidden rounded-xl border bg-card transition group-hover:-translate-y-0.5', fresh ? 'border-you ring-2 ring-you/40' : 'group-hover:border-foreground/20')}>
      {src ? (
        <img src={mediaUrl(src)} alt="" loading="lazy" className={cn('size-full transition-opacity', l!.kind === 'carousel' ? 'object-contain' : 'object-cover', watched && 'opacity-45 group-hover:opacity-90')} />
      ) : (
        <div className="absolute inset-x-3 top-[14%] text-[15px] leading-tight font-extrabold text-balance text-white/80 uppercase">{v.title}</div>
      )}
      {v.status === 'making' && (
        <div className="absolute inset-0 grid place-items-center bg-black/40">
          <Spinner />
        </div>
      )}
      {l && <span className="absolute right-1.5 bottom-1.5 rounded bg-black/70 px-1.5 font-mono text-[11px] text-white">{l.kind === 'carousel' ? `${l.slides} slides` : secs(l.duration)}</span>}
      {fresh && <span className="absolute top-1.5 left-1.5 rounded bg-you px-1.5 text-[11px] font-semibold text-black">New</span>}
      {watched && <span className="absolute top-1.5 left-1.5 grid size-5 place-items-center rounded-full bg-black/70 text-white" aria-label={v.status === 'posted' ? 'Posted' : 'Watched'}><Check className="size-3" /></span>}
    </div>
  );
}
