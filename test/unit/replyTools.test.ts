import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { claudeMcpConfigs, claudeToolSearch, codexMcpConfigs, installedSkills, instructionFiles, opencodeMcpConfigs } from '../../src/core/promptSources';
import { backupTarget, billingLine } from '../../src/shared/backup';
import { resetTime, stoppedBy } from '../../src/shared/limits';
import { engineTokens, projectOff, sumParts } from '../../src/shared/promptSize';
import type { PromptPart } from '../../src/shared/promptSize';
import { NORMAL_RUN, runLabel, runLine, runOptions, withRunLine, withoutRunLine } from '../../src/shared/runOptions';
import { fixRequest, parseFindings, reviewRequest } from '../../src/shared/secondOpinion';
import { firstRead } from '../../src/ui/promptSize';

describe('say how far to go', () => {
  const polished = { ...NORMAL_RUN, depth: 'polished', time: '1h', tests: 'none' } as const;

  it('adds nothing on Normal and one line otherwise', () => {
    expect(withRunLine('Add retry', NORMAL_RUN)).toBe('Add retry');
    expect(runLabel(NORMAL_RUN)).toBe('Normal');
    expect(withRunLine('Add retry', polished)).toBe('Add retry\n\nThis is final work: review it once yourself before you finish. Aim for about 1 hour. Do not run tests.');
    expect(runLabel(polished)).toBe('Polished, 1 hour, no tests');
  });

  it('replaces the line of a message that is taken back, and never adds it twice', () => {
    const once = withRunLine('Add retry', polished);
    expect(withRunLine(once, polished)).toBe(once);
    expect(withRunLine(once, { ...NORMAL_RUN, depth: 'quick' })).toBe('Add retry\n\nA quick first pass is enough.');
    expect(withoutRunLine('Add retry\nDo not run tests. Really.')).toBe('Add retry\nDo not run tests. Really.');
  });

  it('leaves commands alone, but not paths', () => {
    for (const t of ['/review main', '/compact', '!npm test', '  !ls']) expect(withRunLine(t, polished)).toBe(t);
    expect(withRunLine('/usr/bin is full', polished)).toContain(runLine(polished));
  });

  it('checks what comes from storage or the webview', () => {
    expect(runOptions({ depth: 'huge', time: '10m', keep: 'yes' })).toEqual({ ...NORMAL_RUN, time: '10m' });
    expect(runOptions(undefined)).toEqual(NORMAL_RUN);
  });
});

describe('plan limits and outages', () => {
  const now = new Date(2026, 11, 21, 18, 0).getTime();
  it.each([
    ['Claude AI usage limit reached|1766300000', 'limit'],
    ["You've hit your session limit · resets 9pm", 'limit'],
    ["You've hit your usage limit. Upgrade to Pro or try again at 9:05 PM.", 'limit'],
    ['exceeded retry limit, last status: 429 Too Many Requests', 'limit'],
    ['You exceeded your current quota, please check your plan and billing details.', 'limit'],
    ['API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}', 'outage'],
    ['OpenAI request failed (503): Service Unavailable.', 'outage'],
    ['Selected model is at capacity. Please try a different model.', 'outage'],
  ])('%s', (text, kind) => expect(stoppedBy(text, now)?.kind).toBe(kind));

  it.each(['Not signed in. Run /login', 'prompt is too long: 210000 tokens > 200000 maximum', "This model's maximum context length is 128000 tokens", 'invalid model', 'Claude Code exited (code 1) before finishing.', 'fetch failed', 'Read 500 lines and stopped'])('is not one: %s', (text) => expect(stoppedBy(text, now)).toBeUndefined());

  it('reads when the limit resets', () => {
    expect(resetTime('try again at 9:05 PM.', now)).toBe(new Date(2026, 11, 21, 21, 5).getTime());
    // Passed today: tomorrow.
    expect(resetTime('resets 3pm', now)).toBe(new Date(2026, 11, 22, 15, 0).getTime());
    expect(resetTime('weekly limit reached ∙ resets Dec 24, 1pm', now)).toBe(new Date(2026, 11, 24, 13, 0).getTime());
    expect(resetTime('resets Jan 2, 1pm', now)).toBe(new Date(2027, 0, 2, 13, 0).getTime());
    expect(resetTime('Please try again in 3 hours 42 minutes.', now)).toBe(now + 222 * 60_000);
    expect(resetTime('Please try again in 2 days and 3 hours', now)).toBe(now + 51 * 3_600_000);
    expect(resetTime('usage limit reached|1766361600', 1766350000_000)).toBe(1766361600_000);
    expect(resetTime('usage limit reached', now)).toBeUndefined();
  });

  it('reads the time in the zone it is given in', () => {
    const at = Date.UTC(2026, 11, 21, 20, 0); // 3 PM in New York, 5:30 AM next day in Kolkata +5:30
    expect(resetTime('resets 9pm (America/New_York)', at)).toBe(Date.UTC(2026, 11, 22, 2, 0));
    expect(resetTime('resets 9am (Asia/Kolkata)', at)).toBe(Date.UTC(2026, 11, 22, 3, 30));
  });
});

describe('second opinion', () => {
  it('reads the findings, with text or a code block around them', () => {
    const list = '[{"title":"A cancelled upload still retries","file":"src/upload.ts","line":48,"why":"It never checks [signal]."},{"title":""},{"title":"No limit","line":"x"}]';
    for (const t of [list, `Here:\n\`\`\`json\n${list}\n\`\`\`\nDone [1].`]) {
      expect(parseFindings(t)).toEqual([{ title: 'A cancelled upload still retries', why: 'It never checks [signal].', file: 'src/upload.ts', line: 48 }, { title: 'No limit', why: undefined, file: undefined }]);
    }
    expect(parseFindings('[]')).toEqual([]);
    expect(parseFindings('Looks fine to me.')).toBeUndefined();
  });

  it('asks with the request and the diff, and says when the diff was cut', () => {
    const t = reviewRequest({ request: 'Add retry', answer: 'Done', diff: '+retry()', cut: true });
    expect(t).toContain('<request>\nAdd retry');
    expect(t).toContain('only the first part');
    expect(t).toContain('+retry()');
    expect(t).not.toContain('<rules>');
    expect(reviewRequest({ request: 'x', answer: '', diff: '+y', cut: false, rules: ['Explain every public function'] })).toMatch(/Breaks your rule:[\s\S]*<rules>\n- Explain every public function\n<\/rules>/);
  });

  it('turns the ticked findings into a message', () => {
    expect(fixRequest([{ title: 'No limit', file: 'src/retry.ts', line: 12, why: 'It grows forever.' }])).toContain('1. No limit (src/retry.ts, line 12): It grows forever.');
  });
});

describe('what is sent before the first message', () => {
  const parts: PromptPart[] = [
    { id: 'mcp:a', kind: 'mcp', name: 'a', tokens: 100 },
    { id: 'mcp:b', kind: 'mcp', name: 'b', tokens: 50, off: true },
    { id: 'skills', kind: 'skills', name: '2 skills', tokens: 10 },
  ];
  const none = { mcp: [], skills: false };

  it('takes the engine\'s own part from the last first request', () => {
    expect(engineTokens(parts, undefined)).toBeUndefined();
    expect(engineTokens(parts, { tokens: 1000, at: 0, off: none })).toBe(840);
    // b was off already when it was sent.
    expect(engineTokens(parts, { tokens: 1000, at: 0, off: { mcp: ['b'], skills: false } })).toBe(890);
    // Not known, or estimates larger than the request: no number is made up.
    expect(engineTokens([...parts, { id: 'mcp:c', kind: 'mcp', name: 'c' }], { tokens: 1000, at: 0, off: none })).toBeUndefined();
    expect(engineTokens(parts, { tokens: 120, at: 0, off: none })).toBeUndefined();
  });

  it('adds up what is on', () => {
    expect(sumParts([...parts, { id: 'mcp:c', kind: 'mcp', name: 'c' }])).toEqual({ tokens: 110, unknown: 1 });
    expect(projectOff({ mcp: ['b', 'a', 'b', 3], skills: 'x' })).toEqual({ mcp: ['a', 'b'], skills: false });
  });

  it('knows the first request only when the engine counted it apart', () => {
    const m = { id: 'm', sessionId: 's', role: 'assistant' as const, createdAt: 0, parts: [], usage: { input: 100, output: 5, reasoning: 0, cacheRead: 20, cacheWrite: 3, cost: 0 } };
    expect(firstRead({ ...m, calls: 1 })).toBe(123);
    expect(firstRead({ ...m, calls: 3 })).toBeUndefined();
    expect(firstRead({ ...m, calls: 3, firstCallTokens: 90 })).toBe(90);
    expect(firstRead({ ...m, parts: [{ id: 'p', type: 'tool', tool: 'x', callId: 'x', status: 'completed' }] })).toBeUndefined();
    expect(firstRead({ ...m, calls: 1, usage: { ...m.usage, estimated: true } })).toBeUndefined();
  });
});

describe('where engines find it', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'oh-sources-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  const repo = path.join(root, 'repo');
  const cwd = path.join(repo, 'packages', 'app');
  const put = (file: string, text: string) => (mkdirSync(path.dirname(file), { recursive: true }), writeFileSync(file, text));
  put(path.join(repo, '.git', 'HEAD'), 'ref');
  put(path.join(repo, 'AGENTS.md'), 'root agents');
  put(path.join(cwd, 'AGENTS.md'), 'app agents');
  put(path.join(repo, 'CLAUDE.md'), 'root claude');
  put(path.join(root, 'AGENTS.md'), 'outside the repository');
  put(path.join(home, '.claude', 'CLAUDE.md'), 'mine');
  put(path.join(home, '.codex', 'AGENTS.md'), 'x'.repeat(10));
  const skill = (dir: string, name: string, more = '') => put(path.join(dir, name, 'SKILL.md'), `---\nname: ${name}\ndescription: Does ${name}\n${more}---\n`);
  skill(path.join(repo, '.agents', 'skills'), 'shared');
  skill(path.join(home, '.agents', 'skills'), 'shared');
  skill(path.join(home, '.claude', 'skills'), 'mine', 'disable-model-invocation: true\n');
  const env = { HOME: home };
  const names = async (engine: 'opencode' | 'codex' | 'claude-code' | 'direct') => (await instructionFiles(engine, cwd, env)).map((f) => `${path.relative(root, f.path).replace(/\\/g, '/')}${f.personal ? ' *' : ''}`);

  it('instruction files, per engine', async () => {
    expect(await names('opencode')).toEqual(['repo/packages/app/AGENTS.md', 'repo/AGENTS.md', 'home/.claude/CLAUDE.md *']);
    expect(await names('codex')).toEqual(['repo/AGENTS.md', 'repo/packages/app/AGENTS.md', 'home/.codex/AGENTS.md *']);
    expect(await names('claude-code')).toEqual(['repo/CLAUDE.md', 'home/.claude/CLAUDE.md *']);
    expect(await names('direct')).toEqual([]);
  });

  it('skills, each name once', async () => {
    expect((await installedSkills('codex', cwd, env)).map((s) => s.name)).toEqual(['shared']);
    expect(await installedSkills('claude-code', cwd, env)).toMatchObject([{ name: 'mine', manual: true }]);
  });

  it('server definitions, with their variables filled in', async () => {
    expect(claudeMcpConfigs({ a: { command: '${BIN:-node}', args: ['${X}'], env: { K: '${X}' } }, b: { type: 'http', url: 'https://x.test/${X}', headers: { A: '${X}' } } }, { X: '1' })).toEqual({ a: { command: 'node', args: ['1'], env: { K: '1' } }, b: { url: 'https://x.test/1', headers: { A: '1' } } });
    const codex = JSON.stringify([{ name: 'yy', transport: { type: 'streamable_http', url: 'http://x.test/mcp', bearer_token_env_var: 'T', http_headers: null } }, { name: 'zz', transport: { type: 'stdio', command: 'node', args: ['x'], env: { A: '1' }, env_vars: ['X'], cwd: null } }]);
    expect(codexMcpConfigs(`warning\n${codex}`, { T: 'tok', X: '2' })).toEqual({ yy: { url: 'http://x.test/mcp', headers: { Authorization: 'Bearer tok' } }, zz: { command: 'node', args: ['x'], env: { X: '2', A: '1' } } });
    expect(codexMcpConfigs('nothing', {})).toBeUndefined();
    expect(opencodeMcpConfigs({ a: { type: 'local', command: ['node', 'x'], environment: { A: '1' } }, b: { enabled: false } })).toEqual({ a: { command: 'node', args: ['x'], env: { A: '1' } } });
    expect(await claudeToolSearch(cwd, env)).toBe(true);
    expect(await claudeToolSearch(cwd, { ...env, ENABLE_TOOL_SEARCH: 'false' })).toBe(false);
  });
});

describe('backup model', () => {
  it('reads the setting', () => {
    expect(backupTarget({ engine: 'codex', provider: 'codex', model: 'gpt-6', name: 'GPT-6' }, ['codex'])).toEqual({ engine: 'codex', model: { providerId: 'codex', modelId: 'gpt-6' }, name: 'GPT-6' });
    for (const bad of [{}, undefined, 'x', { engine: 'nope', provider: 'a', model: 'b' }, { engine: 'codex', model: 'b' }]) expect(backupTarget(bad, ['codex'])).toBeUndefined();
  });
  it('says how it is paid for', () => {
    const t = { engine: 'codex' as const, model: { providerId: 'codex', modelId: 'x' }, name: 'X' };
    expect(billingLine(t, 'subscription')).toBe('Included in your ChatGPT plan');
    expect(billingLine(t, 'billed')).toMatch(/per token/);
    expect(billingLine(t, 'unknown')).toMatch(/could not tell/);
  });
});
