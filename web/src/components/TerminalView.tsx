// Claude Code on ai-server in the page (xterm.js over the app's WebSocket), in a video's folder.

import '@xterm/xterm/css/xterm.css';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import { useEffect, useRef } from 'react';
import { wsUrl } from '@/lib/api';
import { cn } from '@/lib/utils';

/** When the session ends (Claude Code quit), a key starts it again. */
export function TerminalView({ path, className, focus }: { path: string; className?: string; focus?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const term = new Terminal({
      fontFamily: '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: 13,
      cursorBlink: true,
      allowProposedApi: false,
      theme: { background: '#0a0a0c', foreground: '#e4e4e7', cursor: '#e4e4e7', selectionBackground: '#3f3f46' },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    fit.fit();
    let ws: WebSocket;
    let gone = false;
    let ended = false;
    const connect = () => {
      ended = false;
      ws = new WebSocket(wsUrl(`${path}${path.includes('?') ? '&' : '?'}cols=${term.cols}&rows=${term.rows}`));
      ws.onmessage = (e) => term.write(typeof e.data === 'string' ? e.data : '');
      ws.onclose = () => {
        if (gone) return;
        ended = true;
        term.write('\r\n\x1b[90mClaude Code stopped. Press a key to start it again.\x1b[0m\r\n');
      };
    };
    connect();
    const input = term.onData((d) => {
      if (ended) {
        term.reset();
        connect();
      } else if (ws.readyState === WebSocket.OPEN) ws.send(d);
    });
    const resize = () => {
      fit.fit();
      if (ws.readyState === WebSocket.OPEN) ws.send(`\u0000${JSON.stringify({ cols: term.cols, rows: term.rows })}`);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    if (focus) term.focus();
    return () => {
      gone = true;
      ro.disconnect();
      input.dispose();
      ws.close();
      term.dispose();
    };
  }, [path, focus]);
  // xterm fits the inner box: padding on it would push the last row out of sight.
  return (
    <div className={cn('flex overflow-hidden rounded-xl border bg-[#0a0a0c] p-2', className)} data-terminal>
      <div ref={box} className="min-h-0 min-w-0 flex-1" />
    </div>
  );
}
