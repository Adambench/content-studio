import { config } from './config.ts';
import { migrate } from './db/db.ts';
import { buildApp } from './http/app.ts';
import { ensureChrome } from './engine/render.ts';
import { gradeLibrary } from './islamic/scenery.ts';
import { registerJobs } from './jobs/kinds.ts';
import { startRunner, stopRunner } from './jobs/runner.ts';
import { sweepUploads } from './services/inputs.ts';
import { ensureStudioFiles } from './services/brain.ts';
import { exportPlans } from './services/ideas.ts';

migrate();
ensureStudioFiles();
exportPlans();
registerJobs();

const app = await buildApp();
await app.listen({ host: config.host, port: config.port });
startRunner();
// Chrome's path for every HyperFrames run (installs it if it's missing).
void ensureChrome().catch((err: unknown) => console.error('[chrome]', err));
// Scenery clips that haven't been given the shared look yet (none on a server without a Gentle Return page).
void gradeLibrary().catch(() => {});
setInterval(() => void sweepUploads(), 6 * 3600_000).unref();
console.log(`Content Studio ${config.version} on http://${config.host}:${config.port} (studio in ${config.studioDir}, data in ${config.dataDir})`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await stopRunner();
    await app.close();
    process.exit(0);
  });
}
