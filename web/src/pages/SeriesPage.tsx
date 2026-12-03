// Series: a name, an About every episode follows (Claude gets it with the episode's first run), and the episodes.

import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Page, Series, VideoSummary } from '@shared/types';
import { AddLine, PlanHeader } from '@/components/PlanHeader';
import { Button } from '@/components/ui/button';
import { usePlanPage, usePlanVideos } from '@/lib/plan';
import { useCreateVideo, useSeries, useSeriesActions } from '@/lib/queries';

export function SeriesPage() {
  const { pages, page, pick } = usePlanPage();
  const { list } = usePlanVideos(page?.id ?? null);
  const series = useSeries();
  const act = useSeriesActions();
  const shown = (series.data ?? []).filter((s) => !page || s.pageId === page.id);
  return (
    <div className="h-full overflow-y-auto">
      <PlanHeader pages={pages} page={page} pick={pick} />
      <div className="flex max-w-3xl flex-col gap-8 px-4 pb-8 md:px-6">
        {shown.map((s) => (
          <OneSeries key={s.id} s={s} page={pages.find((p) => p.id === s.pageId)} episodes={list.filter((v) => v.seriesId === s.id).sort((a, b) => (a.episode ?? 1e9) - (b.episode ?? 1e9))} />
        ))}
        <AddLine placeholder="New series" pages={pages} page={page} onAdd={(name, pageId) => act.create.mutate({ name, pageId })} />
      </div>
    </div>
  );
}

function OneSeries({ s, page, episodes }: { s: Series; page?: Page; episodes: VideoSummary[] }) {
  const act = useSeriesActions();
  const create = useCreateVideo();
  const [confirm, setConfirm] = useState(false);
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="size-2 shrink-0 rounded-full" style={{ background: page?.color }} />
        <input
          key={s.name}
          defaultValue={s.name}
          aria-label="Series name"
          maxLength={80}
          className="min-w-0 flex-1 rounded bg-transparent px-1 font-semibold outline-none focus:bg-secondary"
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          onBlur={(e) => {
            const name = e.currentTarget.value.trim();
            if (name && name !== s.name) act.update.mutate({ id: s.id, name });
            else e.currentTarget.value = s.name;
          }}
        />
        {confirm ? (
          <Button size="sm" variant="destructive" onClick={() => act.remove.mutate(s.id)}>
            Delete the series, keep its videos
          </Button>
        ) : (
          <Button size="icon" variant="ghost" aria-label="Delete this series" onClick={() => setConfirm(true)} onBlur={() => setTimeout(() => setConfirm(false), 200)}>
            <Trash2 className="size-4" />
          </Button>
        )}
      </div>
      <textarea
        key={s.about}
        defaultValue={s.about}
        aria-label="What every episode follows"
        placeholder="What every episode follows"
        className="field-sizing-content max-h-80 min-h-16 resize-none rounded-xl border bg-card p-3 text-base leading-relaxed outline-none focus:border-foreground/25 md:text-sm"
        onBlur={(e) => e.currentTarget.value !== s.about && act.update.mutate({ id: s.id, about: e.currentTarget.value })}
      />
      {episodes.length > 0 && (
        <div className="flex flex-col divide-y overflow-hidden rounded-xl border">
          {episodes.map((v) => (
            <Link key={v.id} to={`/v/${v.id}`} className="flex items-center gap-3 px-3 py-2.5 text-sm hover:bg-accent">
              <span className="w-6 shrink-0 text-right font-mono text-xs text-muted-foreground">{v.episode ?? ''}</span>
              <span className="min-w-0 flex-1 truncate">{v.title}</span>
              <span className="max-w-[40%] shrink-0 truncate text-xs text-muted-foreground">{v.reason}</span>
            </Link>
          ))}
        </div>
      )}
      <AddLine placeholder="New episode" pages={[]} page={page ?? null} onAdd={(title, pageId) => create.mutate({ pageId, title, plan: 'idea', seriesId: s.id, go: false })} />
    </section>
  );
}
