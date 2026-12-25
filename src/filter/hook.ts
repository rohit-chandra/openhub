import * as http from 'node:http';
import * as path from 'node:path';

/**
 * What an engine that only runs programs as hooks (Codex) starts before and after a tool call
 * (bundled as `dist/outputHook.js`): hands the call to OpenHub on 127.0.0.1 and prints its answer.
 * When OpenHub cannot be reached, a call that has not run yet is stopped and a result is held back:
 * nothing goes to the model unchecked without anyone being asked.
 */
export function gone(event: unknown): string {
  const reason = 'OpenHub is not reachable, so this cannot be checked for secrets. Ask the user to look at VS Code.';
  return JSON.stringify(event === 'PreToolUse' ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } } : { decision: 'block', reason });
}

export function forward(body: string, address: string): Promise<string> {
  let event: unknown;
  try {
    event = (JSON.parse(body) as { hook_event_name?: unknown }).hook_event_name;
  } catch {
    return Promise.resolve('');
  }
  return new Promise((resolve) => {
    const req = http.request(address, { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, (res) => {
      let out = '';
      res.setEncoding('utf8');
      res.on('data', (d: string) => (out += d));
      res.on('end', () => resolve(res.statusCode === 200 ? out : gone(event)));
    });
    req.on('error', () => resolve(gone(event)));
    req.end(body);
  });
}

if (path.basename(process.argv[1] ?? '') === 'outputHook.js') {
  let body = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d: string) => (body += d));
  process.stdin.on('end', () => void forward(body, process.argv[2] ?? '').then((out) => out && process.stdout.write(out)));
}
