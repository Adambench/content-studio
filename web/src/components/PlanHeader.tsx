// The top of the board, the calendar and the series: which of the three (phone), and which page.

import { NavLink } from 'react-router';
import type { Page } from '@shared/types';
import { usePhone } from '@/lib/usePhone';
import { cn } from '@/lib/utils';

export function PlanHeader({ pages, page, pick }: { pages: Page[]; page: Page | null; pick: (id: string | null) => void }) {
  const phone = usePhone();
  return (
    <div className="flex flex-col gap-3 px-4 pt-4 pb-3 md:px-6">
      {phone && (
        <nav className="grid grid-cols-3 rounded-lg border p-0.5 text-center text-sm">
          {([['/board', 'Board'], ['/calendar', 'Calendar'], ['/series', 'Series']] as const).map(([to, label]) => (
            <NavLink key={to} to={to} className={({ isActive }) => cn('rounded-md py-1.5', isActive ? 'bg-secondary text-foreground' : 'text-muted-foreground')}>
              {label}
            </NavLink>
          ))}
        </nav>
      )}
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
        {[null, ...pages].map((p) => (
          <button key={p?.id ?? 'all'} type="button" onClick={() => pick(p?.id ?? null)} aria-pressed={page?.id === p?.id} className={cn('flex shrink-0 items-center gap-2 rounded-full border px-3 py-1 text-xs', page?.id === p?.id ? 'border-foreground/60 text-foreground' : 'text-muted-foreground hover:text-foreground')}>
            {p && <span className="size-2 rounded-full" style={{ background: p.color }} />}
            {p?.name ?? 'All pages'}
          </button>
        ))}
      </div>
    </div>
  );
}

/** One line to add something: Enter saves it. With no page picked, it asks for which one. */
export function AddLine({ placeholder, pages, page, onAdd }: { placeholder: string; pages: Page[]; page: Page | null; onAdd: (text: string, pageId: string) => void }) {
  return (
    <form
      className="flex flex-col gap-1.5 rounded-xl border border-dashed p-2 focus-within:border-foreground/30"
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        const text = String(data.get('text') ?? '').trim();
        const pageId = page?.id ?? String(data.get('page') ?? '');
        if (!text || !pageId) return;
        onAdd(text, pageId);
        (form.elements.namedItem('text') as HTMLInputElement).value = '';
      }}
    >
      <input name="text" placeholder={placeholder} aria-label={placeholder} maxLength={120} autoComplete="off" enterKeyHint="done" className="w-full bg-transparent px-1 text-base outline-none placeholder:text-muted-foreground md:text-sm" />
      {!page && (
        <select name="page" aria-label="Page" className="w-full rounded-md bg-secondary px-1.5 py-1 text-xs text-muted-foreground outline-none">
          {pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      )}
    </form>
  );
}
