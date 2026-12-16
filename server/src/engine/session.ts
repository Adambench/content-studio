// Claude Code itself, one session per video, in a terminal on ai-server that stays open while I'm away: the app's
// terminal attaches to it (and sees what it missed), Go and Fix type into it. Its own screen, its own tools, no
// approval prompts, the studio's guard rails as a hook; it tells the app what it did with `cs` (cs save, cs fixed…).

import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pty from '@lydell/node-pty';
import { config } from '../config.ts';
import { findBinary } from '../lib/proc.ts';
import { setBusy } from '../services/busy.ts';
import { writeStudioClaudeMd } from '../services/brain.ts';
import { getVideo, setSession } from '../services/videos.ts';
import { claudeEnv, studioSettings } from './claude.ts';
import { hyperframesEnv } from './render.ts';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const KEEP = 400_000; // what a terminal that attaches later replays
const IDLE = 30 * 60_000; // nobody watching and nothing happening: the process goes (the session stays, resumed next time)

export const APPEND = `You are Claude Code in the Content Studio app on ai-server, in one video's folder (files/ = what the
creator gave, work/ = yours). The creator watches this terminal in the app, beside the video, and pins notes to its
moments. Tell the app what you do with \`cs\` (on PATH; this video unless --video <id>):
- cs save <file.mp4> [--note "what changed"]: a finished, checked render becomes the next version they watch
  (a carousel: cs save a.png b.png …)
- cs fixed <version> <note id…> [--reply "one line"]: their notes, fixed in that version
- cs lesson page|all "<one sentence>": the general rule a note teaches, for every next video
- cs render <project folder> [out.mp4]: a HyperFrames render on the GPU, one at a time (it waits its turn)
- cs title "<a few words>" · cs caption "<the Instagram caption>" · cs video (files, versions, open notes)
The studio's CLAUDE.md files are your standing instructions; the halal rules there have no exceptions. Never post,
approve or publish. Keep what you say short: the creator reads it on a phone too.`;

type Session = {
  term: pty.IPty;
  buf: string;
  sockets: Set<(d: string) => void>;
  closers: Set<() => void>;
  ready: boolean;
  queue: string[];
  lastOut: number;
  lastWork: number;
  idleSince: number;
};

const sessions = new Map<string, Session>();

/** Claude Code's own binary: the one the Agent SDK ships (the app's version), else one on PATH. */
function claudeBinary(): string | null {
  try {
    const pkg = createRequire(import.meta.url).resolve('@anthropic-ai/claude-agent-sdk-linux-x64/package.json');
    const bin = join(dirname(pkg), 'claude');
    if (existsSync(bin)) return bin;
  } catch {
    // Not installed for this platform.
  }
  return findBinary('claude');
}

/** `cs` on the terminal's PATH. */
function csShim(): string {
  const dir = join(config.dataDir, 'bin');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'cs');
  const body = `#!/bin/sh\nexec "${process.execPath}" "${join(REPO, 'cli/cs.ts')}" "$@"\n`;
  if (!existsSync(file) || readFileSync(file, 'utf8') !== body) {
    writeFileSync(file, body);
    chmodSync(file, 0o755);
  }
  return dir;
}

/** A folder Claude Code hasn't seen asks "Do you trust this folder?" first: the studio's folders are mine. */
function trust(cwd: string) {
  const file = join(homedir(), '.claude.json');
  try {
    const d = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { projects?: Record<string, Record<string, unknown>> }) : {};
    d.projects ??= {};
    if (d.projects[cwd]?.hasTrustDialogAccepted) return;
    d.projects[cwd] = { ...d.projects[cwd], hasTrustDialogAccepted: true };
    writeFileSync(`${file}.studio-tmp`, JSON.stringify(d, null, 2));
    renameSync(`${file}.studio-tmp`, file);
  } catch (err) {
    console.error('[session] trust', err);
  }
}

/** The video's earlier session, if Claude Code still has it on disk. */
function onDisk(sessionId: string): boolean {
  const root = join(homedir(), '.claude/projects');
  if (!existsSync(root)) return false;
  return readdirSync(root).some((d) => existsSync(join(root, d, `${sessionId}.jsonl`)));
}

// eslint-disable-next-line no-control-regex
const plain = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07|\x1b[@-Z\\-_]/g, '');

function start(videoId: string, cols = 100, rows = 30): Session {
  const v = getVideo(videoId);
  const bin = claudeBinary();
  if (!bin) throw new Error('Claude Code isn’t installed on this machine');
  const cwd = v.folder;
  mkdirSync(cwd, { recursive: true });
  trust(cwd);
  writeStudioClaudeMd();
  const extra = v.kind === 'page' ? ['--extra', join(dirname(cwd), 'kit')] : [];
  const hook = [process.execPath, join(REPO, 'server/src/engine/guard-hook.ts'), ...extra].map((a) => `'${a.replace(/'/g, `'\\''`)}'`).join(' ');
  const settings = {
    ...studioSettings(),
    skipDangerousModePermissionPrompt: true,
    hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: hook }] }] },
  };
  let session: string[];
  if (v.sessionId && onDisk(v.sessionId)) session = ['--resume', v.sessionId];
  else {
    const id = randomUUID();
    setSession(videoId, id);
    session = ['--session-id', id];
  }
  const args = ['--model', 'opus', '--dangerously-skip-permissions', '--settings', JSON.stringify(settings), '--append-system-prompt', APPEND, '--disallowedTools', 'AskUserQuestion', ...session];
  const env: Record<string, string> = { ...claudeEnv(), ...hyperframesEnv(), TERM: 'xterm-256color', COLORTERM: 'truecolor', CS_VIDEO: videoId, CS_SERVER: `http://127.0.0.1:${process.env.PORT || 8787}` };
  env.PATH = `${csShim()}:${env.PATH ?? '/usr/bin:/bin'}`;
  const term = pty.spawn(bin, args, { name: 'xterm-256color', cols, rows, cwd, env });
  const s: Session = { term, buf: '', sockets: new Set(), closers: new Set(), ready: false, queue: [], lastOut: Date.now(), lastWork: 0, idleSince: Date.now() };
  term.onData((d) => {
    s.buf = (s.buf + d).slice(-KEEP);
    s.lastOut = Date.now();
    if (/esc to interrupt/i.test(plain(d))) {
      s.lastWork = Date.now();
      setBusy(videoId, true);
    }
    for (const send of s.sockets) send(d);
  });
  term.onExit(() => {
    sessions.delete(videoId);
    setBusy(videoId, false);
    for (const close of s.closers) close();
  });
  sessions.set(videoId, s);
  return s;
}

/** Once Claude Code has drawn its screen and gone quiet, what was typed before that goes in. */
function tick() {
  const t = Date.now();
  for (const [videoId, s] of sessions) {
    if (!s.ready && t - s.lastOut > 1500) {
      s.ready = true;
      for (const text of s.queue.splice(0)) paste(s, text);
    }
    if (s.lastWork && t - s.lastWork > 4000) {
      s.lastWork = 0;
      setBusy(videoId, false);
    }
    if (s.sockets.size || s.lastWork) s.idleSince = t;
    else if (t - s.idleSince > IDLE) s.term.kill();
  }
}
setInterval(tick, 500).unref();

function paste(s: Session, text: string) {
  // A bracketed paste keeps the lines together; Enter after it sends them.
  s.term.write(`\x1b[200~${text}\x1b[201~`);
  setTimeout(() => s.term.write('\r'), 300);
}

/** A message to the video's Claude Code, as if I'd typed it there (it queues behind what it's doing). */
/** In tests (CS_NO_TERMINAL) nothing is started: what would be typed is kept here. */
export const typedInTests: { videoId: string; text: string }[] = [];

export function typeInto(videoId: string, text: string) {
  if (process.env.CS_NO_TERMINAL) {
    typedInTests.push({ videoId, text });
    setBusy(videoId, true);
    return;
  }
  const s = sessions.get(videoId) ?? start(videoId);
  if (s.ready) paste(s, text);
  else s.queue.push(text);
  s.lastWork = Date.now();
  setBusy(videoId, true);
}

export const isRunning = (videoId: string) => sessions.has(videoId);

/** The app's terminal: what happened so far, then live. Closing it leaves Claude Code running. */
export function attach(videoId: string, cols: number, rows: number, send: (d: string) => void, close: () => void) {
  const s = sessions.get(videoId) ?? start(videoId, cols, rows);
  if (s.buf) send(s.buf);
  s.sockets.add(send);
  s.closers.add(close);
  s.term.resize(cols, rows);
  return {
    write: (d: string) => s.term.write(d),
    resize: (c: number, r: number) => s.term.resize(c, r),
    detach: () => {
      s.sockets.delete(send);
      s.closers.delete(close);
    },
  };
}

/** Stop: Escape, as in the terminal (Claude Code stops what it's doing and waits). */
export function interrupt(videoId: string) {
  sessions.get(videoId)?.term.write('\x1b');
  setBusy(videoId, false);
}

/** A deleted video's Claude Code goes with it. */
export function endSession(videoId: string) {
  sessions.get(videoId)?.term.kill();
}
