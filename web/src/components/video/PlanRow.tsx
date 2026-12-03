// Where a video is in my plan: its column (until it's being made), its series and number, the day I mean to post it.

import { PLAN_LABEL, PLANS, type Plan, type VideoDetail } from '@shared/types';
import { useSeries, useVideoActions } from '@/lib/queries';
import { cn } from '@/lib/utils';

const field = 'h-8 min-w-0 rounded-md border bg-transparent px-2 text-sm text-foreground outline-none focus:border-foreground/30 [color-scheme:dark] md:h-7 md:text-xs';

export function PlanRow({ detail, className }: { detail: VideoDetail; className?: string }) {
  const v = detail.video;
  const act = useVideoActions(v.id);
  const series = useSeries();
  const mine = (series.data ?? []).filter((s) => s.pageId === v.pageId);
  const movable = v.status === 'plan' || (v.status === 'turn' && !detail.versions.length);
  return (
    <div className={cn('flex flex-wrap items-center gap-2 text-xs text-muted-foreground', className)}>
      {movable && (
        <select aria-label="Column" className={field} value={v.plan ?? ''} onChange={(e) => act.update.mutate({ plan: e.currentTarget.value as Plan })}>
          {!v.plan && (
            <option value="" disabled>
              Your turn
            </option>
          )}
          {PLANS.map((p) => (
            <option key={p} value={p}>
              {PLAN_LABEL[p]}
            </option>
          ))}
        </select>
      )}
      {(mine.length > 0 || v.seriesId) && (
        <select aria-label="Series" className={cn(field, 'max-w-44')} value={v.seriesId ?? ''} onChange={(e) => act.update.mutate({ seriesId: e.currentTarget.value || null })}>
          <option value="">No series</option>
          {mine.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      )}
      {v.seriesId && (
        <label className="flex items-center gap-1.5">
          Episode
          <input
            key={v.episode}
            type="number"
            min={0}
            max={9999}
            defaultValue={v.episode ?? ''}
            className={cn(field, 'w-16')}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={(e) => {
              const n = e.currentTarget.value === '' ? null : Math.round(Number(e.currentTarget.value));
              if (n !== v.episode) act.update.mutate({ episode: n });
            }}
          />
        </label>
      )}
      {!v.postedAt && (
        <label className="flex items-center gap-1.5">
          Post on
          <input type="date" key={v.plannedFor} defaultValue={v.plannedFor ?? ''} className={field} onBlur={(e) => (e.currentTarget.value || null) !== v.plannedFor && act.update.mutate({ plannedFor: e.currentTarget.value || null })} onChange={(e) => e.currentTarget.value.startsWith('20') && act.update.mutate({ plannedFor: e.currentTarget.value })} />
        </label>
      )}
    </div>
  );
}
