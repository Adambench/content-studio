// A page: its name, and everything of it under tabs: videos, board, calendar, series, brain. On the phone, which page
// is picked above them.

import { Settings2 } from 'lucide-react';
import { useEffect } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import type { Video } from '@shared/types';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import { rememberPage, usePlanPage } from '@/lib/plan';
import { usePages } from '@/lib/queries';
import { usePhone } from '@/lib/usePhone';
import { cn } from '@/lib/utils';

const TABS = [
  ['', 'Videos'],
  ['board', 'Board'],
  ['calendar', 'Calendar'],
  ['series', 'Series'],
  ['brain', 'Knowledge'],
] as const;

export function PageLayout() {
  const { pageId } = useParams();
  const pages = usePages();
  const page = usePlanPage();
  const phone = usePhone();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const tab = pathname.split('/')[3] ?? '';

  useEffect(() => {
    if (pageId) rememberPage(pageId);
  }, [pageId]);

  if (pages.isPending) return <Spinner className="mx-auto mt-10" />;
  if (!page) return <Navigate to="/" replace />;

  const setup = async () => navigate(`/v/${page.setupId ?? (await api<Video>(`/api/pages/${page.id}/setup`, { body: {} })).id}`);

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-col gap-2 border-b px-4 pt-3 md:py-3 md:px-6">
        {phone && (
          <nav aria-label="Pages" className="-mx-4 flex gap-1.5 overflow-x-auto px-4">
            {(pages.data ?? []).map((p) => (
              <Link key={p.id} to={`/p/${p.id}/${tab}`} replace aria-current={p.id === page.id ? 'page' : undefined} className={cn('flex shrink-0 items-center gap-2 rounded-full border px-3 py-1 text-xs', p.id === page.id ? 'border-foreground/60 text-foreground' : 'text-muted-foreground')}>
                <span className="size-2 rounded-full" style={{ background: p.color }} />
                {p.name}
              </Link>
            ))}
          </nav>
        )}
        <div className="flex items-center gap-2">
          <span className="size-2.5 shrink-0 rounded-full" style={{ background: page.color }} />
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">{page.name}</h1>
          <Button size="sm" variant="ghost" className="text-muted-foreground" onClick={() => void setup().catch((err: Error) => toast.error(err.message))}>
            <Settings2 /> Setup
          </Button>
        </div>
        <nav aria-label={page.name} className="flex justify-between border-b-0 text-sm md:hidden">
          {TABS.map(([to, label]) => (
            <NavLink key={to} to={`/p/${page.id}${to ? `/${to}` : ''}`} end={!to} replace={phone} className={({ isActive }) => cn('-mb-px border-b-2 pb-2', isActive ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>
              {label}
            </NavLink>
          ))}
        </nav>
      </header>
      {/* Keyed by page: a month picked or a text half typed never carries over to another one. */}
      <div key={page.id} className="min-h-0 flex-1">
        <Outlet />
      </div>
    </div>
  );
}
