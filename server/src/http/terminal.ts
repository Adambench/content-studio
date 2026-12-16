// The video's Claude Code (engine/session.ts) in the browser, behind the app's own sign-in, over a WebSocket.
// Messages from the page are keystrokes, except "\u0000" + JSON ({"cols","rows"}) for a resize.

import websocket from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';
import { attach } from '../engine/session.ts';
import { errorText } from '../lib/util.ts';

const size = (v: unknown, fallback: number, max: number) => Math.max(10, Math.min(max, Number(v) || fallback));

export async function registerTerminal(app: FastifyInstance) {
  await app.register(websocket);
  app.get<{ Querystring: { videoId?: string; cols?: string; rows?: string } }>('/api/terminal', { websocket: true }, (socket, req) => {
    const q = req.query;
    let t: ReturnType<typeof attach>;
    try {
      t = attach(q.videoId ?? '', size(q.cols, 100, 400), size(q.rows, 30, 200), (d) => socket.send(d), () => socket.close());
    } catch (err) {
      socket.send(`\r\n${errorText(err)}\r\n`);
      socket.close();
      return;
    }
    socket.on('message', (raw: Buffer) => {
      const msg = raw.toString();
      if (msg.startsWith('\u0000')) {
        try {
          const r = JSON.parse(msg.slice(1)) as { cols?: number; rows?: number };
          t.resize(size(r.cols, 100, 400), size(r.rows, 30, 200));
        } catch {
          // A broken resize is ignored.
        }
        return;
      }
      t.write(msg);
    });
    socket.on('close', () => t.detach());
  });
}
