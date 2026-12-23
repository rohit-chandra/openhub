import { promises as fs } from 'node:fs';
import * as path from 'node:path';

/**
 * Which MCP servers the user switched on or off in OpenHub, by project, for engines whose own
 * switch does not outlive their process (opencode connects and disconnects a running server; the
 * next start reads the config file again). Only a switch that was used is kept: every other
 * server is as the engine's own configuration says, and that file is never written.
 */
export class McpChoices {
  private all: Record<string, Record<string, boolean>> | undefined;
  private saving: Promise<void> = Promise.resolve();

  constructor(private readonly file: string) {}

  private async read(): Promise<Record<string, Record<string, boolean>>> {
    if (!this.all) {
      try {
        const raw = JSON.parse(await fs.readFile(this.file, 'utf8')) as unknown;
        this.all = raw && typeof raw === 'object' ? (raw as Record<string, Record<string, boolean>>) : {};
      } catch {
        this.all = {};
      }
    }
    return this.all;
  }

  /** The choices made for a project: server name → on. */
  async of(project: string | undefined): Promise<Record<string, boolean>> {
    const mine = (await this.read())[project ?? ''];
    return Object.fromEntries(Object.entries(mine && typeof mine === 'object' ? mine : {}).filter(([, on]) => typeof on === 'boolean'));
  }

  async set(project: string | undefined, name: string, on: boolean): Promise<void> {
    const all = await this.read();
    all[project ?? ''] = { ...(await this.of(project)), [name]: on };
    const body = JSON.stringify(all, null, 2);
    this.saving = this.saving.then(async () => {
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      await fs.writeFile(this.file, body, 'utf8');
    });
    await this.saving;
  }
}

/** The servers to start with switched another way than the engine's configuration says: the user's choices, and what is off for this project over them. */
export function startingSwitches(choices: Record<string, boolean>, off: readonly string[]): Record<string, boolean> {
  return { ...choices, ...Object.fromEntries(off.map((name) => [name, false])) };
}
