import type { Engine, Logger, SecretStore } from '../core/engine';
import type { Vault } from '../core/vault';
import type { VaultCaller, VaultTool } from '../core/vaultBridge';
import { checkCall, runVaultCall } from '../core/vaultRequest';
import type { VaultCall } from '../core/vaultRequest';
import { newId } from '../core/ids';
import { checkText, maskChecked } from '../shared/secretCheck';
import type { CheckOptions } from '../shared/secretCheck';
import { maskText, replaceMatches, savedText } from '../shared/secretScan';
import type { SecretMatch } from '../shared/secretScan';
import type { SecretDecision, VaultAsk } from '../shared/vault';
import { bodyTitle, bytesText, lineChange } from '../shared/vault';
import type { Attachment, EngineId, ModelRef, PromptInput } from '../shared/types';
import { ENGINE_LABELS } from '../shared/types';

/** What the gate needs from the controller. */
export interface GateHost {
  log: Logger;
  secrets: SecretStore;
  vault: Vault;
  /** `opencodeHub.secrets.*` read now. */
  options(): CheckOptions & { check: boolean };
  /** "Not a secret" was chosen for this value: remember it (as a hash). */
  allow(value: string): Promise<void>;
  /** Whether a model runs on this computer (its messages are not checked). */
  isLocal(engine: EngineId, model: ModelRef | undefined): boolean;
  /** The placeholder a masked value becomes. It is made from the value, so the same value has the same one in a file or a command's output. */
  placeholder?(m: SecretMatch): string;
}

/** A message after the check: what goes on, and what happened on the way. */
export interface Prepared {
  text: string;
  attachments: Attachment[];
  /** Names saved from this message (for binding "This session" ones to the session). */
  saved: string[];
  /** Secrets the user did not decide on, masked here (a path without the card). */
  masked: SecretMatch[];
  /** Problems saving (a name taken, a bad site): the secret was masked instead. */
  problems: string[];
}

const OUTBOX = (id: string) => `opencodeHub.outbox.${id}`;
const MARK = (n: number) => `[SECRET #${n} kept for sending]`;
const MARK_RE = /\[SECRET #(\d+) kept for sending\]/g;

/**
 * The one check every model-bound text goes through (see "Secret check" in ARCHITECTURE).
 *
 * - `prepare` runs where a message is sent, queued, scheduled or steered: it applies what the
 *   user chose on the card (save, mask, send anyway) and masks whatever no choice covers.
 *   A message kept on disk (queue, Send later) holds markers instead of "send anyway" values;
 *   the values wait in Secret Storage until `restore`.
 * - `guard` wraps each engine, so every `sendPrompt`, `runCommand`, `steer`, `askAside` and
 *   `suggestTitle` is checked once more right before it leaves: anything that is still a
 *   secret and was not sent on purpose is masked. No path can skip it.
 */
export class SecretGate {
  /** Values the user chose to send as they are ("Send anyway"), in this window only. */
  private readonly sentAnyway = new Set<string>();

  constructor(private readonly host: GateHost) {}

  /** What a masked value becomes in a text for a model. */
  private mask(m: SecretMatch): string {
    return this.host.placeholder?.(m) ?? maskText(m);
  }

  private active(engine: EngineId, model: ModelRef | undefined): boolean {
    return this.host.options().check !== false && !this.host.isLocal(engine, model);
  }

  /** Saved values found verbatim (also when no pattern knows their shape), longest first. */
  private savedValues(): [string, string][] {
    return [...this.host.vault.knownValues()].filter(([, v]) => v.length >= 6).sort((a, b) => b[1].length - a[1].length);
  }

  /** Replace saved values with their reference: the agent uses the name, never the value. */
  private replaceSaved(text: string): string {
    let out = text;
    for (const [name, value] of this.savedValues()) out = out.split(value).join(savedText(name));
    return out;
  }

  /**
   * A text for a copy OpenHub keeps on disk (the last chat): masked always, whatever the settings
   * or a "Send anyway" say, with saved secrets by their names. Call `vault.values()` before.
   */
  forDisk(text: string): string {
    if (!text) return text;
    return this.replaceSaved(maskChecked(text, this.host.options()).text);
  }

  /** Apply the user's choices to a message. `store`: the id under which "send anyway" values wait (queued and scheduled messages). */
  async prepare(engine: EngineId, model: ModelRef | undefined, text: string, attachments: Attachment[], decisions: SecretDecision[] | undefined, ctx: { store?: string; session?: string } = {}): Promise<Prepared> {
    const out: Prepared = { text, attachments, saved: [], masked: [], problems: [] };
    if (!this.active(engine, model)) return out;
    await this.host.vault.values().catch(() => undefined);
    const byValue = new Map((decisions ?? []).filter((d) => d && typeof d.value === 'string' && d.value).map((d) => [d.value, d]));
    const kept: Record<string, string> = {};
    let marks = 0;
    const savedNames = new Map<string, string>();
    // "Not a secret" first: from here on the value is not found any more, here or in the last check.
    for (const d of byValue.values()) if (d.action === 'allow') await this.host.allow(d.value);
    const options = this.host.options();
    const one = async (input: string): Promise<string> => {
      const found = checkText(input, options);
      const parts: { m: SecretMatch; to: string }[] = [];
      for (const m of found) {
        const d = byValue.get(m.value);
        if (d?.action === 'save') {
          let name = savedNames.get(m.value);
          if (!name) {
            try {
              const e = await this.host.vault.save({ name: d.name ?? m.name, site: d.site ?? m.site ?? '', keep: d.keep === 'forever' ? 'forever' : 'session', session: ctx.session }, m.value);
              name = e.name;
              savedNames.set(m.value, name);
              out.saved.push(name);
            } catch (err) {
              out.problems.push(`${d.name ?? m.name}: ${err instanceof Error ? err.message : String(err)}`);
            }
          }
          parts.push({ m, to: name ? savedText(name) : this.mask(m) });
        } else if (d?.action === 'mask') parts.push({ m, to: this.mask(m) });
        else if (d?.action === 'send') {
          if (ctx.store) {
            const mark = MARK(++marks);
            kept[mark] = m.value;
            parts.push({ m, to: mark });
          } else {
            this.sentAnyway.add(m.value);
            parts.push({ m, to: m.value });
          }
        } else {
          out.masked.push(m);
          parts.push({ m, to: this.mask(m) });
        }
      }
      let next = input;
      for (const { m, to } of [...parts].sort((a, b) => b.m.start - a.m.start)) next = next.slice(0, m.start) + to + next.slice(m.end);
      return this.replaceSaved(next);
    };
    out.text = await one(text);
    out.attachments = await Promise.all(
      attachments.map(async (a) => {
        if (!a.text) return a;
        const checked = await one(a.text);
        // What the user lets through is not a reason to leave the file out, also while it waits as a mark.
        const same = Object.entries(kept).reduce((t, [mark, value]) => t.split(mark).join(value), checked) === a.text;
        if (same || !a.fileType) return { ...a, text: checked };
        // A document whose text had a secret: the file itself still has it, so neither the file nor its place goes along.
        const { path: _path, fileType: _type, ...inline } = a;
        return { ...inline, mime: 'text/plain', text: checked };
      }),
    );
    if (ctx.store && marks) await this.host.secrets.set(OUTBOX(ctx.store), JSON.stringify(kept));
    return out;
  }

  /** A queued or scheduled message is about to be sent: its "send anyway" values come back. */
  async restore(id: string, text: string, attachments: Attachment[], keep = false): Promise<{ text: string; attachments: Attachment[] }> {
    if (!MARK_RE.test(text) && !attachments.some((a) => a.text && new RegExp(MARK_RE.source).test(a.text))) return { text, attachments };
    let kept: Record<string, string> = {};
    try {
      kept = JSON.parse((await this.host.secrets.get(OUTBOX(id))) ?? '{}') as Record<string, string>;
    } catch {
      /* lost: the markers stay, and say so */
    }
    const put = (s: string) =>
      s.replace(new RegExp(MARK_RE.source, 'g'), (mark) => {
        const v = kept[mark];
        if (!v) return '[SECRET: removed; it was not kept after a restart]';
        this.sentAnyway.add(v);
        return v;
      });
    if (!keep) await this.host.secrets.delete(OUTBOX(id)).catch(() => undefined);
    return { text: put(text), attachments: attachments.map((a) => (a.text ? { ...a, text: put(a.text) } : a)) };
  }

  /** Forget what a removed queued or scheduled message kept. */
  async drop(id: string): Promise<void> {
    await this.host.secrets.delete(OUTBOX(id)).catch(() => undefined);
  }

  /** The last check, right before a text leaves for a model. */
  last(engine: EngineId, model: ModelRef | undefined, text: string): string {
    if (!text || !this.active(engine, model)) return text;
    const found = checkText(text, this.host.options()).filter((m) => !this.wasSentAnyway(m));
    const masked = found.length ? replaceMatches(text, found, (m) => this.mask(m)) : text;
    if (found.length) this.host.log.info(`Secret check: masked ${found.length} secret(s) (${[...new Set(found.map((m) => m.kind))].join(', ')}) in a request to ${ENGINE_LABELS[engine]}.`);
    return this.replaceSaved(masked);
  }

  /** In another text around it, a value that was sent on purpose can be found a little longer or shorter. */
  private wasSentAnyway(m: SecretMatch): boolean {
    if (this.sentAnyway.has(m.value)) return true;
    return !!m.uncertain && [...this.sentAnyway].some((v) => v.includes(m.value) || (m.value.includes(v) && m.value.length - v.length < 8));
  }

  private lastInput<T extends PromptInput>(engine: EngineId, input: T): T {
    return { ...input, text: this.last(engine, input.model, input.text), attachments: input.attachments.map((a) => (a.text ? { ...a, text: this.last(engine, input.model, a.text) } : a)) };
  }

  /** The engine as the controller and its helpers see it: every text it is handed is checked last. */
  guard(engine: Engine): Engine {
    const last = (text: string, model: ModelRef | undefined) => this.last(engine.id, model, text);
    const lastInput = <T extends PromptInput>(input: T) => this.lastInput(engine.id, input);
    const wrapped: Partial<Engine> = {
      sendPrompt: (sessionId, input) => engine.sendPrompt(sessionId, lastInput(input)),
      runCommand: (sessionId, name, args, input) => engine.runCommand(sessionId, name, last(args, input.model), lastInput(input)),
    };
    if (engine.steer) wrapped.steer = (sessionId, input) => engine.steer!(sessionId, lastInput(input));
    if (engine.askAside) wrapped.askAside = (sessionId, request, signal) => engine.askAside!(sessionId, { ...request, text: last(request.text, request.model), transcript: request.transcript === undefined ? undefined : last(request.transcript, request.model) }, signal);
    if (engine.suggestTitle) wrapped.suggestTitle = (sessionId, request, signal) => engine.suggestTitle!(sessionId, { ...request, text: last(request.text, request.model), system: request.system === undefined ? undefined : last(request.system, request.model) }, signal);
    return new Proxy(engine, {
      get(target, prop) {
        if (typeof prop === 'string' && prop in wrapped) return wrapped[prop as keyof Engine];
        const v = Reflect.get(target, prop, target);
        return typeof v === 'function' ? v.bind(target) : v;
      },
    });
  }
}

/* ------------------------------------------------------------ the tool calls */

export interface BrokerHost {
  log: Logger;
  vault: Vault;
  /** The conversation a call belongs to (`engine:session`): the caller's own, else the open one of that engine. */
  sessionOf(caller: VaultCaller): string | undefined;
  /** Show the approval card and wait for the answer. */
  ask(ask: VaultAsk, detail: { before?: string; body?: string }, signal: AbortSignal): Promise<'once' | 'deny'>;
  /** A request was made (for the Saved secrets panel's "last used"). */
  used(name: string): void;
  fetch?: typeof fetch;
}

/** Runs `openhub_request` and `openhub_saved_secrets` for every engine, with the user's approval rules. */
export class VaultBroker {
  /** `secret|session`: reads of the site were allowed in that conversation. */
  private readsAllowed = new Set<string>();
  /** The last GET answer per address and secret, for the size of a later change. */
  private lastRead = new Map<string, string>();
  /** Tests point this at a fetch that trusts their own HTTPS server. Production leaves it unset. */
  fetchImpl: typeof fetch | undefined;

  constructor(private readonly host: BrokerHost) {}

  /** Removing a secret also forgets what was allowed for it. */
  forget(name: string): void {
    for (const k of [...this.readsAllowed]) if (k.startsWith(`${name}|`)) this.readsAllowed.delete(k);
    for (const k of [...this.lastRead.keys()]) if (k.startsWith(`${name}|`)) this.lastRead.delete(k);
  }

  async call(caller: VaultCaller, tool: VaultTool, args: Record<string, unknown>, signal: AbortSignal): Promise<{ text: string; isError: boolean }> {
    const session = this.host.sessionOf(caller);
    const usable = this.host.vault.list().filter((e) => this.host.vault.usableBy(e, session));
    if (tool === 'openhub_saved_secrets') {
      if (!usable.length) return { text: 'No secrets are saved for agents in OpenHub.', isError: false };
      return { text: usable.map((e) => `${e.name}: only for https://${e.site}`).join('\n'), isError: false };
    }
    const call: VaultCall = {
      secret: String(args.secret ?? ''),
      method: String(args.method ?? 'GET').toUpperCase(),
      url: String(args.url ?? ''),
      headers: args.headers && typeof args.headers === 'object' ? Object.fromEntries(Object.entries(args.headers as Record<string, unknown>).map(([k, v]) => [k, String(v)])) : undefined,
      body: typeof args.body === 'string' ? args.body : args.body !== undefined && args.body !== null ? JSON.stringify(args.body) : undefined,
    };
    const entry = usable.find((e) => e.name === call.secret);
    if (!entry) return { text: `There is no saved secret called "${call.secret}" this conversation can use. Saved: ${usable.map((e) => e.name).join(', ') || 'none'}.`, isError: true };
    const value = await this.host.vault.value(entry.name);
    if (!value) return { text: `The value of ${entry.name} could not be read from VS Code's secret storage.`, isError: true };
    let url: URL | undefined;
    try {
      url = new URL(call.url);
    } catch {
      /* runVaultCall says what is wrong */
    }
    const read = call.method === 'GET' || call.method === 'HEAD';
    const readKey = `${entry.name}|${session ?? caller.engine}`;
    const where = url ? `${url.protocol}//${url.host}${url.pathname}` : call.url;
    const urlKey = `${entry.name}|${where}`;
    let allowedNote = '';
    // The address is checked before anyone is asked: a wrong site or http never reaches the card.
    const checked = checkCall(call, entry.site);
    if ('problem' in checked) return { text: checked.problem, isError: true };
    if (read && this.readsAllowed.has(readKey)) allowedNote = ' (allowed: reading this site was allowed earlier in this conversation)';
    else {
      const before = read ? undefined : this.lastRead.get(urlKey);
      const ask: VaultAsk = {
        id: newId('vault'),
        secret: entry.name,
        site: entry.site,
        method: call.method,
        path: url ? url.pathname + url.search : call.url,
        kind: read ? 'read' : 'change',
        summary: read ? `Agent wants to read ${entry.site} using ${entry.name}.` : changeSummary(call, before),
        hasBody: !read && !!call.body,
        engine: caller.engine,
        ...(this.readsAllowed.has(readKey) ? { readAllowed: true } : {}),
      };
      const answer = await this.host.ask(ask, { before, body: call.body }, signal);
      if (answer !== 'once') return { text: `The user did not allow this ${read ? 'read' : 'change'} (${call.method} ${entry.site}). Do not try again unless they ask you to.`, isError: true };
      if (read) this.readsAllowed.add(readKey);
    }
    const r = await runVaultCall(call, entry, value, { fetch: this.fetchImpl ?? this.host.fetch, signal });
    this.host.used(entry.name);
    if (read && call.method === 'GET' && r.status && r.status < 300 && r.body !== undefined) {
      this.lastRead.set(urlKey, r.body);
      if (this.lastRead.size > 50) this.lastRead.delete(this.lastRead.keys().next().value!);
    }
    this.host.log.info(`Saved secret ${entry.name}: ${call.method} ${entry.site} → ${r.status ?? 'failed'}`);
    return { text: allowedNote ? `${r.text.split('\n')[0]}${allowedNote}\n${r.text.split('\n').slice(1).join('\n')}` : r.text, isError: r.isError };
  }
}

/** "Updates the page Release notes: +34 lines, −6 lines." */
export function changeSummary(call: VaultCall, before: string | undefined): string {
  const verb = call.method === 'DELETE' ? 'Deletes' : call.method === 'POST' ? 'Creates' : 'Updates';
  const title = bodyTitle(call.body) ?? (before ? bodyTitle(before) : undefined);
  const what = title ? `${verb} the page ${title}` : `${verb} ${call.method === 'POST' ? 'something at' : ''} this address`.replace(/\s+/g, ' ');
  if (call.method === 'DELETE') return `${what}.`;
  if (before !== undefined && call.body !== undefined) {
    const { added, removed } = lineChange(prettyBody(before), prettyBody(call.body));
    return `${what}: +${added} lines, −${removed} lines.`;
  }
  return `${what}: ${bytesText(Buffer.byteLength(call.body ?? ''))}.`;
}

/** JSON is compared line by line once it is laid out, so a one-line body still counts lines. */
export function prettyBody(s: string): string {
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
}
