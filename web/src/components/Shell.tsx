// The frame around every screen: Lecture clips and each page's Videos on the left (laptop) or as tabs at the bottom
// (phone, hidden while a video fills the screen), and footage shared from the phone's gallery.

import { Clapperboard, Film, Server } from 'lucide-react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { usePages, useSystem, useVideos } from '@/lib/queries';
import { usePhone } from '@/lib/usePhone';
import { cn } from '@/lib/utils';
import { CLIPS_SLUG } from '@/pages/ClipsPage';
import { ShareSheet } from './ShareSheet';
import { videoPages } from './WhichVideo';

export function Shell() {
  const phone = usePhone();
  const location = useLocation();
  const inVideo = location.pathname.startsWith('/v/');
  return (
    <div className={cn('h-full', phone ? 'flex flex-col' : 'grid grid-cols-[220px_minmax(0,1fr)]')}>
      {!phone && <Sidebar />}
      {/* The Android app draws under the status bar; the video page pads for it itself. */}
      <main className={cn('min-h-0 min-w-0 flex-1', phone && !inVideo && 'pt-safe')}>
        <Outlet />
      </main>
      {phone && !inVideo && <TabBar />}
      <ShareSheet />
    </div>
  );
}

/** Videos that wait for me: Claude asked something, or a new version came. */
function useWaiting() {
  const videos = useVideos();
  const pages = usePages();
  const clips = pages.data?.find((p) => p.slug === CLIPS_SLUG)?.id;
  const waiting = (pageId?: string) => (videos.data ?? []).filter((v) => v.status !== 'making' && v.status !== 'posted' && v.kind !== 'page' && v.unseen && (pageId ? v.pageId === pageId : v.pageId !== clips)).length;
  return { waiting, clips };
}

function Sidebar() {
  const pages = usePages();
  const system = useSystem();
  const { waiting, clips } = useWaiting();
  const five = system.data?.usage?.fiveHour?.utilization;
  return (
    <aside className="flex min-h-0 flex-col gap-0.5 overflow-y-auto border-r bg-sidebar p-2.5">
      <div className="flex items-center gap-2 px-2 pt-1 pb-4 text-sm font-semibold">
        <span className="size-5 rounded-md bg-[conic-gradient(from_210deg,#e6b450,#ef7a3c,#9b8cf0,#7fb8a4,#e6b450)]" />
        Studio
      </div>
      <Place to="/clips" icon={Clapperboard} label="Lecture clips" count={clips ? waiting(clips) : 0} />
      <div className="px-2.5 pt-4 pb-1 text-[11px] tracking-wider text-muted-foreground uppercase">Videos</div>
      {videoPages(pages.data).map((p) => (
        <NavLink key={p.id} to={`/p/${p.id}`} className={({ isActive }) => cn('flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-foreground', isActive && 'bg-sidebar-accent text-foreground')}>
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          <span className="min-w-0 flex-1 truncate">{p.name}</span>
          {waiting(p.id) > 0 && <span className="font-mono text-xs text-you">{waiting(p.id)}</span>}
        </NavLink>
      ))}
      <div className="mt-auto flex flex-col gap-0.5 border-t pt-2">
        <Place to="/server" icon={Server} label="Server" />
        <div className="flex items-center gap-2 px-2.5 pt-2 text-xs text-muted-foreground">
          <span className={cn('size-1.5 rounded-full', system.data?.claude.loggedIn ? 'bg-emerald-500' : system.isError ? 'bg-destructive' : 'bg-muted-foreground')} />
          {system.isError ? 'ai-server can’t be reached' : system.data?.claude.loggedIn ? 'Claude ready' : 'Claude isn’t logged in'}
          {five != null && five >= 0.8 && <span className="ml-auto text-destructive">{Math.round(five * 100)} %</span>}
        </div>
      </div>
    </aside>
  );
}

function Place({ to, icon: Icon, label, count }: { to: string; icon: typeof Server; label: string; count?: number }) {
  return (
    <NavLink to={to} className={({ isActive }) => cn('flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-foreground', isActive && 'bg-sidebar-accent text-foreground')}>
      <Icon className="size-4" /> <span className="flex-1">{label}</span>
      {!!count && <span className="font-mono text-xs text-you">{count}</span>}
    </NavLink>
  );
}

/** The phone: Lecture clips, each page's Videos, Server. */
function TabBar() {
  const pages = videoPages(usePages().data);
  const { waiting, clips } = useWaiting();
  const tab = (to: string, label: string, icon: React.ReactNode, count = 0) => (
    <NavLink key={to} to={to} className={({ isActive }) => cn('relative flex min-w-14 flex-1 flex-col items-center gap-0.5 truncate px-1 text-[11px]', isActive ? 'text-foreground' : 'text-muted-foreground')}>
      {icon}
      <span className="max-w-full truncate">{label}</span>
      {count > 0 && <span className="absolute top-0 right-[calc(50%-18px)] size-1.5 rounded-full bg-you" />}
    </NavLink>
  );
  return (
    <nav className="pb-safe flex items-center justify-around gap-1 border-t bg-sidebar px-2 pt-2">
      {tab('/clips', 'Clips', <Clapperboard className="size-5" />, clips ? waiting(clips) : 0)}
      {pages.map((p) => tab(`/p/${p.id}`, p.name, <Film className="size-5" style={{ color: p.color }} />, waiting(p.id)))}
      {tab('/server', 'Server', <Server className="size-5" />)}
    </nav>
  );
}
