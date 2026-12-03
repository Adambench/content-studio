// The calendar: the day each video is planned for, or was posted. On the laptop a card is dragged onto a day (or back
// to the side to take the day off); on the phone it's a list of days, and a day is picked on the card.

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { VideoSummary } from '@shared/types';
import { PlanHeader } from '@/components/PlanHeader';
import { Button } from '@/components/ui/button';
import { dayLabel, dayOf, onDay, usePlanPage, usePlanVideos } from '@/lib/plan';
import { usePatchVideo } from '@/lib/queries';
import { usePhone } from '@/lib/usePhone';
import { cn } from '@/lib/utils';

export function CalendarPage() {
  const phone = usePhone();
  const navigate = useNavigate();
  const { pages, page, pick } = usePlanPage();
  const { list } = usePlanVideos(page?.id ?? null);
  const patch = usePatchVideo();
  const today = dayOf(new Date());
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const color = (v: VideoSummary) => pages.find((p) => p.id === v.pageId)?.color;
  const byDay = new Map<string, VideoSummary[]>();
  for (const v of list) {
    const d = onDay(v);
    if (d) byDay.set(d, [...(byDay.get(d) ?? []), v]);
  }
  const free = list.filter((v) => !onDay(v));

  const start = new Date(month);
  start.setDate(1 - ((month.getDay() + 6) % 7)); // weeks start on Monday
  const count = Math.ceil(((month.getDay() + 6) % 7 + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7) * 7;
  const days = Array.from({ length: count }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const step = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));

  const zone = (key: string, day: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!drag) return;
      e.preventDefault();
      setOver(key);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      if (drag) patch.mutate({ id: drag, plannedFor: day });
      setDrag(null);
      setOver(null);
    },
  });
  const chip = (v: VideoSummary) => (
    <button
      key={v.id}
      type="button"
      title={v.title}
      draggable={!phone && !v.postedAt}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', v.title);
        setDrag(v.id);
      }}
      onDragEnd={() => (setDrag(null), setOver(null))}
      onClick={() => navigate(`/v/${v.id}`)}
      className={cn('flex w-full shrink-0 items-center gap-1.5 rounded-md border bg-card text-left hover:border-foreground/25', phone ? 'px-3 py-2.5 text-sm' : 'px-1.5 py-1 text-xs', v.postedAt && 'text-muted-foreground', drag === v.id && 'opacity-40')}
    >
      <span className="size-1.5 shrink-0 rounded-full" style={{ background: color(v) }} />
      <span className="min-w-0 flex-1 truncate">{v.title}</span>
      {phone && <span className="shrink-0 text-xs text-muted-foreground">{v.status === 'plan' || v.postedAt ? v.reason : ''}</span>}
    </button>
  );

  const bar = (
    <div className="flex items-center gap-1 px-4 pb-2 md:px-0">
      <span className="flex-1 text-sm font-semibold">{month.toLocaleDateString([], { month: 'long', year: 'numeric' })}</span>
      <Button size="sm" variant="ghost" onClick={() => setMonth(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>
        Today
      </Button>
      <Button size="icon" variant="ghost" aria-label="Month before" onClick={() => step(-1)}>
        <ChevronLeft />
      </Button>
      <Button size="icon" variant="ghost" aria-label="Next month" onClick={() => step(1)}>
        <ChevronRight />
      </Button>
    </div>
  );

  if (phone) {
    const inMonth = days.filter((d) => d.getMonth() === month.getMonth()).map(dayOf).filter((d) => byDay.has(d));
    return (
      <div className="flex h-full flex-col">
        <PlanHeader pages={pages} page={page} pick={pick} />
        {bar}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
          {!inMonth.length && <p className="text-sm text-muted-foreground">Nothing is planned this month.</p>}
          {inMonth.map((d) => (
            <section key={d} className="flex flex-col gap-1.5">
              <h2 className={cn('text-xs', d === today ? 'text-you' : 'text-muted-foreground')}>{d === today ? 'Today' : dayLabel(d, true)}</h2>
              {byDay.get(d)!.map(chip)}
            </section>
          ))}
          {free.length > 0 && (
            <section className="flex flex-col gap-1.5">
              <h2 className="text-xs text-muted-foreground">No day yet</h2>
              {free.map(chip)}
            </section>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <PlanHeader pages={pages} page={page} pick={pick} />
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_220px] gap-4 px-6 pb-4">
        <div className="flex min-h-0 flex-col">
          {bar}
          <div className="grid grid-cols-7 pb-1 text-xs text-muted-foreground">
            {days.slice(0, 7).map((d) => (
              <span key={d.getDay()} className="px-2">
                {d.toLocaleDateString([], { weekday: 'short' })}
              </span>
            ))}
          </div>
          <div className="grid min-h-0 flex-1 auto-rows-fr grid-cols-7 gap-px overflow-hidden rounded-xl border bg-border">
            {days.map((date) => {
              const d = dayOf(date);
              return (
                <div key={d} {...zone(d, d)} className={cn('flex min-h-0 min-w-0 flex-col gap-1 overflow-y-auto bg-background p-1.5', date.getMonth() !== month.getMonth() && 'opacity-45', over === d && 'bg-card')}>
                  <span className={cn('px-1 font-mono text-xs', d === today ? 'text-you' : 'text-muted-foreground')}>{date.getDate()}</span>
                  {byDay.get(d)?.map(chip)}
                </div>
              );
            })}
          </div>
        </div>
        <aside {...zone('free', null)} className={cn('flex min-h-0 flex-col gap-1.5 overflow-y-auto rounded-xl p-2', over === 'free' && 'bg-card')}>
          <h2 className="pb-1 text-sm font-semibold">No day yet</h2>
          {free.map(chip)}
        </aside>
      </div>
    </div>
  );
}
