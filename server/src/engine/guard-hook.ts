// The studio's guard rails (guard.ts) as a Claude Code hook, for the terminal's sessions: the tool call comes on
// stdin, a refusal goes out as a deny with its reason. `--extra <dir>`: one more folder it may delete in.

import { refusal } from './guard.ts';

const i = process.argv.indexOf('--extra');
const extra = i > 0 && process.argv[i + 1] ? [process.argv[i + 1]!] : [];
let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => (raw += d));
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(raw) as { tool_name?: string; tool_input?: Record<string, unknown>; cwd?: string };
    const why = refusal(String(input.tool_name ?? ''), input.tool_input ?? {}, input.cwd ?? process.cwd(), extra);
    if (why) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: `Refused by the studio's guard rails: ${why}.` } }));
  } catch {
    // A hook that can't read its input lets the call through: the guard stops accidents, not attacks.
  }
});
