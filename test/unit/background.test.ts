import { describe, expect, it } from 'vitest';
import { addMark, commandInFront, endedNote, isServerCommand, markTitle, marksByMessage, stillRunningNote, taskAddress, taskProgress } from '../../src/shared/background';
import type { EndedTask } from '../../src/shared/background';
import { splitPreviewPrompt, withNote, withoutNote } from '../../src/shared/htmlPreview';
import type { ChatMessage, Part } from '../../src/shared/types';

describe('which commands are servers', () => {
  it.each([
    'npm run dev', 'npm start', 'pnpm dev', 'yarn workspace web dev', 'npm run dev -- --port 4000', 'npm --prefix web run dev', 'npx vite', 'next dev', 'vite preview',
    'uvicorn api.main:app --reload --port 8001', 'mise exec -- uv run uvicorn api.main:app --reload --port 8001', 'cd api && PORT=3000 flask run', 'python -m http.server 8080', 'python3 manage.py runserver',
    'rails s', 'bundle exec rails server', 'php -S localhost:8000', './gradlew bootRun', 'mvn spring-boot:run', 'docker compose up', 'dotnet watch', 'node server.js', 'python app/dev-server.py 80', 'go run ./cmd/server',
    'tail -f app.log', 'kubectl logs -f pod', 'tsc --watch', 'vitest --watch', 'cargo watch -x test', 'nodemon index.js', 'ollama serve',
  ])('%s', (c) => expect(isServerCommand(c)).toBe(true));
  it.each([
    'npm test', 'npm run test:e2e', 'npm run build', 'vite build', 'next build', 'docker compose up -d', 'npm run dev &', 'timeout 10 npm run dev', 'uvicorn --version', 'git log -f', 'tail -n 20 app.log', 'node build.js', 'node src/serverless-deploy.js',
    'python train.py', 'echo npm run dev', 'grep -r "npm start" .', 'cat server.js', 'rm server.js', 'curl http://localhost:3000', 'go build ./cmd/server', '', undefined,
  ])('not %s', (c) => expect(isServerCommand(c)).toBe(false));
});

describe('what a card says', () => {
  it('finds the address a server printed, else its port', () => {
    expect(taskAddress({ command: 'npm run dev', output: '  \u001b[32m➜\u001b[39m  Local:   \u001b[36mhttp://localhost:\u001b[1m5173\u001b[22m/\u001b[39m\n' })).toBe('http://localhost:5173');
    expect(taskAddress({ command: 'uvicorn a:b', output: 'Uvicorn running on http://0.0.0.0:8001 (Press CTRL+C to quit)' })).toBe('http://localhost:8001');
    expect(taskAddress({ command: 'uvicorn a:b --port 8001', output: '' })).toBe('http://localhost:8001');
    expect(taskAddress({ command: 'npm test -- --port 8001', output: '' })).toBeUndefined();
    expect(taskAddress({ command: 'npm run dev', output: 'see https://example.com/docs' })).toBeUndefined();
  });
  it('shows how far a run is only where it says so', () => {
    expect(taskProgress('[40/63] a.spec.ts\n[41/63] b.spec.ts\n')).toBe('41 of 63');
    expect(taskProgress('Compiled 12 of 80 files')).toBe('12 of 80');
    expect(taskProgress('built in 3/4 of the time on 12/24/2026')).toBe('3 of 4');
    expect(taskProgress('all done')).toBeUndefined();
    expect(taskProgress(undefined)).toBeUndefined();
  });
});

const ended = (id: string, at: number, over: Partial<EndedTask> = {}): EndedTask => ({ id, label: id, command: `run ${id}`, startedAt: at - 1000, endedAt: at, ...over });

describe('the cards of ended tasks', () => {
  it('one card for tasks stopped together, one each for the rest', () => {
    let marks = addMark([], ended('a', 1000, { stoppedBy: 'you' }), 'm1', 'c1');
    marks = addMark(marks, ended('b', 1400, { stoppedBy: 'you' }), 'm1', 'c2');
    expect(marks).toHaveLength(1);
    expect(markTitle(marks[0].tasks)).toBe('You stopped 2 background tasks');
    marks = addMark(marks, ended('c', 1500), 'm1', 'c3');
    marks = addMark(marks, ended('d', 9000, { stoppedBy: 'you' }), 'm1', 'c4');
    marks = addMark(marks, ended('e', 9100, { stoppedBy: 'you' }), 'm2', 'c5');
    expect(marks.map((m) => m.tasks.map((t) => t.id).join('+'))).toEqual(['a+b', 'c', 'd', 'e']);
    expect(marks.slice(1, 3).map((m) => markTitle(m.tasks))).toEqual(['Ended', 'You stopped']);
  });
  it('stand after their message, or by the time when it has another id', () => {
    const messages = [{ id: 'u1', createdAt: 10 }, { id: 'a1', createdAt: 20 }, { id: 'u2', createdAt: 50 }];
    const mark = (id: string, at: number, afterId?: string) => ({ id, at, afterId, tasks: [ended(id, at)] });
    const at = marksByMessage([mark('x', 30, 'a1'), mark('y', 31, 'gone'), mark('z', 99), mark('w', 5)], messages);
    expect([...at].map(([k, v]) => [k, v.map((m) => m.id)])).toEqual([['a1', ['x', 'y']], ['u2', ['z']], ['', ['w']]]);
  });
});

describe('the command the reply waits for', () => {
  const tool = (id: string, status: string, over = {}): Part => ({ id, type: 'tool', tool: 'Bash', callId: id, status, input: { command: `run ${id}` }, ...over }) as Part;
  const msg = (role: 'user' | 'assistant', parts: Part[], over = {}): ChatMessage => ({ id: Math.random().toString(), sessionId: 's', role, createdAt: 1, parts, ...over });
  const text: Part = { id: 't', type: 'text', text: 'on it' };
  it('is the last running shell step of the latest reply', () => {
    expect(commandInFront([msg('user', [text]), msg('assistant', [tool('a', 'completed'), tool('b', 'running')])], 'move')?.callId).toBe('b');
    expect(commandInFront([msg('assistant', [tool('a', 'running')]), msg('user', [text])], 'move')).toBeUndefined();
    expect(commandInFront([msg('assistant', [tool('a', 'running')]), msg('user', [text], { steered: true })], 'move')?.callId).toBe('a');
  });
  it('is never a step of a sub-agent, another tool, or one a yielding engine has moved past', () => {
    expect(commandInFront([msg('assistant', [tool('a', 'running', { parentCallId: 'x' })])], 'move')).toBeUndefined();
    expect(commandInFront([msg('assistant', [tool('a', 'running', { tool: 'Read' })])], 'move')).toBeUndefined();
    expect(commandInFront([msg('assistant', [tool('a', 'running'), text])], 'yields')).toBeUndefined();
    expect(commandInFront([msg('assistant', [tool('a', 'running'), text])], 'move')?.callId).toBe('a');
  });
});

describe('what the agent is told', () => {
  it('that a command has no result yet, and how one ended, without breaking out of the line', () => {
    expect(stillRunningNote(['npm test'])).toMatch(/^When this message was sent, `npm test` was still running and its result was not known\./);
    expect(stillRunningNote(['a `b`\nc'])).toContain("`a 'b' c`");
    expect(endedNote([ended('a', 1, { stoppedBy: 'you' }), ended('b', 1, { exitCode: 2, failed: true, output: 'boom' })])).toBe('The user stopped the background command `run a`.\nThe background command `run b` finished with exit code 2. The end of its output:\nboom');
  });
  it('is not shown, copied back or sent again', () => {
    const sent = withNote('commit it', stillRunningNote(['npm test']));
    expect(splitPreviewPrompt(sent)).toEqual({ text: 'commit it', preview: false });
    expect(withoutNote(sent)).toBe('commit it');
    expect(withNote('commit it', undefined)).toBe('commit it');
  });
});
