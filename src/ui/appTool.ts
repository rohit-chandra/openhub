import type { Logger } from '../core/engine';
import { newId } from '../core/ids';
import type { ToolAnswer, VaultCaller } from '../core/vaultBridge';
import { PANELS, labelOf, levelOf, meansOf, moreCareful, readValue, valueText } from '../shared/appSettings';
import type { AppAction, AppChange, AppPanel, AppView, SettingInfos } from '../shared/appSettings';
import { subject } from '../shared/memoryPick';
import type { EngineId } from '../shared/types';
import type { Lessons } from './lessons';

export interface AppToolHost {
  log: Logger;
  lessons(): Lessons;
  /** Every setting of OpenHub, without `opencodeHub.`. */
  settings(): SettingInfos;
  config<T>(key: string, fallback: T): T;
  updateConfig(key: string, value: unknown): Promise<void>;
  /** The mode of the open chat, which also approves what waits. */
  setApprovals(mode: 'ask' | 'auto'): Promise<void>;
  view(): AppView;
  show(view: AppView): void;
  open(): { engine: EngineId; sessionId: string | undefined };
  masked(text: string): Promise<string>;
  /** The chat's model and effort: `set` answers with what it is now, or throws with what there is. */
  chat: { model(): string; setModel(name: string): Promise<string>; effort(): string; setEffort(level: string): Promise<string> };
  openPanel(name: AppPanel): void;
  /** VS Code's settings page at one setting, or the place for keys. */
  openSetting(key: string): void;
  /** The user is needed: bring the chat to the front. */
  attention(): void;
}

const say = (text: string): ToolAnswer => ({ text, isError: false });
const no = (text: string): ToolAnswer => ({ text, isError: true });
const FOUND = 10;
/** Keys are not settings, and an agent never gets to type one. */
const KEYS = /\b(?:api|access|secret)[ _-]?keys?\b|\bpasswords?\b|\btokens?\b(?!.*context)/i;

/** "Turn on sound", "forget that rule": what a user can do in OpenHub, done by asking the agent (`src/shared/appSettings.ts` says what needs a click). */
export class AppTool {
  private wait: { id: string; done(yes: boolean): void } | undefined;
  /** The user said no in this reply: no second question. */
  private declined = false;

  constructor(private readonly c: AppToolHost) {}

  /** The user sent a message. */
  sending(): void {
    this.declined = false;
    const { ask, done, place } = this.c.view();
    if (done || place) this.c.show(ask ? { ask } : {});
  }

  async call(caller: VaultCaller, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolAnswer> {
    const what = String(args.what ?? '').trim();
    const value = args.value === undefined || args.value === null ? '' : typeof args.value === 'string' ? args.value : JSON.stringify(args.value);
    switch (args.action) {
      case 'find':
        return this.find(what);
      case 'set':
        return this.set(caller, what, value, signal);
      case 'open':
        return this.openPlace(what);
      case 'remember':
        return this.remember(what || value, /\ball\b/i.test(value) && !!what);
      case 'forget':
        return this.forget(caller, what, signal);
      default:
        return no('action is one of: find, set, open, remember, forget.');
    }
  }

  /** "changed-card", "sound", "notifications.sound": the settings that are meant, best first. */
  private match(words: string): string[] {
    const all = this.c.settings();
    const key = words.replace(/^opencodeHub\./, '');
    if (key in all) return [key];
    const same = Object.keys(all).find((k) => k.toLowerCase() === key.toLowerCase());
    if (same) return [same];
    const said = [...subject(words)];
    if (!said.length) return [];
    const scored = Object.entries(all).map(([k, i]) => {
      const name = subject(labelOf(k));
      const text = subject(i.description ?? i.markdownDescription ?? '');
      return { k, n: said.reduce((n, w) => n + (name.has(w) ? 3 : text.has(w) ? 1 : 0), 0) };
    });
    // Every word is in the name of one setting alone: that is the one.
    const named = scored.filter((x) => x.n === said.length * 3);
    if (named.length === 1) return [named[0].k];
    return scored.filter((x) => x.n > 0).sort((a, b) => b.n - a.n).map((x) => x.k);
  }

  private line(key: string): string {
    const i = this.c.settings()[key];
    const level = levelOf(key);
    // An address, a path or a server entry can hold a password: only that something is there.
    const now = level === 'open' ? (valueText(this.c.config<unknown>(key, i.default)) === 'empty' ? 'empty' : 'set') : valueText(this.c.config<unknown>(key, i.default));
    const about = (i.description ?? i.markdownDescription ?? '').replace(/\s+/g, ' ').split(/(?<=\.)\s/)[0].slice(0, 140);
    return `${key} = ${now}${i.enum ? ` (${i.enum.join(' | ')})` : ''}${level === 'ask' ? ' [the user confirms]' : level === 'open' ? ' [only the user]' : ''}: ${about}`;
  }

  private find(what: string): ToolAnswer {
    const { chat } = this.c;
    const top = [`model = ${chat.model()} (this chat)`, `effort = ${chat.effort()} (this chat)`];
    const lessons = this.c.lessons();
    if (!what) return say([...top, `Settings: ${Object.keys(this.c.settings()).join(', ')}`, `Panels to open: ${PANELS.join(', ')}`, 'Give words in "what" to see values and what they mean.'].join('\n'));
    const memory = /\b(?:memor|rule|lesson|remember|preference)/i.test(what) ? lessons.find('') : lessons.find(what);
    const keys = this.match(what).slice(0, FOUND);
    const out = [...(/\bmodel|effort|think/i.test(what) ? top : []), ...keys.map((k) => this.line(k)), ...memory.slice(0, 30).map((l) => `Memory: ${l.text} (${l.all ? 'all projects' : 'this project'})`)];
    return say(out.length ? out.join('\n') : 'Nothing found. Call find without "what" for every name.');
  }

  private place(text: string, label: string, key: string): void {
    const { engine, sessionId } = this.c.open();
    if (sessionId) this.c.show({ ...this.c.view(), place: { engine, sessionId, text, label, key } });
  }

  private note(change: AppChange): void {
    const { engine, sessionId } = this.c.open();
    if (!sessionId) return;
    const v = this.c.view();
    const had = v.done?.sessionId === sessionId && v.done.engine === engine ? v.done.changes : [];
    const was = had.find((x) => x.key === change.key);
    const changes = [...had.filter((x) => x !== was), { ...change, from: was ? was.from : change.from }].filter((x) => JSON.stringify(x.from) !== JSON.stringify(x.to));
    this.c.show({ ...v, done: changes.length ? { engine, sessionId, changes } : undefined });
  }

  private async set(caller: VaultCaller, what: string, value: string, signal: AbortSignal): Promise<ToolAnswer> {
    if (!what) return no('Say which setting in "what".');
    if (/^(?:the )?model$/i.test(what)) {
      const from = this.c.chat.model();
      const to = await this.c.chat.setModel(value);
      this.note({ key: 'model', label: 'Model', from, to });
      return say(`The chat uses ${to} from the next message on.`);
    }
    if (/^(?:the )?(?:effort|thinking)(?: level)?$/i.test(what)) {
      const from = this.c.chat.effort();
      const to = await this.c.chat.setEffort(value);
      this.note({ key: 'effort', label: 'Effort', from, to });
      return say(`Effort is ${to} from the next message on.`);
    }
    const found = this.match(what);
    const exact = found.length === 1 ? found[0] : undefined;
    if (!exact) {
      if (KEYS.test(what)) return this.onlyUser('providers', 'Only you can type a key', 'Open API keys');
      return no(found.length ? `Which one? Call set again with the exact name:\n${found.slice(0, FOUND).map((k) => this.line(k)).join('\n')}` : `There is no setting "${what}". Call find for the names.`);
    }
    const info = this.c.settings()[exact];
    const level = levelOf(exact);
    const label = labelOf(exact);
    if (level === 'open') return exact === 'providers' ? this.onlyUser(exact, 'Only you can type a key', 'Open API keys') : this.onlyUser(exact, `Only you change ${label}`, 'Open it');
    let to: unknown;
    try {
      to = readValue(exact, info, value);
    } catch (err) {
      return no(err instanceof Error ? err.message : String(err));
    }
    if ((await this.c.masked(value)) !== value) return no('That value looks like a secret. Settings are plain text, so it was not written.');
    const from = this.c.config<unknown>(exact, info.default);
    if (JSON.stringify(from) === JSON.stringify(to)) return say(`${exact} is ${valueText(to)} already.`);
    if (level === 'ask' && !moreCareful(exact, from, to)) {
      const auto = exact === 'approvals';
      const title = auto ? 'Turn on Auto mode?' : typeof to === 'boolean' ? `Turn ${to ? 'on' : 'off'} ${label}?` : `Change ${label} to ${valueText(to)}?`;
      const yes = await this.ask(caller, { kind: 'set', title, note: meansOf(exact), yes: typeof to === 'boolean' || auto ? `Turn ${to === false ? 'off' : 'on'}` : 'Change', no: auto ? 'Keep asking' : `Keep ${valueText(from).slice(0, 20)}` }, signal);
      if (!yes) return no(signal.aborted ? 'Stopped.' : `The user did not allow this. ${exact} is still ${valueText(from)}. Do not ask again.`);
    }
    if (exact === 'approvals') await this.c.setApprovals(to as 'ask' | 'auto');
    else await this.c.updateConfig(exact, to);
    this.c.log.info(`Settings: ${exact} changed for the agent (${caller.engine}).`);
    this.note({ key: exact, label, from, to });
    return say(`${exact} is ${valueText(to)} now (it was ${valueText(from)}). The user sees this and can undo it.`);
  }

  private onlyUser(key: string, text: string, label: string): ToolAnswer {
    this.place(text, label, key);
    return no(`Only the user can do this; never ask for a key or password in the chat. The chat now has a link "${label}" for it: say so in one sentence.`);
  }

  private openPlace(what: string): ToolAnswer {
    const w = what.toLowerCase().replace(/[^a-z]/g, '');
    const names: Record<string, AppPanel> = { memory: 'helpers', agenthelpers: 'helpers', lessons: 'helpers', history: 'sessions', chats: 'sessions', servers: 'mcp', costs: 'usage', spending: 'usage', budget: 'usage', savedsecrets: 'secrets', protectedfiles: 'protected', plugins: 'agentSetup', skills: 'agentSetup', agentsetup: 'agentSetup', promptsize: 'promptSize', localmodels: 'localModels' };
    const panel = names[w] ?? PANELS.find((p) => p.toLowerCase() === w);
    if (panel) {
      this.c.openPanel(panel);
      return say('It is open for the user now.');
    }
    if (KEYS.test(what)) return this.onlyUser('providers', 'Only you can type a key', 'Open API keys');
    const key = this.match(what)[0];
    if (!key) return no(`There is no panel "${what}". There are: ${PANELS.join(', ')}.`);
    this.place(labelOf(key), 'Open it', key);
    return say('The chat has a link to that setting for the user now.');
  }

  private async remember(text: string, all: boolean): Promise<ToolAnswer> {
    if (!text) return no('Say what to remember in "what", as one plain instruction.');
    switch (await this.c.lessons().remember(text, all)) {
      case 'saved':
        return say('Saved for later chats, on every engine. The user sees it and can undo it.');
      case 'offered':
        return say('The user is asked about it when this reply ends; it counts once they save it. Do not say that it is saved.');
      case 'known':
        return say('That is in the memory already.');
      case 'secret':
        return no('That looks like it holds a secret, so it is not kept.');
      default:
        return no('Nothing to keep there.');
    }
  }

  private async forget(caller: VaultCaller, what: string, signal: AbortSignal): Promise<ToolAnswer> {
    if (!what) return no('Say what to forget in "what": its words, or "everything".');
    const lessons = this.c.lessons();
    await lessons.refresh();
    const every = /^(?:everything|all(?: of it)?|all (?:memor\w+|rules|lessons))$/i.test(what);
    const found = every ? lessons.find('') : lessons.find(what);
    if (!found.length) return no('Nothing like that is in the memory.');
    const list = every ? found : found.slice(0, 1);
    // Close calls: the agent says which, rather than the user reading a wrong question.
    if (!every && found.length > 1 && !found[0].text.toLowerCase().includes(what.toLowerCase())) return no(`Which one? Call forget again with its exact words:\n${found.slice(0, FOUND).map((l) => `- ${l.text}`).join('\n')}`);
    const one = list.length === 1;
    const yes = await this.ask(caller, { kind: 'forget', title: one ? `Forget: ${list[0].text}?` : `Forget all ${list.length} memories that count here?`, note: 'The agent asked for this. You can restore it later.', yes: 'Forget', no: one ? 'Keep it' : 'Keep them' }, signal);
    if (!yes) return no(signal.aborted ? 'Stopped.' : 'The user keeps it. Do not ask again.');
    await lessons.forget(list.map((l) => l.id));
    return say(`Forgotten: ${list.map((l) => l.text).join('; ').slice(0, 600)}. It no longer counts, also in this chat. The user can restore it in Agent helpers.`);
  }

  /** A card that waits for the user's own click; Auto mode does not answer it. */
  private ask(caller: VaultCaller, q: Omit<NonNullable<AppView['ask']>, 'id' | 'engine'>, signal: AbortSignal): Promise<boolean> {
    // One at a time, and none after a no: an agent cannot wear the user down.
    if (this.declined || this.wait || signal.aborted) return Promise.resolve(false);
    const id = newId('app');
    return new Promise((resolve) => {
      const stop = () => this.wait?.id === id && this.wait.done(false);
      this.wait = {
        id,
        done: (yes) => {
          this.wait = undefined;
          signal.removeEventListener('abort', stop);
          if (!yes && !signal.aborted) this.declined = true;
          this.c.show({ ...this.c.view(), ask: undefined });
          resolve(yes);
        },
      };
      signal.addEventListener('abort', stop, { once: true });
      this.c.show({ ...this.c.view(), ask: { id, engine: caller.engine, ...q } });
      this.c.attention();
    });
  }

  async handle(a: AppAction): Promise<void> {
    const v = this.c.view();
    switch (a.kind) {
      case 'appYes':
      case 'appNo':
        if (this.wait?.id === a.id) this.wait.done(a.kind === 'appYes');
        return;
      case 'appOpen':
        if (v.place) this.c.openSetting(v.place.key);
        return this.c.show({ ...v, place: undefined });
      case 'appUndo': {
        this.c.show({ ...v, done: undefined });
        for (const x of [...(v.done?.changes ?? [])].reverse()) {
          if (x.key === 'model') await this.c.chat.setModel(String(x.from));
          else if (x.key === 'effort') await this.c.chat.setEffort(String(x.from));
          else if (x.key === 'approvals') await this.c.setApprovals(x.from as 'ask' | 'auto');
          else await this.c.updateConfig(x.key, JSON.stringify(x.from) === JSON.stringify(this.c.settings()[x.key]?.default) ? undefined : x.from);
        }
      }
    }
  }

  dispose(): void {
    this.wait?.done(false);
  }
}
