// A page's brain: its lessons, and its brief (the page's CLAUDE.md) read as text, one section a card. A section is
// edited in place; the rest of the file stays as it is.

import { Pencil } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Brain } from '@shared/types';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { usePlanPage } from '@/lib/plan';
import { useBrain, useBrainActions, useUpdatePage } from '@/lib/queries';
import { LessonList } from './BrainPage';

export function PageBrainPage() {
  const page = usePlanPage();
  const brain = useBrain();
  const mine = brain.data?.pages.find((p) => p.pageId === page?.id);
  if (!mine) return <Spinner className="mx-auto mt-10" />;
  return (
    <div className="h-full overflow-y-auto">
      <div className="grid max-w-6xl items-start gap-6 px-4 py-4 md:px-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Brief b={mine} />
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">Lessons</h2>
            <LessonList scope={mine.pageId} lessons={mine.lessons} />
          </section>
          <NameAndColour b={mine} />
        </div>
      </div>
    </div>
  );
}

type PageBrain = Brain['pages'][number];

/** The file cut at its "## " headings; the first part (title and what the file is) isn't shown. */
function sections(text: string) {
  return text.split(/^(?=## )/m).map((part) => {
    const heading = part.startsWith('## ') ? part.slice(3, part.indexOf('\n') < 0 ? undefined : part.indexOf('\n')).trim() : null;
    return { heading, body: heading === null ? part : part.slice(part.indexOf('\n') + 1 || part.length).trim() };
  });
}

export function Brief({ b }: { b: PageBrain }) {
  const act = useBrainActions();
  const [editing, setEditing] = useState<{ heading: string; body: string } | null>(null);
  const parts = sections(b.text);
  const save = () => {
    if (!editing) return;
    const text = parts.map((p) => (p.heading === null ? p.body : `## ${p.heading}\n\n${(p.heading === editing.heading ? editing.body : p.body).trim()}\n\n`)).join('');
    act.writePage.mutate({ pageId: b.pageId, text: `${text.trimEnd()}\n` }, { onSuccess: () => setEditing(null) });
  };
  return (
    <div className="flex flex-col gap-3">
      {parts.map(
        ({ heading, body }) =>
          heading !== null &&
          heading !== 'Lessons' && (
            <section key={heading} className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3">
              <div className="flex items-center gap-2">
                <h2 className="flex-1 text-sm font-semibold">{heading}</h2>
                {editing?.heading !== heading && (
                  <Button size="icon" variant="ghost" className="size-7 text-muted-foreground" aria-label={`Edit ${heading}`} onClick={() => setEditing({ heading, body })}>
                    <Pencil className="size-3.5" />
                  </Button>
                )}
              </div>
              {editing?.heading === heading ? (
                <>
                  <textarea autoFocus value={editing.body} onChange={(e) => setEditing({ heading, body: e.currentTarget.value })} aria-label={heading} className="field-sizing-content min-h-28 resize-none rounded-lg border bg-background p-3 text-base leading-relaxed outline-none focus:border-foreground/25 md:text-sm" />
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                      Cancel
                    </Button>
                    <Button size="sm" onClick={save} disabled={act.writePage.isPending}>
                      Save
                    </Button>
                  </div>
                </>
              ) : (
                <Markdown text={body} />
              )}
            </section>
          ),
      )}
    </div>
  );
}

/** `code` and **bold** inside a line. */
function inline(text: string): ReactNode {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((s, i) =>
    s.startsWith('`') && s.length > 1 ? (
      <code key={i} className="rounded bg-secondary px-1 font-mono text-[0.85em] break-words">
        {s.slice(1, -1)}
      </code>
    ) : s.startsWith('**') ? (
      <strong key={i}>{s.slice(2, -2)}</strong>
    ) : (
      s
    ),
  );
}

/** As much Markdown as a brief uses: paragraphs, "- " lists, "### " subheadings. */
function Markdown({ text }: { text: string }) {
  const blocks: { kind: 'p' | 'li' | 'h'; text: string }[] = [];
  let open = false;
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t) open = false;
    else if (/^#{3,} /.test(t)) {
      blocks.push({ kind: 'h', text: t.replace(/^#+ /, '') });
      open = false;
    } else if (/^([-*]|\d+\.) /.test(t)) {
      blocks.push({ kind: 'li', text: t.replace(/^([-*]|\d+\.) /, '') });
      open = true;
    } else if (open) blocks.at(-1)!.text += ` ${t}`;
    else {
      blocks.push({ kind: 'p', text: t });
      open = true;
    }
  }
  return (
    <div className="flex flex-col gap-2 text-sm leading-relaxed text-foreground/85">
      {blocks.map((b, i) =>
        b.kind === 'h' ? (
          <h3 key={i} className="pt-1 font-semibold text-foreground">
            {inline(b.text)}
          </h3>
        ) : b.kind === 'li' ? (
          <div key={i} className="flex gap-2">
            <span className="text-muted-foreground">•</span>
            <span className="min-w-0">{inline(b.text)}</span>
          </div>
        ) : (
          <p key={i}>{inline(b.text)}</p>
        ),
      )}
    </div>
  );
}

function NameAndColour({ b }: { b: PageBrain }) {
  const update = useUpdatePage();
  return (
    <section className="flex items-center gap-2 rounded-xl border bg-card px-3 py-2">
      <input type="color" value={b.color} onChange={(e) => update.mutate({ id: b.pageId, color: e.currentTarget.value })} aria-label="The page's colour" className="size-6 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0" />
      <input key={b.name} defaultValue={b.name} onBlur={(e) => e.currentTarget.value.trim() && e.currentTarget.value.trim() !== b.name && update.mutate({ id: b.pageId, name: e.currentTarget.value.trim() })} aria-label="Page name" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
    </section>
  );
}
