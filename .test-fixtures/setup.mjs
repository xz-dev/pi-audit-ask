import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach } from 'vitest';

// Upstream Ask tests resolve their config paths at module import time.
const home = mkdtempSync(join(tmpdir(), 'ask-test-home-'));
process.env.HOME = process.env.USERPROFILE = home;
delete process.env.PI_CODING_AGENT_DIR;
delete process.env.XDG_CONFIG_HOME;
beforeEach(async () => {
  const { __resetState } = await import('@juicesharp/rpiv-i18n');
  __resetState();
  rmSync(join(home, '.config'), { recursive: true, force: true });
  rmSync(join(home, '.pi'), { recursive: true, force: true });
  delete globalThis[Symbol.for('rpiv-i18n')];
});
afterAll(() => rmSync(home, { recursive: true, force: true }));
