import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { MAX_VERSIONS, readVersions } from '../shared/learning';
import type { SkillVersion } from '../shared/learning';

/** The last versions of the user's own skills. Outside the skills' folders, so that no agent reads an old one. */
export class SkillVersions {
  constructor(private readonly storageDir: string | undefined) {}

  private file(id: string): string | undefined {
    // An id holds a colon, which Windows does not take in a name.
    return this.storageDir && path.join(this.storageDir, 'skill-versions', `${id.replace(/[^\w-]+/g, '-').slice(0, 60)}-${createHash('sha256').update(id).digest('hex').slice(0, 8)}.json`);
  }

  /** Oldest first; the last one is what counts now. */
  async list(id: string): Promise<SkillVersion[]> {
    const file = this.file(id);
    if (!file) return [];
    try {
      return readVersions(JSON.parse(await fs.readFile(file, 'utf8')));
    } catch {
      return [];
    }
  }

  /** `was`: what is on disk before the change; kept too when it is not the last known version. */
  async add(id: string, was: { when: string; steps: string } | undefined, now: { when: string; steps: string }, what: string, from = id): Promise<void> {
    const file = this.file(id);
    if (!file) return;
    const list = await this.list(from);
    const last = list.at(-1);
    const same = (a: { when: string; steps: string }, b: { when: string; steps: string }) => a.when === b.when && a.steps.trim() === b.steps.trim();
    if (was && !(last && same(last, was))) list.push({ at: Date.now() - 1, what: list.length ? 'Edited by hand' : 'First version', when: was.when, steps: was.steps });
    if (!(list.length && same(list.at(-1)!, now))) list.push({ at: Date.now(), what: what.slice(0, 80), when: now.when, steps: now.steps });
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(list.slice(-MAX_VERSIONS)), 'utf8');
    if (from !== id) await this.remove(from);
  }

  async remove(id: string): Promise<void> {
    const file = this.file(id);
    if (file) await fs.rm(file, { force: true });
  }
}
