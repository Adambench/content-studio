// Under the terminal: my notes on this video, each pinned to the moment I was on, and Fix, which types them all into
// its Claude Code. What else I want I tell Claude Code itself, in the terminal.

import { ArrowUp, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { Note, VideoDetail } from '@shared/types';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { Spinner } from '@/components/ui/spinner';
import { tc } from '@/lib/format';
import { useVideoActions } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { usePlayer, usePS } from './player';

const where = (n: Note) => (n.slide ? `slide ${n.slide}` : n.at != null ? tc(n.at) : '');

export function Dock({ detail }: { detail: VideoDetail }) {
  const p = usePlayer();
  const act = useVideoActions(detail.video.id);
  const [text, setText] = useState('');
  const ta = useRef<HTMLTextAreaElement | null>(null);
  const t = usePS((s) => s.t);
  const slide = usePS((s) => s.slide);
  const ver = usePS((s) => s.ver);
  const version = detail.versions.find((v) => v.n === ver) ?? detail.versions.at(-1) ?? null;
  const notes = detail.notes.filter((n) => n.status !== 'fixed');
  const open = notes.filter((n) => n.status === 'open').length;
  const job = detail.job;
  const posted = detail.video.status === 'posted';

  const send = () => {
    const v = text.trim();
    if (!v || !version) return;
    const now = p.get();
    act.addNote.mutate({ versionN: version.n, text: v, ...(version.kind === 'carousel' ? { slide: now.slide + 1 } : { at: Math.round(now.t * 10) / 10 }) });
    setText('');
    requestAnimationFrame(() => size(ta.current));
  };
  const go = (n: Note) => {
    p.set({ ver: n.versionN, compare: false, ...(n.slide ? { slide: n.slide - 1 } : {}) });
    if (n.at != null) p.seek(n.at);
  };

  return (
    <div className="flex flex-col gap-2 border-t p-3">
      {(job || detail.video.status === 'making') && (
        <div className="flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-1.5 text-xs text-muted-foreground">
          <Spinner className="size-3.5" />
          <span className="min-w-0 flex-1 truncate">{job ? (job.status === 'queued' ? 'Starting in a moment' : job.step || 'Working') : detail.video.reason}</span>
          <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => act.stop.mutate()}>
            Stop
          </Button>
        </div>
      )}
      {notes.length > 0 && (
        <ul className="flex max-h-40 flex-col gap-0.5 overflow-y-auto">
          {notes.map((n) => (
            <li key={n.id} className="group flex items-start gap-2 rounded-lg px-1.5 py-1 text-sm hover:bg-muted/50">
              <button type="button" onClick={() => go(n)} className="flex min-w-0 flex-1 items-start gap-2 text-left">
                <span className={cn('mt-0.5 shrink-0 rounded px-1 font-mono text-[11px]', n.status === 'open' ? 'bg-you/15 text-you' : 'bg-muted text-muted-foreground')}>
                  v{n.versionN} {where(n)}
                </span>
                <span className={cn('min-w-0', n.status === 'sent' && 'text-muted-foreground')}>{n.text}</span>
              </button>
              {n.status === 'sent' ? (
                <span className="shrink-0 pt-0.5 text-[11px] text-muted-foreground">sent</span>
              ) : (
                <button type="button" aria-label="Delete this note" onClick={() => act.dropNote.mutate(n.id)} className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground focus:opacity-100">
                  <X className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {open > 0 && (
        <Button onClick={() => act.fix.mutate()} disabled={act.fix.isPending}>
          Fix {open === 1 ? 'my note' : `my ${open} notes`} <Kbd className="ml-1 hidden md:inline-flex">F</Kbd>
        </Button>
      )}
      {version && !posted && (
        <div className="flex items-end gap-2 rounded-2xl border bg-card py-1.5 pr-1.5 pl-3 focus-within:border-foreground/25">
          <span className="mb-1.5 shrink-0 rounded bg-you/15 px-1 font-mono text-[11px] text-you">
            v{version.n} {version.kind === 'carousel' ? `slide ${slide + 1}` : tc(t)}
          </span>
          <textarea
            ref={(el) => {
              ta.current = el;
              p.dock.current = el;
            }}
            rows={1}
            value={text}
            aria-label="Note on this moment"
            placeholder="Note on this moment…"
            className="max-h-32 min-h-7 flex-1 resize-none bg-transparent py-1 text-sm outline-none placeholder:text-muted-foreground"
            onFocus={() => p.pause()}
            onChange={(e) => {
              setText(e.currentTarget.value);
              size(e.currentTarget);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              } else if (e.key === 'Escape') e.currentTarget.blur();
            }}
          />
          <Button size="icon" className="size-8 shrink-0 rounded-lg" onClick={send} disabled={!text.trim()} aria-label="Add the note">
            <ArrowUp className="size-4" />
          </Button>
        </div>
      )}
    </div>
  );
}

function size(el: HTMLTextAreaElement | null) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
}
