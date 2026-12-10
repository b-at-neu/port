// Moves a checkout's `.agents/` state to `.port/`, the same step the desktop app runs. Fail-open:
// any error is swallowed and the next call retries.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';

const MOVED = ['cockpit.json', 'denials.log'];
const LEFTOVERS = /^desktop-events.*\.jsonl$/;

export function ensurePortDir(baseRoot) {
  const legacy = join(baseRoot, '.agents');
  if (!existsSync(legacy)) return;
  try {
    const target = join(baseRoot, '.port');
    for (const name of MOVED) {
      const from = join(legacy, name);
      const to = join(target, name);
      if (!existsSync(from) || existsSync(to)) continue;
      mkdirSync(target, { recursive: true });
      renameSync(from, to);
    }
    for (const name of readdirSync(legacy)) {
      if (LEFTOVERS.test(name)) rmSync(join(legacy, name), { force: true });
    }
    if (readdirSync(legacy).length === 0) rmdirSync(legacy);
  } catch {
    // Never block a tool call; the next call retries.
  }
}
