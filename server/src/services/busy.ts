// Which videos' Claude Code is working right now (its terminal shows "esc to interrupt"). The terminal sets it, the
// videos' list reads it: a module of its own so neither has to import the other.

import { emit } from '../lib/util.ts';

const busy = new Set<string>();

export const isBusy = (videoId: string) => busy.has(videoId);

export function setBusy(videoId: string, on: boolean) {
  if (on === busy.has(videoId)) return;
  if (on) busy.add(videoId);
  else busy.delete(videoId);
  emit('video', videoId, videoId);
}
