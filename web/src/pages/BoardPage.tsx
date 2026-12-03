// The board: every idea and video in the column it's in. I move cards between the first three (Idea, Writing, Ready to
// film); once Claude makes one, its column follows its status by itself. On the phone, one column at a time.

import { useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { PLAN_LABEL, PLANS, type Page, type Plan, type Series, type VideoSummary } from '@shared/types';
import { AddLine, PlanHeader } from '@/components/PlanHeader';
import { Spinner } from '@/components/ui/spinner';
import { ago } from '@/lib/format';
import { dayLabel, usePlanPage, usePlanVideos } from '@/lib/plan';
import { useCreateVideo, usePatchVideo, useSeries } from '@/lib/queries';
import { usePhone } from '@/lib/usePhone';
import { cn } from '@/lib/utils';

type Column = { key: string; label: string; plan: Plan | null; list: VideoSummary[] };

export function BoardPage() {
  const phone = usePhone();
  const { pages, page, pick } = usePlanPage();
  const { pending, list } = usePlanVideos(page?.id ?? null);
  const series = useSeries();
  const create = useCreateVideo();
  const patch = usePatchVideo();
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [shown, setShown] = useState('idea');

  const columns: Column[] = [
    ...PLANS.map((p) => ({ key: p, label: PLAN_LABEL[p], plan: p, list: list.filter((v) => v.plan === p).sort((a, b) => a.planPos - b.planPos) })),
    ...(
      [
        ['making', 'Making'],
        ['turn', 'Your turn'],
        ['ready', 'Ready to post'],
        ['posted', 'Posted'],
      ] as const
    ).map(([key, label]) => ({ key, label, plan: null, list: list.filter((v) => v.status === key) })),
  ];

  /** Into a column: before the card it's dropped on, else at the end. */
  const drop = (col: Column, before?: VideoSummary) => {
    const id = drag;
    setDrag(null);
    setOver(null);
    const v = list.find((x) => x.id === id);
    if (!v || !col.plan || v.id === before?.id) return;
    if (v.status !== 'plan' && (v.status !== 'turn' || v.latest)) return void toast('It’s already being made');
    const rest = col.list.filter((x) => x.id !== v.id);
    const i = before ? rest.findIndex((x) => x.id === before.id) : rest.length;
    const prev = rest[i - 1]?.planPos;
    const next = rest[i]?.planPos;
    const planPos = prev === undefined ? (next === undefined ? 0 : next - 1000) : next === undefined ? prev + 1000 : (prev + next) / 2;
    patch.mutate({ id: v.id, plan: col.plan, planPos });
  };

  const cards = (col: Column) => (
    <>
      {col.plan === 'idea' && <AddLine placeholder="New idea" pages={pages} page={page} onAdd={(title, pageId) => create.mutate({ pageId, title, plan: 'idea', go: false })} />}
      {col.list.slice(0, col.key === 'posted' ? 20 : undefined).map((v) => (
        <div
          key={v.id}
          draggable={!phone && !!(v.plan || (v.status === 'turn' && !v.latest))}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', v.title);
            setDrag(v.id);
          }}
          onDragEnd={() => (setDrag(null), setOver(null))}
          onDragOver={(e) => {
            if (!drag || !col.plan) return;
            e.preventDefault();
            e.stopPropagation();
            setOver(v.id);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            drop(col, v);
          }}
          className={cn('rounded-xl', over === v.id && drag !== v.id && 'shadow-[0_-2px_0_0_var(--you)]', drag === v.id && 'opacity-40')}
        >
          <BoardCard v={v} page={pages.find((p) => p.id === v.pageId)} showPage={!page} series={series.data?.find((s) => s.id === v.seriesId)} />
        </div>
      ))}
    </>
  );

  const open = columns.find((c) => c.key === shown)!;
  return (
    <div className="flex h-full flex-col">
      <PlanHeader pages={pages} page={page} pick={pick} />
      {pending ? (
        <Spinner className="mx-auto mt-10" />
      ) : phone ? (
        <>
          <div className="flex gap-1.5 overflow-x-auto px-4 pb-3">
            {columns.map((c) => (
              <button key={c.key} type="button" onClick={() => setShown(c.key)} aria-pressed={c.key === shown} className={cn('shrink-0 rounded-lg px-2.5 py-1.5 text-sm', c.key === shown ? 'bg-secondary text-foreground' : 'text-muted-foreground')}>
                {c.label} <span className="font-mono text-xs text-muted-foreground">{c.list.length}</span>
              </button>
            ))}
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 pb-4">
            {cards(open)}
            {!open.list.length && open.plan !== 'idea' && <p className="pt-6 text-center text-sm text-muted-foreground">Nothing here.</p>}
          </div>
        </>
      ) : (
        <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-6 pb-4">
          {columns.map((c) => (
            <section
              key={c.key}
              aria-label={c.label}
              className={cn('flex w-60 shrink-0 flex-col rounded-xl bg-card/40', over === c.key && c.plan && 'bg-card')}
              onDragOver={(e) => {
                if (!drag || !c.plan) return;
                e.preventDefault();
                setOver(c.key);
              }}
              onDrop={(e) => {
                e.preventDefault();
                drop(c);
              }}
            >
              <h2 className="px-3 pt-3 pb-2 text-sm font-semibold">
                {c.label} <span className="ml-1 font-mono text-xs font-normal text-muted-foreground">{c.list.length}</span>
              </h2>
              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">{cards(c)}</div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function BoardCard({ v, page, showPage, series }: { v: VideoSummary; page?: Page; showPage: boolean; series?: Series }) {
  const navigate = useNavigate();
  const when = v.postedAt ? ago(v.postedAt) : v.plannedFor ? dayLabel(v.plannedFor) : '';
  const about = [showPage && page?.name, series && `${series.name}${v.episode != null ? ` · ${v.episode}` : ''}`].filter(Boolean).join(' · ');
  return (
    <button type="button" onClick={() => navigate(`/v/${v.id}`)} className="flex w-full flex-col gap-1.5 rounded-xl border bg-card p-3 text-left hover:border-foreground/25">
      <span className="line-clamp-3 text-sm leading-snug font-medium">{v.title}</span>
      {(v.status === 'turn' || v.status === 'making') && <span className={cn('line-clamp-2 text-xs', v.status === 'turn' && v.unseen ? 'text-you' : 'text-muted-foreground')}>{v.reason}</span>}
      {(about || when) && (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {showPage && <span className="size-1.5 shrink-0 rounded-full" style={{ background: page?.color }} />}
          <span className="min-w-0 flex-1 truncate">{about}</span>
          <span className="shrink-0">{when}</span>
        </span>
      )}
    </button>
  );
}
