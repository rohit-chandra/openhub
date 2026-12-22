import { describe, expect, it } from 'vitest';
import { memoryIsLow, memoryNow, vmStatAvailable } from '../../src/core/freeMemory';
import { ClaudeProcessPool } from '../../src/engines/cli/claudeProcess';
import type { ClaudeProcess } from '../../src/engines/cli/claudeProcess';
import { sleep } from '../helpers/context';

const GB = 1024 ** 3;

describe('how much memory is left', () => {
  it('is known on this machine, and read from vm_stat on macOS', async () => {
    const now = (await memoryNow())!;
    expect(now.available).toBeGreaterThan(0);
    expect(now.available).toBeLessThanOrEqual(now.total);
    expect(vmStatAvailable('Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:      1000.\nPages active:  9.\nPages inactive:   2000.\nPages speculative:   500.\n')).toBe(3500 * 16384);
    expect(vmStatAvailable('')).toBeUndefined();
  });

  it('is low under an eighth, and never when it is not known', () => {
    expect(memoryIsLow({ available: 1 * GB, total: 16 * GB })).toBe(true);
    expect(memoryIsLow({ available: 3 * GB, total: 16 * GB })).toBe(false);
    expect(memoryIsLow({ available: 3 * GB, total: 32 * GB })).toBe(true);
    expect(memoryIsLow({ available: 1.2 * GB, total: 4 * GB })).toBe(false);
    expect(memoryIsLow(undefined)).toBe(false);
  });
});

describe('kept Claude Code processes when memory is low', () => {
  function pool(low: () => boolean) {
    const said: string[] = [];
    const p = new ClaudeProcessPool((m) => said.push(m), async () => low());
    const stopped: string[] = [];
    const add = (id: string, busy = false) => (p as unknown as { procs: Map<string, unknown> }).procs.set(id, { busy, alive: true, lastUsed: 1, stop: async () => void stopped.push(id) } as Partial<ClaudeProcess>);
    p.idleMs = 400;
    p.lowIdleMs = 60;
    return { p, add, stopped, said };
  }

  it('are closed sooner, but not one that works', async () => {
    const { p, add, stopped, said } = pool(() => true);
    add('idle');
    add('busy', true);
    p.rest('idle');
    p.rest('busy');
    await sleep(150);
    expect(stopped).toEqual(['idle']);
    expect(said[0]).toMatch(/because memory is low/);
  });

  it('stay their full time while there is enough, and go when it runs short meanwhile', async () => {
    let low = false;
    const { p, add, stopped } = pool(() => low);
    add('a');
    p.rest('a');
    await sleep(200);
    expect(stopped).toEqual([]);
    low = true;
    await sleep(120);
    expect(stopped).toEqual(['a']);
    low = false;
    add('b');
    p.rest('b');
    await sleep(300);
    expect(stopped).toEqual(['a']);
    await sleep(200);
    expect(stopped).toEqual(['a', 'b']);
  });
});
