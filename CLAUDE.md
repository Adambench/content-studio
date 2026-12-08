# CLAUDE.md

Content Studio, the new app (branch `next` since 2026-11-23; it replaces `main` once a daily episode comes out of
it). Rebuilt 2026-11-24 (N1): an **inbox** and a **studio per video**. I say what I want (or drop takes); Claude Code
works in the video's own folder on ai-server and saves versions; I leave notes pinned to moments, **Fix**, **Approve**,
post. Every note teaches a lesson. A **page** is one Instagram account (called a brand until 2026-11-24): I give what
I have (info, samples, a kit, links) and Claude sets it up with me in the page's own studio (`setup/`, a video row of
kind `page`): name, voice, look (`kit/`), formats, first ideas, written into the page's CLAUDE.md for every video.
**The only app** since 2026-12-03 (my call): `main`'s desktop app is turned off and its data deleted (ideas and scripts
are here). Before Claude starts, a video is a **card** (`videos.plan`: Idea ·
Writing · Ready to film) on the **Board**, with a day on the **Calendar** and a place in a **Series**; Claude starting ends
the plan.
PLAN.md has the decisions (*The app*), parts, targets and phases; read only the section you need.

## Where things run

- **ai-server** (the GTX 1070 PC, Linux Mint, `bouyaka@ai-server`, on 24/7): the app (Node 24 on 127.0.0.1:8787,
  systemd user service `content-studio`), the studio (`~/studio/<page>/<video>/`: files/, work/, renders/,
  project.md, script.md; each page also has `kit/` and `setup/`; `~/studio/CLAUDE.md` is written by the app,
  `lessons.md` and `<page>/CLAUDE.md` are the brain), the app's data (`~/.local/share/studio`: SQLite, uploads, tools, HyperFrames' private cache), and Claude (the
  Agent SDK's own Claude Code binary on my Pro login: a `claude setup-token` token in
  `~/.config/content-studio/keys.env`). Skills: the repo's `.claude/skills`, linked into `~/.claude/skills` on
  deploy. At https://ai-server.tail1e2ac8.ts.net:8443, on the tailnet and (Funnel, since 2026-11-26) the internet, for
  the phone, which can't run Tailscale. Port 443 there is Open WebUI's (Docker, with its own Funnel): never touch it.
- **Laptop**: Claude Code (dev) and the app in Chrome. `cs` talks to ai-server; `npm run deploy` ships code.
- **Phone**: the Android app, a thin shell that loads the live app from ai-server (`mobile/`): gallery share →
  a video ("Add & make"), background uploads, saving to the gallery.

**Never render on the laptop** (my rule, 2026-12-03): renders, sample and test videos and `npm test` (it makes small
videos) run on ai-server, which has the GPU. The one exception: my own export from Kdenlive. Code that isn't deployed yet: `rsync` the repo (without `node_modules`,
`.git`, `web`, `mobile`) to `ai-server:/tmp/cs-try`, link `~/content-studio`'s `node_modules` and
`server/node_modules` into it, and run there. Never in the live checkout.

## Layout

- `server/` — Fastify + `node:sqlite`, run straight from TypeScript by Node's type stripping (no build): erasable
  syntax only (no enums, namespaces or parameter properties), relative imports end in `.ts`, `import type` for types.
  `db/` (SQL migrations, applied in name order), `services/` (pages, series, videos = folders, thread, notes, inputs and
  resumable uploads, versions, runs = what starts Claude, brain = the CLAUDE.md/lessons files, devices), `jobs/`
  (queue, runner with lanes: Claude runs one per video, GPU turns in `engine/gpu.ts`), `engine/` (`agent.ts` =
  Claude Code per video, `guard.ts` = its guard rails, `tools.ts` = the studio's MCP tools, `claude.ts` = login,
  usage, one-off answers, `render.ts` + `render-child.ts` = HyperFrames, `media.ts`), `http/` (`app.ts` auth,
  `routes.ts`, `terminal.ts` = Claude Code in the browser, a video's Terminal tab, over a WebSocket), `islamic/`
  (Gentle Return: the Qur'an copy `quran.ts`, the graded hadith copy `hadith.ts`, a script's quotes checked word for
  word `script.ts`, the week's file `week.ts`, and the video from my voice: `voice-video.ts` = the `voice` job,
  `takes.ts` = the last full take of each line, lecture clips `lecture.ts` + `clip.ts` + `clip-text.ts` (the pure parts), `room-noise.ts`, `picture.ts` + `assets/looks/` = the drawing, one file
  per look plus `common.js` and `words.js` (the words over a picture), `scenery.ts` = the places behind the words, `kdenlive.ts` = the parts of a Kdenlive project).
- `web/` — React 19 + Vite + Tailwind 4 + shadcn (`components/ui` is generated: compose, don't edit). Inbox; each
  page under `/p/:pageId` as a sidebar dropdown (`PageTree` in `Shell.tsx`, open state kept): Videos, Board, Calendar, Series (`lib/plan.ts`), Knowledge; a page's setup is a plain conversation (no player)
  (its lessons and its CLAUDE.md as sections, `PageBrainPage`) — nothing planned is shown for all pages at once; video
  page (`components/video/`: Stage, Timeline, Thread, Dock, Tabs, PostSheet, `player.ts` store), Server,
  the studio-wide Brain (lessons for every page, halal, market,
  skills), Ctrl K palette, share sheet. `usePhone()` for the phone layout.
- `cli/cs.ts` — the app from the terminal.
- `shared/` — types for every side (`types.ts`), plain data only.
- `mobile/` — Capacitor 8 Android shell (`server.url` = ai-server; `shell/` = the offline page): `StudioPlugin`
  (share inbox, background resumable uploads, downloads).
- `scripts/` — `setup-server.sh` (ai-server), `deploy.sh` (also links the skills, keeps skill edits Claude made on
  ai-server in `~/studio/skill-changes/`).

## Rules that matter

- **Halal**: nothing made contains music or instruments, ever (SFX fine; voice-only sound fine; a vocal nasheed only
  by my choice); music in any footage is removed; no women on camera; nothing haram; religion cited, no rulings,
  nothing tied to another religion; Gentle Return never shows my face. Seeded as locked rules (`services/rules.ts`).
- **No Anthropic API key, ever**: Claude runs through `@anthropic-ai/claude-agent-sdk` on the Pro login
  (`engine/claude.ts` drops `ANTHROPIC_API_KEY`). Every call names its task and is counted (`claude_calls`). Opus for
  creative choices and reviews. Background work waits while 5-hour usage ≥ 80 % or the week's ≥ 90 % (`waitForUsage`); pages set up in
  bulk (`cs setup … --later`) run one at a time, and Go (or any message) starts a held one now. What I press and wait
  on never waits (`now: true`).
- **Gentle Return's videos are made without Claude**: a voice recording landing on a card that has a script (or Go, or
  `cs gr make`) starts the `voice` job on ai-server: Whisper, my retakes cut, the voice cleaned, the picture drawn,
  a version saved. Ink on paper; with `Look: paper` in the notes a cut paper land that shows what the words name
  (`assets/looks/paper.js`: paint each sheet once, shadows per frame are far too slow; things only); with
  `Look: pattern` gold star patterns that draw themselves (`assets/looks/pattern.js`: only 8, 12, 16 or 24 points,
  never five or six pointed stars or cross shapes); or with
  `Look: scenery` my words over real places (the page's
  `kit/scenery/`: public domain or CC0 clips, nobody in them; a clip's name is what it shows). Every clip is given the
  same grade once (a copy in `.graded/g1/` beside it, made when it's added and when the server starts; bump `GRADE` in
  `scenery.ts` to redo them; `format=gbrp` needs `EXACT` around it or the last columns come out black). Places fade
  into each other, centred where the cut would be, so timings never move (the app: `xfade`; Kdenlive: its own mixes),
  and a warm light passes over each change (the app's render only, not the Kdenlive project). A scenery video can be
  finished in Kdenlive on the laptop (`cs gr kdenlive <video>`; never write over a project), and `--send` brings the
  export back as a version. The words on screen are the script's. Claude writes its scripts (`cs gr`), quoting every ayah and
  hadith from the copies (never from memory; hadith only ṣaḥīḥ or ḥasan); one changed word and the quote is refused.
  Approve waits for each source ticked `- [x]` in the script's notes. Carousels there, and Fix, still go to Claude.
- **Gentle Return = clips of lectures** (my pivot, 2026-12-06; the voice videos above still work). A YouTube link
  (in the Inbox box with Gentle Return picked, or `cs gr lecture <link>`) starts the `lecture` job
  (`islamic/lecture.ts`): yt-dlp, Whisper large-v3-turbo with a punctuated hint (without it there are no full stops),
  one Claude call that picks moments as sentence numbers, a card per moment (script = the speaker's words; notes =
  speaker, channel, link, `Cut:`, `Look: footage|scenery`, ayat, sources to tick). I read it, then **Make it** (the
  `clip` job, `islamic/clip.ts`) or delete it: nothing renders before that. The clip: cut at sentence ends; Demucs
  keeps only the voice (never rendered with the sound as it is); footage framed upright on the speaker (one Claude
  look at the frames first: a woman or an instrument → scenery); captions, speaker, channel, "watch the full lecture".
  Arabic is captioned only from the Qur'an copy, never as heard. A hadith the speaker tells goes in Sources, with a
  number only when that hadith's words match. Credit every lecture; if its licence doesn't allow clips, the card says
  so and I ask the channel.
- **Claude never approves or publishes**: Approve is my click; there is no publishing code.
- **Claude Code per video**: full shell, no approval prompts (my yes, 2026-11-24) inside `engine/guard.ts`: never
  sudo, Docker, Ollama, Open WebUI, systemd or the network; deletes only inside the video's folder (or /tmp, the
  engine's tools, caches); no keys; never posts. Change the rails only with my say.
- **Few tokens per video** (PLAN.md *T1*): a run gets only the tools and skill descriptions it needs
  (`studioSettings()`, `TOOLS` in `engine/agent.ts`), resumes its session only within 55 min and under 60 k context
  (else a new one from project.md), and every run's cost is in `cs runs`. Mechanical work (transcripts, checks,
  building) belongs to the server's code and tools, not to Claude's turns; Claude gets short digests and small sheets.
- **Every comment I leave is a lesson**: fixing it also records the general rule (rules, source `lesson`); when the
  pipeline caused it, change that code too so no later video repeats it (a video's Claude queues it in
  `~/studio/pipeline-todo.md`, `cs todo`; the laptop session makes it).
- **Modular**: recipes are defaults, not limits; any page can use any recipe or mix them; a card's Notes steer it.
  Don't fit the engine to one scenario.
- **Existing FOSS first** (HyperFrames native projects, FFmpeg, local models), licences noted in PLAN.md *Parts*.
- **Auth**: the server listens on 127.0.0.1 only. Tailscale Serve adds `Tailscale-User-Login`; a paired device sends
  a bearer token (media and live events: `?t=`). From Funnel only a paired device gets in (`http/app.ts`): the
  sign-in screen takes a code from Server → Pair a phone or `cs pair`. More guard rails to come (my call, 2026-11-26).
- **HyperFrames**: footage goes into a project as a hard link (a symbolic link to outside the project renders black);
  GSAP is copied into each project, so a render never needs the network.
- **UI**: dark only, few words, quiet colours; blue (`you`) for what's waiting for me, `destructive` only for what
  broke. No `alert`/`confirm`/`prompt`. Ask before adding a screen.
- Stop processes by PID (`ss -ltnp | grep :8787`): `pkill -f` patterns match the shell running them and other repos'
  servers.

## Commands

- `npm run dev` (server on 8787 + Vite on 5173; no renders there), `npm run typecheck`, `npm test` (on ai-server, see
  *Where things run*)
- `npm run deploy` — push and restart on ai-server (the first time it runs `scripts/setup-server.sh` there)
- `npm run cs -- help`: `status`, `pages`, `page`, `setup`, `videos`, `video`, `idea`, `plan`, `script`,
  `series` (cards before Claude starts), `new`, `add`, `say`, `go`, `fix`, `stop`, `note`,
  `thread`, `approve`, `posted`, `test-render`, `jobs`, `pair`, `runs` (what each Claude run cost), `todo`, and `gr`
  (Gentle Return: the brief, `ayah`, `hadith`, `find`, `check <file>`, `add <file>`, `make <video>`, `scenery [add]`, `kdenlive <video> [--send]`, `lecture <link> ["what to look for"]`). `CS_SERVER` points it elsewhere (e.g. a test server).
- `scripts/backup.sh` — copies the database and the studio's text files from ai-server to `~/Backups/content-studio/`
  (7 days; a daily timer on the laptop)
- `npm run android` — `cap sync` of the shell. APKs come from CI on a `v*` tag (bump the root `package.json`
  version). Never generate a new signing key.

## Working rules

- Commit and push when a job is done (typecheck passes, flow tried), without asking. Never commit secrets: service
  keys live in `~/.config/content-studio/keys.env` on ai-server.
- Few tokens: compact digests, small contact sheets, `cs` instead of reading code to check state.
