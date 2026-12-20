// Types for the helpers in skills-scout.mjs, so the unit tests type-check.
export interface TreeEntry {
  path: string;
  type: string;
  sha?: string;
  mode?: string;
  size?: number;
}
export interface TreeAnswer {
  sha?: string;
  tree?: TreeEntry[];
  truncated?: boolean;
}
export interface SourceEntry {
  id: string;
  kind: string;
  /** The folder in the repository; '' is its root. */
  path: string;
}
export interface Source {
  repo: string;
  label?: string;
  entries: SourceEntry[];
}
export interface RepoState {
  /** `pathKey` of every skill folder the repository had at the last issue. */
  seen: string[];
  /** Ids of catalog entries already reported as moved or removed. */
  gone: string[];
}
export interface State {
  v: 1;
  repos: Record<string, RepoState>;
}
export interface NewSkill {
  path: string;
  name: string;
  installs?: number;
  description?: string;
}
export interface GoneEntry {
  id: string;
  path: string;
  movedTo?: string;
}
export interface RepoResult {
  repo: string;
  label?: string;
  branch: string;
  fullName?: string;
  archived: boolean;
  complete: boolean;
  inCatalog: number;
  total: number;
  shown: NewSkill[];
  more: number;
  moreUnder: string;
  leftOut: number;
  gone: GoneEntry[];
}
export interface RepoTree {
  branch: string;
  sha: string;
  entries: TreeEntry[];
  complete: boolean;
  fullName?: string;
  archived?: boolean;
}
export interface ScoutIo {
  tree(repo: string): Promise<RepoTree>;
  skillMd(repo: string, sha: string, folder: string): Promise<string>;
  installs?: (repo: string) => Promise<Map<string, number> | null>;
}
export interface PickRule {
  note?: string;
  leaveOut?: RegExp;
  leaveOutLabel?: string;
  skipPath?: RegExp;
  prefer?: RegExp;
}
export interface Counts {
  asked: number;
  read: number;
}
export const MARKER: string;
export const LABEL: string;
export const CAP: number;
export const BODY_LIMIT: number;
export const EXTRA_REPOS: string[];
export const PICK_RULES: Record<string, PickRule>;
export function plain(text: unknown, max?: number): string;
export function urlPath(p: string): string;
export function parseFrontmatter(md: string | undefined): { name?: string; description?: string };
export function parseCollections(ts: string): { id: string; label: string; repo: string }[];
export function watchedRepos(catalog: { entries?: { id: string; kind: string; source?: { repo?: string; path?: string } }[] }, collections?: { label: string; repo: string }[], extra?: string[]): Source[];
export function skillFolders(entries: TreeEntry[] | undefined): string[];
export function candidateFolders(repo: string, folders: string[]): string[];
export function walkTree(getTree: (sha: string, recursive: boolean) => Promise<TreeAnswer>, ref: string, budget?: number): Promise<{ sha?: string; entries: TreeEntry[]; complete: boolean; requests: number }>;
export function pathKey(p: string): string;
export function readMarker(body: string | undefined): State;
export function writeMarker(state: State): string;
export function parseInstalls(json: unknown): Map<string, number>;
export function diffRepo(input: { source: Source; folders: string[]; complete?: boolean; prev?: Partial<RepoState>; installs?: Map<string, number> | null }): { listed: NewSkill[]; leftOut: number; gone: GoneEntry[]; next: RepoState };
export function byUse(a: NewSkill, b: NewSkill): number;
export function scout(input: { sources: Source[]; state?: State; io: ScoutIo; cap?: number }): Promise<{ results: RepoResult[]; next: State; problems: string[]; counts: Counts }>;
export function commonFolder(paths: string[]): string;
export function renderIssue(input: { results: RepoResult[]; date: string; problems?: string[]; counts?: Counts; cap?: number; descriptionMax?: number; docs?: string }): { title: string; body: string } | null;
export function buildIssue(input: { results: RepoResult[]; next: State; date: string; problems?: string[]; counts?: Counts; cap?: number; docs?: string }): { title: string; body: string } | null;
