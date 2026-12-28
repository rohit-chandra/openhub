import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without types
import { badge, downloads } from '../../scripts/downloads.mjs';

const release = (...assets: [string, number][]) => ({ assets: assets.map(([name, download_count]) => ({ name, download_count })) });

describe('the downloads badge', () => {
  it('counts OpenHub, and neither checksums nor OpenHub Voice', () => {
    expect(downloads([release(['openhub-0.56.0.vsix', 3], ['openhub-0.56.0.vsix.sha256', 50], ['openhub.vsix', 4]), release(['opencode-hub-0.18.1.vsix', 10], ['opencode-hub-0.18.1.vsix.sha256', 9]), release(['openhub-voice-win32-x64-0.4.0.vsix', 100], ['SHA256SUMS.txt', 5]), release()])).toBe(17);
  });
  it('is in the form shields.io reads', () => {
    expect(badge(170)).toEqual({ schemaVersion: 1, label: 'downloads', message: '170', color: 'e8c547' });
    expect([999, 1000, 1234, 25_000, 1_250_000].map((n) => badge(n).message)).toEqual(['999', '1k', '1.2k', '25k', '1.3M']);
  });
  it('is read by the README from where the workflow puts it', () => {
    expect(readFileSync('README.md', 'utf8')).toContain(`https://img.shields.io/endpoint?url=${encodeURIComponent('https://raw.githubusercontent.com/rohit-chandra/openhub/badges/downloads.json')}`);
    expect(readFileSync('.github/workflows/downloads-badge.yml', 'utf8')).toMatch(/orphan badges[\s\S]*downloads\.json[\s\S]*push --quiet --force origin badges/);
  });
});
