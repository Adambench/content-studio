// A video as a card: its newest frame (or its title), what it waits for, and progress while it's being made.

import { useNavigate } from 'react-router';
import type { VideoSummary } from '@shared/types';
import { Spinner } from '@/components/ui/spinner';
import { mediaUrl } from '@/lib/api';
import { secs } from '@/lib/format';
import { cn } from '@/lib/utils';

export function VideoGrid({ list }: { list: VideoSummary[] }) {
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
  const mine = v.status === 'turn' && (v.unseen || v.reason.startsWith('Claude asks'));
  return (
    <button type="button" onClick={() => navigate(`/v/${v.id}`)} className="group flex flex-col gap-2 text-left">
      <Thumb v={v} />
      <div className="line-clamp-2 text-sm leading-snug font-medium">{v.title}</div>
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
        <div className={cn('flex items-center gap-1.5 text-xs', mine ? 'text-you' : v.reason.startsWith('Stopped') ? 'text-destructive' : 'text-muted-foreground')}>
          {mine && v.unseen && <span className="size-1.5 shrink-0 rounded-full bg-you" />}
          <span className="line-clamp-2">{v.reason}</span>
        </div>
      )}
    </button>
  );
}

function Thumb({ v }: { v: VideoSummary }) {
  const l = v.latest;
  const src = l ? (l.kind === 'carousel' ? `/media/slide/${l.id}/0` : `/media/poster/${l.id}`) : null;
  return (
    <div className="relative aspect-[9/16] w-full overflow-hidden rounded-xl border bg-card transition group-hover:-translate-y-0.5 group-hover:border-foreground/20">
      {src ? (
        <img src={mediaUrl(src)} alt="" loading="lazy" className={cn('size-full', l!.kind === 'carousel' ? 'object-contain' : 'object-cover')} />
      ) : (
        <div className="absolute inset-x-3 top-[14%] text-[15px] leading-tight font-extrabold text-balance text-white/80 uppercase">{v.title}</div>
      )}
      {v.status === 'making' && (
        <div className="absolute inset-0 grid place-items-center bg-black/40">
          <Spinner />
        </div>
      )}
      {l && <span className="absolute right-1.5 bottom-1.5 rounded bg-black/70 px-1.5 font-mono text-[11px] text-white">{l.kind === 'carousel' ? `${l.slides} slides` : secs(l.duration)}</span>}
      {v.status === 'posted' && <span className="absolute top-1.5 left-1.5 rounded bg-black/70 px-1.5 text-[11px] text-white">Posted</span>}
    </div>
  );
}
