#!/usr/bin/env node
// How often OpenHub itself was downloaded from GitHub's releases: its .vsix files, under its old
// name too, and neither their checksums nor OpenHub Voice. GitHub's own total counts all of them.
//   node scripts/downloads.mjs <file>   writes what the README's badge shows (shields.io's "endpoint" format)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** `openhub.vsix` (the Download button), `openhub-0.56.0.vsix`, `opencode-hub-0.18.1.vsix`; not `openhub-voice-win32-x64-0.4.0.vsix`. */
const OPENHUB = /^(?:openhub|opencode-hub)(?:-\d+\.\d+\.\d+)?\.vsix$/;

/** `releases`: as GitHub's API gives them. */
export const downloadsOf = (release) => (release.assets ?? []).filter((a) => OPENHUB.test(a.name)).reduce((sum, a) => sum + a.download_count, 0);
export const downloads = (releases) => releases.reduce((sum, r) => sum + downloadsOf(r), 0);

const short = (n) => (n < 1000 ? String(n) : n < 999_950 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`);
export const badge = (count) => ({ schemaVersion: 1, label: 'downloads', message: short(count), color: 'e8c547' });

/** Every release: GitHub gives a hundred at a time. */
export async function allReleases(repo, headers = {}) {
  const out = [];
  for (let page = 1; ; page++) {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = await res.json();
    out.push(...list);
    if (list.length < 100) return out;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const token = process.env.GITHUB_TOKEN;
  const count = downloads(await allReleases('rohit-chandra/openhub', { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) }));
  // No download at all means that something was not read right: the badge keeps its last number.
  if (!count) throw new Error('GitHub named no downloads.');
  writeFileSync(process.argv[2], `${JSON.stringify(badge(count))}\n`);
  console.log(`${count} downloads`);
}
