import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { scanAdded } from '../../src/core/pushCheck';
import { scanSecrets } from '../../src/shared/secretScan';

/**
 * No file of this repository holds a key, not even a made-up one: GitGuardian reads every commit of
 * a pull request and turns its check red. The patterns are those of OpenHub's own check before a push.
 */
const ROOT = path.resolve(__dirname, '../..');
const HOW = 'Make the value when the test runs: testCertificate() for a certificate, otherwise in pieces ("gh" + "p_" + …). See "Secret scan before each commit" in CONTRIBUTING.md. Take it out of the commit too, not only out of the file: every commit is read.';

interface Found {
  file: string;
  line: number;
  kind: string;
}

/** Letters, digits and signs together: a password, and not a word, a variable or a path. */
const PASSWORD = /^(?=.*[A-Za-z])(?=.*\d)(?=.*[#@!%^&*+=~?])[^()[\]{}$<>\\]{8,}$/;

/**
 * The check before a push takes a value without quotes in source code for an expression. Here it is
 * also a password written into a text, as in 'Servers:\npassword: …', where `\n` ends a line.
 */
function scan(file: string, text: string): Found[] {
  const lines = text.split('\n').map((t, i) => ({ n: i + 1, text: t }));
  const inTexts = lines.filter((l) => /pass|pwd|secret|token|key|credential/i.test(l.text)).flatMap((l) =>
    scanSecrets(l.text.slice(0, 4000).replace(/\\[nrt]/g, '  '))
      .filter((m) => m.labelled && PASSWORD.test(m.value))
      .map((m) => ({ file, line: l.n, kind: m.kind })),
  );
  const all = [...scanAdded('', [{ file, lines }]).map(({ line, kind }) => ({ file, line, kind })), ...inTexts];
  return all.filter((f, i) => all.findIndex((g) => g.line === f.line) === i);
}

it('no file holds something that looks like a key', () => {
  // New files too, before they are committed.
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\0').filter(Boolean);
  expect(files.length).toBeGreaterThan(500);
  const found = files.flatMap((file) => {
    const full = path.join(ROOT, file);
    if (!existsSync(full) || !statSync(full).isFile()) return [];
    const bytes = readFileSync(full);
    return bytes.includes(0) || /package-lock\.json$|\.svg$/.test(file) ? [] : scan(file, bytes.toString('utf8'));
  });
  expect(found.map((f) => `${f.file}:${f.line}: ${f.kind}`), HOW).toEqual([]);
}, 30_000);

it('would have stopped what GitGuardian stopped', () => {
  const begin = '-----BEGIN ' + 'PRIVATE KEY-----';
  expect(scan('test/fixtures/tls/server-key.pem', `${begin}\nMIGHAgEAMBMG\n`)).toMatchObject([{ line: 1, kind: 'private key' }]);
  // #56: a password in the text of a made-up attachment.
  expect(scan('test/ui/suites/secrets.mjs', "text: '# Servers\\n\\npassword: " + 'Zt4#kLp9' + "wQx2v\\n'")).toHaveLength(1);
  // The same values in pieces, as the tests write them.
  expect(scan('a.test.ts', "const key = '-----BEGIN ' + 'PRIVATE KEY-----';\nconst text = `password: ${['Harbor', '4821'].join('#')}`;")).toEqual([]);
});
