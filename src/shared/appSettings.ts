/**
 * What an agent may do with OpenHub when the user asks it to: which settings it changes at once,
 * which need a click of the user, and which only the user's own hands change. The same for every
 * engine. Pure; no `vscode`, no Node.
 */
import type { EngineId } from './types';

/**
 * `now`: a matter of taste, changed at once and said, with Undo. `ask`: it touches safety, money or
 * what is kept, so the user clicks first, also in Auto mode. `open`: a key, an address code or
 * messages go to, or a program that is started; the agent only opens the place.
 */
export type SettingLevel = 'now' | 'ask' | 'open';

/** Every setting whose name begins so; the longest one counts. A unit test holds the list against `package.json`. */
export const SETTING_LEVELS: Record<string, SettingLevel> = {
  defaultEngine: 'now',
  'opencode.': 'open',
  keepAwake: 'now',
  secrets: 'ask',
  approvals: 'ask',
  'sessions.keepDays': 'ask',
  'sessions.autoName': 'now',
  suggestNext: 'now',
  'worktrees.folder': 'now',
  'claudeCode.path': 'open',
  'claudeCode.auth': 'ask',
  'claudeCode.permissionMode': 'ask',
  'claudeCode.keepProcess': 'now',
  'claudeCode.models': 'now',
  'codex.path': 'open',
  'codex.auth': 'ask',
  'codex.sandbox': 'ask',
  'codex.stream': 'now',
  'codex.models': 'now',
  'grok.path': 'open',
  'grok.auth': 'ask',
  'grok.models': 'now',
  'environment.clean': 'ask',
  protectedFiles: 'ask',
  commandGuard: 'ask',
  carefulAuto: 'ask',
  'git.aiAttribution': 'now',
  'git.attributionPatterns': 'now',
  'git.checkPullRequests': 'now',
  'git.secretCheckBeforePush': 'ask',
  providers: 'open',
  'mcp.servers': 'open',
  'promptCaching.keepOn': 'ask',
  'localModels.contextLength': 'open',
  'localModels.loadWhileTyping': 'now',
  avatar: 'now',
  winterLook: 'now',
  usage: 'now',
  notifications: 'now',
  systemPrompt: 'ask',
  'direct.maxContextTokens': 'now',
  editor: 'now',
  chat: 'now',
  'plan.openAsDocument': 'now',
  'design.auto': 'now',
  'changes.cardStartsOpen': 'now',
  'fileLinks.open': 'now',
  agentHelpers: 'now',
  // It runs the project's code after every change, without asking again.
  'agentHelpers.checkWork': 'ask',
  'lessons.sync': 'ask',
  'agentTools.code': 'now',
  'agentTools.app': 'now',
  'agentTools.openhub': 'now',
  'agentTools.appHosts': 'ask',
  'agentTools.chromePath': 'open',
  'backup.model': 'open',
  budget: 'ask',
  'budget.perProvider': 'open',
  'tests.offerFix': 'now',
  'goal.check': 'ask',
  dictation: 'now',
  'dictation.source': 'ask',
  'dictation.byok': 'open',
};

export function levelOf(key: string): SettingLevel {
  let best = '';
  for (const k of Object.keys(SETTING_LEVELS)) if ((key === k || key.startsWith(k.endsWith('.') ? k : `${k}.`)) && k.length > best.length) best = k;
  // Not in the list: nobody has thought about it yet.
  return best ? SETTING_LEVELS[best] : 'open';
}

/** Values from careful to loose, for the settings the user is asked about: going back to a more careful one needs no click. */
const CAREFUL: Record<string, readonly unknown[]> = {
  approvals: ['ask', 'auto'],
  'claudeCode.permissionMode': ['plan', 'default', 'acceptEdits', 'bypassPermissions'],
  'codex.sandbox': ['read-only', 'workspace-write', 'danger-full-access'],
  'secrets.check': [true, false],
  'secrets.checkPictures': [true, false],
  'secrets.checkOutput': [true, false],
  'secrets.whenUnchecked': ['stop', 'ask', 'continue'],
  'secrets.whenSending': ['always', 'once'],
  'environment.clean': [true, false],
  'protectedFiles.enabled': [true, false],
  'commandGuard.enabled': [true, false],
  carefulAuto: [true, false],
  'git.secretCheckBeforePush': [true, false],
  'budget.askAtLimit': [true, false],
  'lessons.sync': [false, true],
  'agentHelpers.checkWork': [false, true],
};
export function moreCareful(key: string, from: unknown, to: unknown): boolean {
  const order = CAREFUL[key];
  if (!order) return false;
  const [a, b] = [order.indexOf(from), order.indexOf(to)];
  return a >= 0 && b >= 0 && b <= a;
}

/** What turning a safeguard down means, in the words of the card. */
const MEANS: Record<string, string> = {
  approvals: 'Agents then run commands without asking you.',
  'claudeCode.permissionMode': 'This decides what Claude Code does without asking you.',
  'codex.sandbox': 'This decides what Codex can reach on this computer.',
  'secrets.check': 'Your messages are then sent without looking for keys and passwords.',
  'secrets.checkPictures': 'Pictures are then sent without looking for keys and passwords.',
  'secrets.checkOutput': 'Agents can then read keys and passwords in your files.',
  'environment.clean': 'Agents then see the keys in your environment.',
  'protectedFiles.enabled': 'Agents can then open .env and key files.',
  'protectedFiles.patterns': 'This decides which files agents cannot open.',
  'commandGuard.enabled': 'Commands that delete a lot then run without a warning.',
  carefulAuto: 'In Auto mode agents then also send, publish and install without asking after they read a web page.',
  'git.secretCheckBeforePush': 'Agents can then push commits that hold a key.',
  'sessions.keepDays': 'Older chats are deleted when VS Code starts.',
  'lessons.sync': 'Your memory then goes through VS Code Settings Sync.',
  'claudeCode.auth': 'This decides whether your plan or your API key pays.',
  'codex.auth': 'This decides whether your plan or your API key pays.',
  'grok.auth': 'This decides whether your plan or your API key pays.',
  systemPrompt: 'Sent with every message of Direct BYOK and Copilot.',
  'agentHelpers.checkWork': 'Your tests and lint then run after each change, without asking.',
  'goal.check': 'OpenHub runs this command during /goal.',
  'dictation.source': 'This decides whether your voice leaves this computer.',
};
export const meansOf = (key: string): string => MEANS[key] ?? (key.startsWith('budget') ? 'This changes what you are willing to spend.' : 'The agent asked for this.');

/** What `package.json` says about a setting. */
export interface SettingInfo {
  type?: string | string[];
  enum?: unknown[];
  default?: unknown;
  minimum?: number;
  maximum?: number;
  items?: { type?: string };
  description?: string;
  markdownDescription?: string;
}
export type SettingInfos = Record<string, SettingInfo>;

/** The settings of a `package.json`, without `opencodeHub.`. */
export function settingsOf(pkg: { contributes?: { configuration?: { properties?: SettingInfos } | { properties?: SettingInfos }[] } }): SettingInfos {
  const all = [pkg.contributes?.configuration ?? []].flat().flatMap((c) => Object.entries(c.properties ?? {}));
  return Object.fromEntries(all.map(([k, v]) => [k.replace(/^opencodeHub\./, ''), v]));
}

/** "Notifications: sound", the way VS Code's settings name it. */
export function labelOf(key: string): string {
  const words = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  const parts = key.split('.').map(words);
  const last = parts.pop()!;
  const head = parts.join(' ');
  const t = head ? `${head}: ${last}` : last;
  return (t[0].toUpperCase() + t.slice(1)).replace(/\bbyok\b/gi, 'BYOK').replace(/^Mcp\b/, 'MCP').replace(/^Opencode\b/, 'opencode').replace(/\bhtml\b/, 'HTML');
}

/** The words of the chat's own buttons for a value. */
export function valueText(v: unknown): string {
  if (v === true) return 'on';
  if (v === false) return 'off';
  if (v === '' || v === undefined || v === null || (Array.isArray(v) && !v.length)) return 'empty';
  const t = typeof v === 'string' ? v : Array.isArray(v) ? v.join(', ') : JSON.stringify(v);
  return t.length > 60 ? `${t.slice(0, 59)}…` : t;
}

/** What an agent wrote as a value of this setting; throws, in words for the agent, when it cannot be one. */
export function readValue(key: string, info: SettingInfo, raw: string): unknown {
  const t = raw.trim();
  const type = Array.isArray(info.type) ? info.type[0] : info.type;
  if (info.enum?.length) {
    const hit = info.enum.find((e) => String(e).toLowerCase() === t.toLowerCase());
    if (hit === undefined) throw new Error(`${key} is one of: ${info.enum.join(', ')}.`);
    return hit;
  }
  if (type === 'boolean') {
    if (/^(?:true|on|yes|1|enabled?)$/i.test(t)) return true;
    if (/^(?:false|off|no|0|disabled?)$/i.test(t)) return false;
    throw new Error(`${key} is true or false.`);
  }
  if (type === 'number' || type === 'integer') {
    const n = Number(t);
    if (!t || !Number.isFinite(n) || (info.minimum !== undefined && n < info.minimum) || (info.maximum !== undefined && n > info.maximum) || (type === 'integer' && !Number.isInteger(n)))
      throw new Error(`${key} is a number${info.minimum !== undefined ? ` from ${info.minimum}` : ''}${info.maximum !== undefined ? ` to ${info.maximum}` : ''}.`);
    return n;
  }
  if (type === 'array') {
    let list: unknown;
    try {
      list = JSON.parse(t);
    } catch {
      list = t.split(/\n|,\s*/).map((x) => x.trim()).filter(Boolean);
    }
    if (!Array.isArray(list)) throw new Error(`${key} is a list. Give the whole new list as JSON.`);
    const kind = info.items?.type ?? 'string';
    const out = list.map((x) => (kind === 'number' ? Number(x) : x));
    if (!out.every((x) => typeof x === kind && !(typeof x === 'number' && Number.isNaN(x)))) throw new Error(`${key} is a list of ${kind}s. Give the whole new list as JSON.`);
    return out;
  }
  if (type === 'string') return t;
  throw new Error(`${key} cannot be changed here.`);
}

/** Panels of the chat an agent can open for the user, by the words for them. */
export const PANELS = ['sessions', 'mcp', 'usage', 'models', 'bookmarks', 'notifications', 'changes', 'secrets', 'protected', 'dictation', 'git', 'agentSetup', 'promptSize', 'helpers', 'localModels', 'feedback'] as const;
export type AppPanel = (typeof PANELS)[number];

export interface AppChange {
  key: string;
  label: string;
  from: unknown;
  to: unknown;
}

/** What an agent asked of OpenHub, as the chat shows it. */
export interface AppView {
  /** Done in this reply, with Undo. */
  done?: { engine: EngineId; sessionId: string; changes: AppChange[] };
  /** Waits for a click. */
  ask?: { id: string; engine: EngineId; kind: 'set' | 'forget'; title: string; note: string; yes: string; no: string };
  /** Something only the user does: where. */
  place?: { engine: EngineId; sessionId: string; text: string; label: string; key: string };
}

export type AppAction = { kind: 'appYes'; id: string } | { kind: 'appNo'; id: string } | { kind: 'appUndo' } | { kind: 'appOpen' };
