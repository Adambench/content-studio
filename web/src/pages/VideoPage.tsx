// One video: the version in the middle, its Claude Code beside it (a real terminal on ai-server, in the video's
// folder), my notes under that with Fix. Script and Files open on the side. On the phone the video fills the screen
// and Claude Code slides up.

import { ArrowLeft, Check, Columns2, Download, FileText, FolderOpen, Layers, PenLine, SquareTerminal, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import type { VideoDetail } from '@shared/types';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { Dock } from '@/components/video/Dock';
import { PostSheet } from '@/components/video/PostSheet';
import { createPlayer, PlayerCtx, usePlayer, usePS } from '@/components/video/player';
import { BeforeBar, shownVersion, Stage } from '@/components/video/Stage';
import { FilesTab, ScriptTab, TerminalTab } from '@/components/video/Tabs';
import { Timeline } from '@/components/video/Timeline';
import { tc } from '@/lib/format';
import { isNative, pickToVideo } from '@/lib/native';
import { usePages, useVideo, useVideoActions } from '@/lib/queries';
import { uploadFiles } from '@/lib/uploads';
import { usePhone } from '@/lib/usePhone';
import { cn } from '@/lib/utils';
import { CLIPS_SLUG } from '@/pages/ClipsPage';

export function VideoPage() {
  const { videoId = '' } = useParams();
  const q = useVideo(videoId);
  if (q.isPending)
    return (
      <div className="grid h-full place-items-center">
        <Spinner />
      </div>
    );
  if (!q.data) return <div className="grid h-full place-items-center text-sm text-muted-foreground">This video isn’t here any more.</div>;
  return <Studio key={videoId} detail={q.data} />;
}

function Studio({ detail }: { detail: VideoDetail }) {
  const latest = detail.versions.at(-1)?.n ?? 0;
  const player = useMemo(() => createPlayer(detail.video.status === 'ready' || detail.video.status === 'posted' ? (detail.video.approvedN ?? latest) : latest), []); // eslint-disable-line react-hooks/exhaustive-deps
  // A new version shows itself.
  const seen = useRef(latest);
  useEffect(() => {
    if (latest > seen.current) player.set({ ver: latest, compare: false, t: 0, slide: 0 });
    seen.current = latest;
  }, [latest, player]);
  return (
    <PlayerCtx.Provider value={player}>
      <StudioBody detail={detail} />
    </PlayerCtx.Provider>
  );
}

function StudioBody({ detail }: { detail: VideoDetail }) {
  const v = detail.video;
  const phone = usePhone();
  const navigate = useNavigate();
  const p = usePlayer();
  const act = useVideoActions(v.id);
  const pages = usePages();
  const page = pages.data?.find((b) => b.id === v.pageId);
  const home = page?.slug === CLIPS_SLUG ? '/clips' : `/p/${v.pageId}`;
  const [sheet, setSheet] = useState<'script' | 'files' | 'claude' | 'notes' | null>(null);
  const [post, setPost] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const ver = usePS((s) => s.ver);
  const compare = usePS((s) => s.compare);
  const version = shownVersion(detail.versions, ver, false);
  const open = detail.notes.filter((n) => n.status === 'open').length;

  // Opening it counts as watched, and so does a new version arriving while it's open.
  const latestId = v.latest?.id;
  useEffect(() => {
    if (v.unseen) act.seen.mutate();
  }, [latestId]); // eslint-disable-line react-hooks/exhaustive-deps

  const attach = async () => {
    if (isNative) {
      const n = await pickToVideo(v);
      if (n) toast(`${n} file${n > 1 ? 's' : ''} uploading`);
    } else fileInput.current?.click();
  };
  // The version to post: its caption to copy, the file to download, Mark as posted. I post it myself.
  const download = () => {
    if (version) setPost(true);
  };
  const flip = () => {
    const i = detail.versions.findIndex((x) => x.n === ver);
    if (i < 1) return toast('No earlier version to compare with');
    p.set({ compare: !p.get().compare });
  };
  const focusNote = () => {
    if (phone) {
      p.pause();
      setSheet('notes');
    } else p.focusDock();
  };

  // Keys: Space/K play, J/L 5 s, arrows a frame (Shift: a second), C note, F fix, D download, V compare.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t.closest('input, textarea, [contenteditable="true"], [data-terminal], [role="dialog"]')) return;
      const k = e.key.toLowerCase();
      if (k === ' ' || k === 'k') p.toggle();
      else if (k === 'arrowleft' || k === 'arrowright') {
        if (version?.kind === 'carousel') p.set({ slide: Math.max(0, Math.min(version.slides - 1, p.get().slide + (k === 'arrowright' ? 1 : -1))) });
        else p.step((k === 'arrowright' ? 1 : -1) * (e.shiftKey ? 30 : 1));
      } else if (k === 'j' || k === 'l') p.seek(p.get().t + (k === 'l' ? 5 : -5));
      else if (k === 'c') focusNote();
      else if (k === 'f') open ? act.fix.mutate() : toast('No open notes');
      else if (k === 'd') download();
      else if (k === 'v') flip();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const drop = {
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: (e: React.DragEvent) => e.currentTarget === e.target && setDragging(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const files = [...e.dataTransfer.files];
      if (files.length) uploadFiles(v.id, files);
    },
  };

  const hidden = <input ref={fileInput} type="file" multiple hidden accept="video/*,audio/*,image/*" onChange={(e) => (e.currentTarget.files?.length ? uploadFiles(v.id, [...e.currentTarget.files]) : undefined)} />;
  const terminal = <TerminalTab detail={detail} />;
  const extras = (cls?: string) => (
    <>
      <Button size="sm" variant="ghost" className={cls} onClick={() => setSheet('script')}>
        <FileText /> Script
      </Button>
      <Button size="sm" variant="ghost" className={cls} onClick={() => setSheet('files')}>
        <FolderOpen /> Files{detail.inputs.length > 0 && <span className="text-xs opacity-60">{detail.inputs.length}</span>}
      </Button>
    </>
  );
  const sheets = (
    <>
      <Sheet open={sheet === 'script' || sheet === 'files'} onOpenChange={(o) => !o && setSheet(null)}>
        <SheetContent side={phone ? 'bottom' : 'right'} className={cn('flex flex-col gap-3 p-4', phone ? 'rounded-t-2xl data-[side=bottom]:h-[85%]' : 'sm:max-w-lg')} aria-describedby={undefined}>
          <SheetTitle>{sheet === 'files' ? 'Files' : 'Script'}</SheetTitle>
          <div className="min-h-0 flex-1 overflow-y-auto">{sheet === 'files' ? <FilesTab detail={detail} onAttach={() => void attach()} /> : <ScriptTab videoId={v.id} />}</div>
        </SheetContent>
      </Sheet>
      <PostSheet detail={detail} version={version} open={post} onOpenChange={setPost} />
    </>
  );

  if (phone) {
    const top = (light: boolean) => (
      <div className={cn('pt-safe flex items-center gap-1 px-2', light && 'absolute inset-x-0 top-0 z-10 bg-gradient-to-b from-black/80 to-transparent pb-6 text-white')}>
        <Button size="icon" variant="ghost" className={cn(light && 'text-white')} onClick={() => navigate(home)} aria-label="Back">
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1 truncate py-2 text-sm font-medium">{v.title}</div>
        {compare && <span className="rounded bg-you px-1.5 font-mono text-xs text-black">compare</span>}
        {extras(cn('px-2', light && 'text-white'))}
      </div>
    );
    // Nothing to watch yet: Claude Code is the screen.
    if (!version)
      return (
        <div className="flex h-full flex-col bg-background" {...drop}>
          {hidden}
          {top(false)}
          <BeforeBar detail={detail} onGo={() => act.go.mutate()} />
          <div className="pb-safe flex min-h-0 flex-1 flex-col p-2">{terminal}</div>
          {sheets}
        </div>
      );
    return (
      <div className="relative h-full overflow-hidden bg-black" {...drop}>
        {hidden}
        <div className="absolute inset-0">
          <Stage detail={detail} onGo={() => act.go.mutate()} fill />
        </div>
        {top(true)}
        <div className="absolute right-2 bottom-20 z-10 flex flex-col items-center gap-4">
          <Side icon={PenLine} label="Note" onClick={focusNote} badge={open || undefined} />
          <Side icon={SquareTerminal} label="Claude" onClick={() => setSheet('claude')} busy={v.status === 'making'} />
          {detail.versions.length > 1 && <Side icon={Layers} label={`v${ver}`} onClick={() => p.set({ ver: detail.versions[(detail.versions.findIndex((x) => x.n === ver) + 1) % detail.versions.length]!.n, compare: false })} />}
          <Side icon={Download} label={v.status === 'posted' ? 'Posted' : 'Download'} onClick={download} />
        </div>
        <div className="pb-safe absolute inset-x-3 bottom-3 z-10 mr-14">
          <Timeline version={version} notes={detail.notes} compact />
        </div>
        <Sheet open={sheet === 'claude' || sheet === 'notes'} onOpenChange={(o) => !o && setSheet(null)}>
          <SheetContent side="bottom" className={cn('flex flex-col gap-0 rounded-t-2xl p-0', sheet === 'claude' ? 'data-[side=bottom]:h-[85%]' : '')} aria-describedby={undefined}>
            <SheetTitle className="sr-only">{sheet === 'claude' ? 'Claude Code' : 'Notes'}</SheetTitle>
            <div className="mx-auto mt-2 mb-1 h-1 w-10 rounded-full bg-muted" />
            {sheet === 'claude' && <div className="flex min-h-0 flex-1 flex-col p-2">{terminal}</div>}
            <div className="pb-safe">
              <Dock detail={detail} />
            </div>
          </SheetContent>
        </Sheet>
        {sheets}
      </div>
    );
  }

  return (
    <div className="relative grid h-full grid-cols-[minmax(0,1fr)_minmax(380px,46%)] grid-rows-[auto_minmax(0,1fr)]" {...drop}>
      {hidden}
      <header className="col-span-2 flex min-w-0 items-center gap-2 border-b px-3 py-2">
        <Button size="icon" variant="ghost" onClick={() => navigate(home)} aria-label="Back">
          <ArrowLeft />
        </Button>
        <span className="size-2 shrink-0 rounded-full" style={{ background: page?.color }} />
        <span className="shrink-0 text-sm text-muted-foreground">{page?.name}</span>
        <span className="text-muted-foreground">/</span>
        <Title value={v.title} onSave={(title) => act.update.mutate({ title })} />
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {detail.versions.length > 0 && (
            <div className="mr-1 flex rounded-lg border p-0.5" role="group" aria-label="Versions">
              {detail.versions.map((x) => (
                <button key={x.id} type="button" onClick={() => p.set({ ver: x.n, compare: false })} className={cn('rounded-md px-2 py-0.5 font-mono text-xs', x.n === ver ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground')}>
                  v{x.n}
                </button>
              ))}
            </div>
          )}
          {extras()}
          {version && (
            <Button size="sm" variant={v.status === 'posted' ? 'outline' : 'default'} onClick={download}>
              <Download /> {v.status === 'posted' ? 'Posted' : 'Download'} <Kbd className="ml-0.5">D</Kbd>
            </Button>
          )}
          {confirmDelete ? (
            <Button size="sm" variant="destructive" onClick={() => act.remove.mutate(undefined, { onSuccess: () => navigate(home) })}>
              Delete it and its folder
            </Button>
          ) : (
            <Button size="icon" variant="ghost" aria-label="Delete this video" onClick={() => setConfirmDelete(true)} onBlur={() => setTimeout(() => setConfirmDelete(false), 200)}>
              <Trash2 className="size-4" />
            </Button>
          )}
        </div>
      </header>
      <section className="flex min-h-0 min-w-0 flex-col gap-3 p-4">
        <div className="min-h-0 flex-1">
          <Stage detail={detail} onGo={() => act.go.mutate()} />
        </div>
        {version && version.kind === 'video' && <Transport onCompare={flip} onNote={focusNote} canCompare={detail.versions.length > 1} />}
        <Timeline version={version} notes={detail.notes} />
      </section>
      <aside className="flex min-h-0 flex-col border-l">
        <div className="flex min-h-0 flex-1 flex-col p-3 pb-0">{terminal}</div>
        <Dock detail={detail} />
      </aside>
      {dragging && <div className="pointer-events-none absolute inset-0 z-30 grid place-items-center rounded-lg border-2 border-dashed border-you bg-background/70 text-sm">Drop to add to this video</div>}
      {sheets}
    </div>
  );
}

function Transport({ onCompare, onNote, canCompare }: { onCompare: () => void; onNote: () => void; canCompare: boolean }) {
  const p = usePlayer();
  const t = usePS((s) => s.t);
  const d = usePS((s) => s.duration);
  const playing = usePS((s) => s.playing);
  const compare = usePS((s) => s.compare);
  return (
    <div className="flex items-center gap-2">
      <Button size="sm" variant="ghost" onClick={() => p.toggle()} className="w-16 justify-start">
        {playing ? 'Pause' : 'Play'}
      </Button>
      <span className="font-mono text-xs text-muted-foreground tabular-nums">
        <span className="text-foreground">{tc(t)}</span> / {tc(d)}
      </span>
      <span className="ml-auto" />
      {canCompare && (
        <Button size="sm" variant={compare ? 'secondary' : 'ghost'} onClick={onCompare}>
          <Columns2 /> Compare <Kbd>V</Kbd>
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={onNote}>
        <PenLine /> Note <Kbd>C</Kbd>
      </Button>
    </div>
  );
}

function Title({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  return (
    <span
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      className="min-w-0 truncate rounded px-1 text-sm font-semibold outline-none focus:bg-secondary"
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const next = e.currentTarget.textContent?.trim();
        if (next && next !== value) onSave(next);
        else e.currentTarget.textContent = value;
      }}
    >
      {value}
    </span>
  );
}

function Side({ icon: Icon, label, onClick, badge, busy }: { icon: typeof Check; label: string; onClick: () => void; badge?: number; busy?: boolean }) {
  return (
    <button type="button" onClick={onClick} className="flex flex-col items-center gap-1 text-[11px] text-white [text-shadow:0_1px_6px_#000]">
      <span className="relative grid size-11 place-items-center rounded-full bg-black/55 backdrop-blur">
        <Icon className="size-5" />
        {badge && <span className="absolute -top-0.5 -right-0.5 grid size-4 place-items-center rounded-full bg-you text-[10px] font-semibold text-black">{badge}</span>}
        {busy && <span className="absolute -top-0.5 -right-0.5 size-3 animate-pulse rounded-full bg-foreground" />}
      </span>
      {label}
    </button>
  );
}
