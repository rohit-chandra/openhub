import * as fs from 'node:fs/promises';
import type { Logger } from '../core/engine';
import { newId } from '../core/ids';
import type { OutputCheck } from '../core/outputCheck';
import type { PictureCheck } from '../core/pictureCheck';
import { hashValues, checkText } from '../shared/secretCheck';
import type { CheckOptions, HashedValues } from '../shared/secretCheck';
import type { SecretMatch } from '../shared/secretScan';
import type { Attachment, EngineId } from '../shared/types';
import { ENGINE_LABELS } from '../shared/types';
import { countSecrets } from '../shared/vault';
import type { AttachmentCheck, OutputChoice, SecretDecision, SecretNote, SecretsView, UncheckedAsk } from '../shared/vault';

interface KeyValueStore {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): unknown;
}

export interface KeeperHost {
  log: Logger;
  state: KeyValueStore;
  /** Shared by every window; the project's `state` when absent. */
  global: KeyValueStore;
  config<T>(key: string, fallback: T): T;
  outputs?: OutputCheck;
  pictures?: PictureCheck;
  options(): CheckOptions & { check: boolean };
  engine(): EngineId;
  sessionId(): string | undefined;
  /** The model in use runs on this computer. */
  local(): boolean;
  attachments(): Attachment[];
  setAttachments(list: Attachment[]): void;
  /** A masked or covered copy goes out instead of this file: OpenHub's own copy of it can go. */
  forget?(file: string): void;
  /** The secrets' part of the view changed. */
  refresh(): void;
}

const MASK_KEY = 'secrets.maskFromNow';
const TOLD_KEY = 'secrets.toldUnchecked';
/** A larger file is not read at Send: the agent reads it in parts, and those are checked. */
const MAX_FILE = 2 * 1024 * 1024;
const READABLE = /^image\/(?:png|jpe?g)$/;

type Extra = Pick<SecretsView, 'pictures' | 'output' | 'whenUnchecked' | 'whenSending' | 'maskFromNow' | 'coverage' | 'unchecked' | 'goingOn' | 'maskedBefore' | 'notes' | 'uncheckedEngine'>;

/**
 * What the secret check remembers and waits for around the gate: attached files and pictures (looked
 * at when they are attached), "mask from now on", the lines about what was done without asking, and
 * the question when what an agent reads cannot be checked.
 */
export class SecretKeeper {
  private readonly looking = new Map<string, Promise<void>>();
  /** Pictures as they were attached, while a covered copy is in the message. In memory only. */
  private readonly originals = new Map<string, Attachment>();
  /** Attachments a message was sent with: the user has decided on them. */
  private readonly passed = new Set<string>();
  private readonly salt = newId('salt');
  private maskedBefore: HashedValues | undefined;
  private notes: (SecretNote & { slot: string })[] = [];
  private readonly waits = new Map<string, { ask: UncheckedAsk; done: (c: OutputChoice | undefined) => void }>();

  constructor(private readonly host: KeeperHost) {}

  private get slot(): string {
    return `${this.host.engine()}:${this.host.sessionId() ?? ''}`;
  }

  private get on(): boolean {
    return this.host.options().check && !this.host.local();
  }

  private get picturesOn(): boolean {
    return this.host.config<boolean>('secrets.checkPictures', true) !== false && !!this.host.pictures?.available;
  }

  view(): Extra {
    const engine = this.host.engine();
    const coverage: SecretsView['coverage'] = {};
    for (const e of Object.keys(ENGINE_LABELS) as EngineId[]) {
      const c = this.host.outputs?.coverageOf(e);
      if (c) coverage[e] = c;
    }
    const told = this.host.global.get<string[]>(TOLD_KEY) ?? [];
    const output = this.host.config<boolean>('secrets.checkOutput', true) !== false;
    return {
      pictures: this.host.config<boolean>('secrets.checkPictures', true) !== false,
      output,
      whenUnchecked: this.whenUnchecked(),
      whenSending: this.host.config<string>('secrets.whenSending', 'once') === 'always' ? 'always' : 'once',
      maskFromNow: this.host.state.get<boolean>(MASK_KEY) === true,
      coverage,
      unchecked: [...this.waits.values()].map((w) => w.ask),
      goingOn: this.host.outputs?.continuing() ?? [],
      maskedBefore: this.maskedBefore,
      notes: this.notes.filter((n) => n.slot === this.slot).map(({ id, at, text, again }) => ({ id, at, text, ...(again ? { again } : {}) })),
      ...(output && coverage[engine]?.level === 'none' && !told.includes(engine) ? { uncheckedEngine: coverage[engine]!.note } : {}),
    };
  }

  private whenUnchecked(): 'ask' | OutputChoice {
    const v = this.host.config<string>('secrets.whenUnchecked', 'ask');
    return v === 'stop' || v === 'continue' ? v : 'ask';
  }

  /* --------------------------------------------------------- attachments */

  /** The attachments changed: look at the new ones. */
  look(list: readonly Attachment[] = this.host.attachments()): void {
    for (const id of [...this.originals.keys()]) if (!list.some((a) => a.id === id)) this.originals.delete(id);
    if (!this.on) return;
    const fresh = list.filter((a) => !a.check && !this.passed.has(a.id) && !this.looking.has(a.id) && (this.isPicture(a) || isFile(a)));
    if (!fresh.length) return;
    // Pictures one after the other: the reader takes a processor for itself.
    let before: Promise<void> = Promise.resolve();
    for (const a of fresh) {
      const run = this.isPicture(a) ? (before = before.then(() => this.lookAtPicture(a))) : this.lookAtFile(a);
      this.looking.set(a.id, run.catch((err: unknown) => this.host.log.warn(`Secret check: could not look at an attachment: ${err instanceof Error ? err.message : String(err)}`)).finally(() => this.looking.delete(a.id)));
    }
    const running = new Set(fresh.filter((a) => this.isPicture(a)).map((a) => a.id));
    if (running.size) this.host.setAttachments(this.host.attachments().map((a) => (running.has(a.id) ? { ...a, check: { state: 'running' } } : a)));
  }

  /** A message that was checked when it was queued goes out now: its attachments are not looked at again. */
  pass(list: readonly Attachment[]): void {
    for (const a of list) this.passed.add(a.id);
  }

  private isPicture(a: Attachment): boolean {
    return a.kind === 'image' && !!a.dataUrl && this.picturesOn && a.mime !== 'image/svg+xml';
  }

  private update(id: string, patch: Partial<Attachment> & { check: AttachmentCheck }): void {
    const list = this.host.attachments();
    if (list.some((a) => a.id === id)) this.host.setAttachments(list.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  }

  private async lookAtFile(a: Attachment): Promise<void> {
    const text = await readFile(a);
    const found = text ? distinct(checkText(text, this.host.options())) : [];
    this.update(a.id, { check: found.length ? { state: 'found', count: found.length, kinds: [...new Set(found.map((m) => m.kind))], uncertain: found.every((m) => m.uncertain) } : { state: 'clean' } });
  }

  private async lookAtPicture(a: Attachment): Promise<void> {
    // Taken out of the message meanwhile.
    if (!this.host.attachments().some((x) => x.id === a.id)) return;
    // The reader knows PNG and JPEG; the chat draws any other kind as PNG and hands it back (`converted`).
    if (!READABLE.test(a.mime) || !/^data:image\/(?:png|jpe?g);/.test(a.dataUrl!)) return this.update(a.id, { check: { state: 'convert' } });
    await this.read(a, a.dataUrl!);
  }

  private async read(a: Attachment, dataUrl: string): Promise<void> {
    try {
      const bytes = bytesOf(dataUrl);
      const f = await this.host.pictures!.find(bytes, this.host.options());
      if (!f.count) return this.update(a.id, { check: { state: f.blurry ? 'unreadable' : 'clean' } });
      const covered = await this.host.pictures!.cover(bytes, f.boxes);
      this.originals.set(a.id, { ...a, dataUrl });
      this.update(a.id, { ...coveredPicture(covered), check: { state: 'covered', count: f.count, kinds: f.kinds, width: f.width, height: f.height, boxes: f.boxes.map((b) => ({ ...b })) } });
    } catch (err) {
      this.host.log.warn(`Secret check: could not read ${a.name}: ${err instanceof Error ? err.message : String(err)}`);
      this.update(a.id, { check: { state: 'unreadable' } });
    }
  }

  /** The chat drew a picture of another kind as PNG; empty when it could not. */
  async converted(id: string, dataUrl: string): Promise<void> {
    const a = this.host.attachments().find((x) => x.id === id);
    if (a?.check?.state !== 'convert' || !this.host.pictures) return;
    if (!/^data:image\/png;base64,/.test(dataUrl)) return this.update(id, { check: { state: 'unreadable' } });
    const run = this.read(a, dataUrl).finally(() => this.looking.delete(id));
    this.looking.set(id, run);
    this.update(id, { check: { state: 'running' } });
    await run;
  }

  /** A click on a black box: uncover what is under it, or cover it again. */
  async toggleBox(id: string, index: number): Promise<void> {
    const a = this.host.attachments().find((x) => x.id === id);
    const original = this.originals.get(id);
    const box = a?.check?.boxes?.[index];
    if (!a || !original || !box || !this.host.pictures) return;
    const boxes = a.check!.boxes!.map((b, i) => (i === index ? { ...b, open: !b.open } : b));
    const covered = await this.host.pictures.cover(bytesOf(original.dataUrl!), boxes.filter((b) => !b.open));
    this.update(id, { ...coveredPicture(covered), check: { ...a.check!, boxes } });
  }

  /**
   * The attachments as they go out with a message, with the user's choices applied: a picture as its
   * covered copy (or as it was), a file with secrets as its text (the agent would read them in the
   * file itself). `decisions` gains one for every secret in such a file; the gate applies them.
   */
  async outgoing(list: Attachment[], decisions: SecretDecision[] | undefined): Promise<{ attachments: Attachment[]; decisions: SecretDecision[] | undefined; covered: number }> {
    if (!list.length) return { attachments: list, decisions, covered: 0 };
    if (this.on) {
      this.look(list);
      await Promise.all([...this.looking].filter(([id]) => list.some((a) => a.id === id)).map(([, p]) => p));
    }
    const now = new Map(this.host.attachments().map((a) => [a.id, a]));
    const more: SecretDecision[] = [];
    let covered = 0;
    const replaced: string[] = [];
    const attachments = await Promise.all(
      list.map(async (was) => {
        const { check, ...a } = now.get(was.id) ?? was;
        const chosen = decisions?.find((d) => d.attachment === a.id)?.action;
        this.passed.add(a.id);
        const original = this.originals.get(a.id);
        if (original) {
          const { check: _, ...plain } = original;
          if (chosen === 'send' || chosen === 'allow') return plain;
          const boxes = check?.boxes?.filter((b) => !b.open).length ?? 0;
          if (!boxes) return plain;
          covered += Math.min(boxes, check?.count ?? boxes);
          if (original.path) replaced.push(original.path);
          return a;
        }
        if (check?.state !== 'found') return a;
        const text = await readFile(a);
        const found = text ? distinct(checkText(text, this.host.options())) : [];
        if (!found.length) return a;
        if (chosen && chosen !== 'save') more.push(...found.map((m) => ({ value: m.value, action: chosen })));
        // The user let it through: a file OpenHub took the text from keeps its place too.
        if (a.text !== undefined && (chosen === 'send' || chosen === 'allow')) return a;
        replaced.push(a.path!);
        // Its text goes with the message; without the path no engine opens the file by itself.
        const { path: _path, ...inline } = a;
        return { ...inline, text: text! };
      }),
    );
    for (const file of replaced) this.host.forget?.(file);
    if (this.passed.size > 500) for (const id of [...this.passed].slice(0, 250)) this.passed.delete(id);
    return { attachments, decisions: more.length ? [...(decisions ?? []).filter((d) => !d.attachment), ...more] : decisions, covered };
  }

  /* ---------------------------------------------------- what was decided */

  /** After a message was checked: keep what was chosen, and say what was done without asking. */
  sent(result: { masked: readonly SecretMatch[]; covered: number }, decisions: readonly SecretDecision[] | undefined, masked: readonly string[]): void {
    const last = this.host.state.get<boolean>(MASK_KEY) === true;
    if (decisions?.some((d) => d.action === 'mask') && !last) void Promise.resolve(this.host.state.update(MASK_KEY, true)).catch(() => undefined);
    if (masked.length) {
      const add = hashValues(this.salt, [...masked]);
      const join = (a: readonly number[] | undefined, b: readonly number[] | undefined) => [...new Set([...(a ?? []), ...(b ?? [])])];
      this.maskedBefore = { salt: this.salt, hashes: [...new Set([...(this.maskedBefore?.hashes ?? []), ...add.hashes])].slice(-200), len: join(this.maskedBefore?.len, add.len), tags: join(this.maskedBefore?.tags, add.tags) };
    }
    const found = distinct(result.masked);
    if (found.length) this.note(`Masked ${countSecrets(found.map((m) => m.kind))}${last ? ', like last time' : ''}`, last);
    if (result.covered) this.note(`Covered ${result.covered} ${result.covered === 1 ? 'secret' : 'secrets'}`);
    this.told();
    this.host.refresh();
  }

  private note(text: string, again = false): void {
    this.notes = [...this.notes, { id: newId('note'), at: Date.now(), text, slot: this.slot, ...(again ? { again: true } : {}) }].slice(-30);
  }

  /** A new conversation has its id now: what was noted and chosen before belongs to it. */
  started(engine: EngineId, sessionId: string): void {
    const empty = `${engine}:`;
    if (this.notes.some((n) => n.slot === empty)) this.notes = this.notes.map((n) => (n.slot === empty ? { ...n, slot: `${engine}:${sessionId}` } : n));
    this.host.outputs?.adopt(engine, sessionId);
    this.host.refresh();
  }

  /** "Ask me again". */
  askAgain(): void {
    void Promise.resolve(this.host.state.update(MASK_KEY, undefined)).catch(() => undefined);
    this.maskedBefore = undefined;
    this.notes = this.notes.map((n) => ({ ...n, again: undefined }));
    this.host.refresh();
  }

  /** The line about an engine that cannot be checked was seen: once is enough. */
  told(): void {
    const engine = this.host.engine();
    const told = this.host.global.get<string[]>(TOLD_KEY) ?? [];
    if (told.includes(engine) || this.host.outputs?.coverageOf(engine)?.level !== 'none' || !this.host.outputs.on) return;
    void Promise.resolve(this.host.global.update(TOLD_KEY, [...told, engine])).catch(() => undefined);
  }

  /* ------------------------------------------------- when it cannot run */

  /** Ask Stop or Continue; `undefined` when the reply was stopped instead. */
  ask(question: { engine: EngineId; session?: string; what: string }): Promise<OutputChoice | undefined> {
    return new Promise((resolve) => {
      const id = newId('unchecked');
      this.waits.set(id, {
        ask: { id, engine: question.engine, sessionId: question.session, what: question.what },
        done: (c) => {
          this.waits.delete(id);
          resolve(c);
          this.host.refresh();
        },
      });
      this.host.refresh();
    });
  }

  answer(id: string, choice: OutputChoice): void {
    this.waits.get(id)?.done(choice === 'continue' ? 'continue' : 'stop');
  }

  /** The reply was stopped (or the window closes): nobody waits for the answer any more. */
  drop(engine?: EngineId, sessionId?: string): void {
    for (const w of [...this.waits.values()]) if (!engine || (w.ask.engine === engine && (!w.ask.sessionId || w.ask.sessionId === sessionId))) w.done(undefined);
  }

  /** "Turn on" and "Run it": another choice for this conversation. */
  choose(choice: OutputChoice | undefined): void {
    this.host.outputs?.setChoice(this.host.engine(), this.host.sessionId(), choice);
    this.host.refresh();
  }

  /** Before a message goes to an engine whose check should work and does not: Stop or Continue, once per conversation. */
  async mayGo(): Promise<boolean> {
    const o = this.host.outputs;
    const engine = this.host.engine();
    if (!o?.on || this.host.local() || o.coverageOf(engine)?.level !== 'failed') return true;
    const session = this.host.sessionId();
    const known = o.choice(engine, session);
    if (known === 'continue') return true;
    const setting = this.whenUnchecked();
    if (setting !== 'ask') return setting === 'continue';
    const choice = await this.ask({ engine, session, what: '' });
    // Stop is for this message: the next one asks again, when the check may work.
    if (choice === 'continue') o.setChoice(engine, session, 'continue');
    this.host.refresh();
    return choice === 'continue';
  }
}

/** Also one with its text at hand (a Word file, a copy of OpenHub's own): the file itself must not go along with a secret in it. */
const isFile = (a: Attachment) => a.kind === 'file' && !!a.path && !a.range && (a.text === undefined || !!a.fileType) && !a.dataUrl && a.mime !== 'application/x-directory' && !a.mime.startsWith('image/');

async function readFile(a: Pick<Attachment, 'path' | 'text'>): Promise<string | undefined> {
  if (a.text !== undefined) return a.text;
  try {
    const st = await fs.stat(a.path!);
    if (!st.isFile() || st.size > MAX_FILE) return undefined;
    const buf = await fs.readFile(a.path!);
    return buf.subarray(0, 8000).includes(0) ? undefined : buf.toString('utf8');
  } catch {
    return undefined;
  }
}

const distinct = <T extends { value: string }>(m: readonly T[]): T[] => [...new Map(m.map((x) => [x.value, x])).values()];
const bytesOf = (dataUrl: string): Uint8Array => new Uint8Array(Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'));
/** The copy stands for the picture; without the path no engine opens the file by itself. */
const coveredPicture = (png: Buffer): Pick<Attachment, 'dataUrl' | 'mime' | 'path' | 'size'> => ({ dataUrl: `data:image/png;base64,${png.toString('base64')}`, mime: 'image/png', path: undefined, size: png.length });
