import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { DESIGN_LANG, collectDesigns, designBuildPrompt, designChangePrompt, designPage, drawingNow, slug, withDesignInstructions } from '../shared/design';
import type { DesignAction, DesignDoc, DesignView } from '../shared/design';
import { providerBrand } from '../shared/providerColors';
import type { ViewState } from '../shared/protocol';
import { ENGINE_LABELS } from '../shared/types';
import type { EngineId } from '../shared/types';

export interface DesignsDeps {
  state(): ViewState;
  title(): string;
  /** The folder the open session works in. */
  folder(): string | undefined;
  /** `opencodeHub.design.auto`. */
  auto(): boolean;
  /** Returns whether the canvas is open. */
  show(view: DesignView, reveal?: 'open' | 'focus'): boolean;
  send(text: string): Promise<void>;
  stop(): Promise<void>;
  goto(engine: EngineId, sessionId: string): Promise<void>;
  copy(text: string): Promise<void>;
  notify(level: 'info' | 'warn' | 'error', text: string): void;
}

/** How often the canvas hears of new text while a design is being written. The canvas itself draws at an even pace. */
const TICK_MS = 33;

/**
 * The design canvas's side of the chat: reads the designs out of the open conversation, keeps the
 * canvas up to date while one is being written, and turns its buttons into messages.
 *
 * The canvas follows the conversation it was opened from. When another one is opened in the chat,
 * it keeps showing what it had and says so.
 */
export class Designs {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private view: DesignView | undefined;
  private tabOpen = false;
  /** Replies for which the canvas has opened by itself: one the user closed stays closed. */
  private readonly opened = new Set<string>();
  private focusN = 0;

  constructor(private readonly deps: DesignsDeps) {}

  /** A message on its way to the model: with the instructions when it asks for designs in plain words. */
  instruct(text: string): string {
    return this.deps.auto() ? withDesignInstructions(text) : text;
  }

  /** The conversation changed (a token, a message, another session). */
  changed(): void {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      this.sync();
    }, TICK_MS);
  }

  private sync(): void {
    const s = this.deps.state();
    const last = s.messages.at(-1);
    const drawing = s.activity !== 'idle' && last?.role === 'assistant' && last.parts.some((p) => p.type === 'text' && p.text.includes(DESIGN_LANG));
    if (!this.tabOpen && !drawing) return;
    const now = this.read();
    if (drawing && last && now && !this.opened.has(last.id) && drawingNow(now.docs)) {
      this.opened.add(last.id);
      if (this.deps.auto()) {
        this.view = { ...now, focus: { key: drawingNow(now.docs)!.doc.key, n: ++this.focusN } };
        this.tabOpen = this.deps.show(this.view, 'open');
        return;
      }
    }
    if (!this.tabOpen || !this.view) return;
    if (now && now.sessionId === this.view.sessionId && now.engine === this.view.engine) this.view = { ...now, focus: this.view.focus };
    else if (!this.view.away) this.view = { ...this.view, away: true, busy: false, docs: this.view.docs.map((d) => ({ ...d, of: d.boards.length, boards: d.boards.map((b) => (b.drawing ? { ...b, drawing: false } : b)) })) };
    else return;
    this.tabOpen = this.deps.show(this.view);
  }

  private read(): DesignView | undefined {
    const s = this.deps.state();
    if (!s.sessionId) return undefined;
    const busy = s.activity !== 'idle';
    return {
      engine: s.engine,
      sessionId: s.sessionId,
      sessionTitle: this.deps.title(),
      docs: collectDesigns(s.messages, busy),
      busy,
      editsFiles: s.engine !== 'direct' && s.engine !== 'vscode-lm',
      engineName: ENGINE_LABELS[s.engine],
      ...(s.providerColors ? { accent: providerBrand(s.engine, s.model).color } : {}),
    };
  }

  async act(action: DesignAction): Promise<void> {
    if (action.kind === 'stop') return this.view?.away ? undefined : this.deps.stop();
    if (action.kind === 'goto') return this.view ? this.deps.goto(this.view.engine, this.view.sessionId) : undefined;
    const now = this.read();
    if (action.kind === 'open') {
      if (!now?.docs.length) return this.deps.notify('info', 'There are no designs in this conversation yet. Ask for some with /design <request>.');
      this.view = { ...now, focus: { key: action.key ?? now.docs.at(-1)!.key, n: ++this.focusN } };
      this.tabOpen = this.deps.show(this.view, 'focus');
      return;
    }
    // The canvas can still show a conversation that is not open any more: nothing is sent to another one.
    const away = !!this.view?.away;
    const from: DesignDoc | undefined = (away ? this.view : now)?.docs.find((d) => d.key === action.key);
    const board = from?.boards.find((b) => b.id === action.id);
    if (!from || !board) return this.deps.notify('warn', 'That design is no longer in the conversation.');
    if (action.kind === 'copy') {
      await this.deps.copy(designPage(from, board));
      return this.deps.notify('info', `Copied design ${board.id} as an HTML page.`);
    }
    if (away) return this.deps.notify('warn', 'These designs belong to another conversation. Open it first.');
    if (board.drawing) return this.deps.notify('info', `Design ${board.id} is still being drawn.`);
    if (action.kind === 'comment') {
      if (!action.text.trim()) return;
      return this.deps.send(designChangePrompt(from, board, action.text.slice(0, 4000), action.part?.slice(0, 120), action.code?.slice(0, 300)));
    }
    const file = now?.editsFiles ? await this.save(from, action.id) : undefined;
    if (now?.editsFiles && !file) return;
    return this.deps.send(designBuildPrompt(from, board, file));
  }

  /** The chosen design as a file the agent reads, in `.openhub/` (which git ignores). */
  private async save(doc: DesignDoc, id: string): Promise<string | undefined> {
    const folder = this.deps.folder();
    const board = doc.boards.find((b) => b.id === id)!;
    if (!folder) {
      this.deps.notify('warn', 'Open a folder first: the agent builds the design in your project.');
      return undefined;
    }
    const rel = ['.openhub', 'designs', slug(doc.title), `${id}.html`];
    try {
      await fs.mkdir(path.join(folder, ...rel.slice(0, -1)), { recursive: true });
      await fs.writeFile(path.join(folder, '.openhub', '.gitignore'), '# Written by OpenHub.\n*\n', { flag: 'wx' }).catch(() => undefined);
      await fs.writeFile(path.join(folder, ...rel), designPage(doc, board));
    } catch (err) {
      this.deps.notify('error', `Could not save the design in ${rel.slice(0, 2).join('/')}: ${err instanceof Error ? err.message : String(err)}`);
      return undefined;
    }
    return rel.join('/');
  }
}
