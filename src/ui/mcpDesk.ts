import type { Engine } from '../core/engine';
import { errorMessage } from '../core/engine';
import type { McpDo, McpServerInfo } from '../shared/types';
import type { NoticeMemory } from './noticeMemory';

export type { McpDo };

interface Host {
  engine(): Engine;
  /** Show the list again. */
  refresh(): Promise<void>;
  openSignIn(url: string): Promise<void>;
  copy(text: string): Promise<void>;
  notices: NoticeMemory;
  notify(level: 'info' | 'warn' | 'error', text: string): void;
}

const noticeOf = (engine: Engine, name: string): string => `mcp-${engine.id}-${name}`;

/** What the user does about an MCP server that is not connected: sign in, try again, fix. One place for every engine. */
export class McpDesk {
  private readonly signing = new Map<string, { url?: string; abort: AbortController }>();
  private readonly trying = new Set<string>();

  constructor(private readonly c: Host) {}

  private key(name: string, engine = this.c.engine()): string {
    return `${engine.id}|${name}`;
  }

  /** The engine's list with what is going on here. */
  view(engine: Engine, list: McpServerInfo[]): McpServerInfo[] {
    return list.map((raw) => {
      const m = raw.status === 'needs_auth' && this.c.notices.closed(noticeOf(engine, raw.name)) ? { ...raw, quiet: true } : raw;
      const s = this.signing.get(this.key(m.name, engine));
      if (s) return { ...m, signingIn: { url: s.url } };
      return this.trying.has(this.key(m.name, engine)) && m.enabled && m.status !== 'connected' ? { ...m, status: 'connecting', error: undefined } : m;
    });
  }

  async handle(name: string, what: McpDo): Promise<void> {
    const engine = this.c.engine(), key = this.key(name, engine), on = this.signing.get(key);
    if (what === 'later') return (this.c.notices.close(noticeOf(engine, name)), this.c.refresh());
    if (what === 'cancel') return on?.abort.abort();
    if (what === 'copy') return on?.url ? this.c.copy(on.url) : undefined;
    if (what === 'open') return on?.url ? this.c.openSignIn(on.url) : undefined;
    if (what === 'signIn') return this.signIn(engine, name, key);
    if (this.trying.has(key)) return;
    this.trying.add(key);
    await this.c.refresh();
    try {
      if (what === 'fix') {
        const file = await engine.mcpFix?.(name);
        this.c.notify('info', `Changed ${name} in ${file}. opencode starts again with it as soon as no reply is running.`);
      } else await engine.mcpReconnect?.(name);
    } catch (err) {
      // Why it did not connect stands in its row.
      if (what === 'fix') this.c.notify('error', `Could not change ${name}: ${errorMessage(err)}`);
    } finally {
      this.trying.delete(key);
      await this.c.refresh();
    }
  }

  private async signIn(engine: Engine, name: string, key: string): Promise<void> {
    if (!engine.mcpSignIn || this.signing.has(key)) return;
    const mine: { url?: string; abort: AbortController } = { abort: new AbortController() };
    this.signing.set(key, mine);
    await this.c.refresh();
    try {
      await engine.mcpSignIn(
        name,
        (url) => {
          // The server chose this address: only a web page is opened.
          if (!/^https?:\/\//i.test(url)) return mine.abort.abort();
          mine.url = url;
          void this.c.openSignIn(url).catch(() => undefined);
          void this.c.refresh();
        },
        mine.abort.signal,
      );
      this.c.notify('info', `Signed in to ${name}.`);
    } catch (err) {
      if (!mine.abort.signal.aborted) this.c.notify('error', `Could not sign in to ${name}: ${errorMessage(err)}`);
    } finally {
      this.signing.delete(key);
      await this.c.refresh();
    }
  }

  dispose(): void {
    for (const s of this.signing.values()) s.abort.abort();
  }
}
