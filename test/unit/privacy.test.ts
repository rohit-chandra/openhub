import { readdirSync, readFileSync, statSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Sessions stay on the user's computer. The extension has no code that could send one
 * anywhere: the only places that make a network request at all are the ones that talk to the
 * engine the user chose (the local opencode server, the model endpoint of Direct BYOK, an MCP
 * server the user configured). This test fails when a request appears anywhere else, so a
 * change that could carry a conversation off the machine cannot slip in unnoticed.
 */
const MAY_REQUEST = [
  // The opencode server the extension started on 127.0.0.1 (or the one the user pointed it at).
  'src/engines/opencode/client.ts',
  'src/engines/opencode/engine.ts',
  'src/engines/opencode/server.ts',
  // The model endpoint the user configured for Direct BYOK.
  'src/engines/direct/wire.ts',
  // The same for a model of Ollama with a context length of the user's choice: Ollama's own chat API.
  'src/engines/direct/ollama.ts',
  // "Local models": Ollama and LM Studio at the address the user has for them (by default 127.0.0.1),
  // when the user opens the sheet or uses one of their models. Which models there are, load, unload.
  'src/core/localRuntimes.ts',
  // Claude Code's permission prompts: a request to the extension's own listener on 127.0.0.1.
  'src/engines/cli/claudeApprover.ts',
  // Signing in to an MCP server: is Claude Code still listening for the browser on this computer? Connects to its
  // port on localhost, sends nothing.
  'src/engines/cli/claudeMcp.ts',
  // The check of what agents read: opencode's plugin and Codex's hook program ask the extension's own listener on 127.0.0.1.
  'src/engines/opencode/checkPlugin.ts',
  'src/filter/hook.ts',
  'src/filter/run.ts',
  // Agent setup, only when the user clicks Install or Update: GitHub's archive of a commit pinned in
  // the shipped catalog (codeload.github.com). No account, no token, nothing about the user.
  'src/core/skillDownload.ts',
];

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : [];
  });

describe('privacy: where the extension can make a network request', () => {
  const files = [...walk('src'), ...walk('webview/src')].map((f) => f.split(path.sep).join('/'));
  // This file takes these functions away from the pages a model writes, so it has to name them.
  const REMOVES = 'webview/src/visual/prelude.ts';
  const requesting = files.filter((f) => f !== REMOVES && /(?<![.\w])(?<!private )(?<!async )fetch\(|https?\.request\(|https?\.get\(|new WebSocket\(|XMLHttpRequest|sendBeacon|new EventSource\(|\bnet\.connect\(/.test(readFileSync(f, 'utf8')));

  it('only the code that talks to the chosen engine does', () => {
    expect(requesting.sort()).toEqual([...MAY_REQUEST].sort());
  });

  it('the chat view itself never does: it only talks to the extension', () => {
    expect(requesting.filter((f) => f.startsWith('webview/'))).toEqual([]);
  });

  it('the sealed frame for live visuals names the network functions only to remove them', () => {
    expect(readFileSync(REMOVES, 'utf8')).not.toMatch(/(?<![.\w])fetch\(|new (WebSocket|EventSource|XMLHttpRequest)\(|sendBeacon\(/);
  });

  it('session storage does not: conversations are files on this computer', () => {
    for (const f of ['src/core/localSessions.ts', 'src/core/localEngine.ts', 'src/engines/cli/cliHistory.ts', 'src/core/usageLedger.ts']) {
      const code = readFileSync(f, 'utf8');
      expect(code, f).not.toMatch(/fetch\(|https?:\/\/|node:https?|node:net/);
    }
  });

  it('agent setup downloads only GitHub archives of pinned commits, and nothing else talks to the network', () => {
    const code = readFileSync('src/core/skillDownload.ts', 'utf8');
    const urls = [...code.matchAll(/https?:\/\/[^\s`'"]+/g)].map((m) => m[0]);
    expect(urls).toEqual(['https://codeload.github.com/${repo}/tar.gz/${commit}']);
    for (const f of ['src/core/skillInstaller.ts', 'src/core/skillArchive.ts', 'src/core/skillLoader.ts', 'src/core/mcpInstall.ts', 'src/ui/agentSetup.ts']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/fetch\(|node:https?|node:net/);
    }
  });

  // v0.44.0 was published without vaultServer.js and prePush.js. Every test runs from this folder, where they are.
  it('everything the build makes is in the package', () => {
    const shipped = new Set(readFileSync('.vscodeignore', 'utf8').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('!')).map((l) => l.slice(1)));
    const made = [...readFileSync('scripts/build.mjs', 'utf8').matchAll(/['"`](dist\/[\w.-]+\.(?:js|css|wasm|gz|txt))['"`]/g)].map((m) => m[1]);
    const used = readFileSync('src/extension.ts', 'utf8').match(/'dist', '[\w.]+'/g)?.map((m) => m.replace("'dist', '", 'dist/').slice(0, -1)) ?? [];
    expect(made.length).toBeGreaterThan(12);
    expect([...new Set([...made, ...used])].filter((f) => !shipped.has(f))).toEqual([]);
  });

  // Besides code: KaTeX's fonts (woff2), with which math in replies is drawn, and the picture reader's recogniser and its English data.
  it('the package ships code and documentation only', () => {
    const allowed = readFileSync('.vscodeignore', 'utf8').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('!'));
    for (const line of allowed) expect(line).toMatch(/^!(package\.json|README\.md|CHANGELOG\.md|LICENSE|dist\/[\w.]+\.(js|css|txt)|dist\/reader\.wasm|dist\/reader-eng\.gz|dist\/katex-fonts\/\*\.woff2|media\/[\w/*.-]+\.(png|svg|md))$/);
  });
});
