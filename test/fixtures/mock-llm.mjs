#!/usr/bin/env node
// Deterministic mock LLM server used by the test suites.
// Speaks three wire formats so every engine can be exercised offline:
//   POST /v1/chat/completions   (OpenAI-compatible, streaming + non-streaming)
//   POST /v1/messages           (Anthropic Messages, streaming + non-streaming)
//   POST /v1/responses          (OpenAI Responses, streaming)
//   GET  /v1/models
// Behaviour:
//   - Replies "MOCK[<model>]: <last user text>" split into small chunks.
//   - If the last user text contains `[[tool:NAME {json}]]` and a tool called NAME was
//     offered, it emits a tool call instead; after the tool result it replies
//     "TOOL_RESULT: <result text>". `[[tool!:NAME {json}]]` skips the "was offered" check.
//   - If the last user text contains `[[think]]` it emits reasoning first. With `thinking.display: "titles"`
//     (Anthropic messages) that is a title a step, each a delta that ends in a line break, with empty deltas between.
//   - If the last user text contains `[[error]]` it responds with HTTP 500 (400 on /responses: Codex tries a 500 again).
//   - If the last user text contains `[[designs]]` and the design canvas's instructions, it draws three designs.
//   - If the last user text contains `[[slow]]` all three streams pause 150 ms per text chunk.
//   - A model whose name contains `-notools` rejects requests that carry tools, and one whose name
//     contains `-noeffort` rejects a reasoning effort, both with HTTP 400.
//   - A request to shorten the beginning of a conversation is answered with a fixed summary.
//   - A request for a session's name (an engine's own, or the extension's `titleRequest`) is answered
//     with "Mock session title"; `titles` on the returned object changes that per test.
//   - The extension's "Suggested next" request is answered with a fixed task; `nextTasks` changes that.
//   - The extension's question whether a correction is a lesson is answered with none; `lessons` changes that.
//   - Whether a catalog skill fits is answered with no, and a skill's draft with a fixed one; `skills` changes both.
//   - Codex's own reviewer (`approvals_reviewer=auto_review`) asks whether a step may leave the sandbox: answered with yes; `reviews` changes that.
//   - `script` on the returned object: while it holds entries, each answer to the chat (a request with tools) is the
//     next one: its tool markers are run, else its text is the reply. So an agent can work in steps and then say anything.
//   - A model named `<anything>-ctx<N>` has a context window of N tokens (4 characters each):
//     larger requests get HTTP 400 with the provider's usual "too long" error.
import http from 'node:http';

/** OpenCode 2's own request for a chat's title, as worded since 2.7.0. */
export const namesChat = (body) => /You name conversations so the user can find them/.test(JSON.stringify(body.messages?.[0] ?? ''));

const USAGE = { prompt: 120, completion: 30, cached: 20, reasoning: 5 };

/** Grok puts what the user wrote into a tag of its own. */
const typed = (text) => /<user_query>\n([\s\S]*)\n<\/user_query>\s*$/.exec(text)?.[1] ?? text;

function lastUserText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== 'user') continue;
    if (typeof m.content === 'string') return typed(m.content);
    if (Array.isArray(m.content)) {
      const t = m.content.filter((c) => c.type === 'text' || c.type === 'input_text').map((c) => c.text).join('\n');
      if (t) return typed(t);
    }
  }
  return '';
}

function lastToolResult(messages) {
  // Claude Code puts notes of its own (`role: system`) into the conversation, sometimes after a
  // tool result, and Codex does the same (`role: developer`) while a command runs on in the
  // background. They are not a turn: the result before them is still what the model answers.
  let end = messages.length - 1;
  while (end >= 0 && (messages[end].role === 'system' || messages[end].role === 'developer')) end--;
  // A tool's picture may follow its result as a message of its own.
  while (end > 0 && messages[end].role === 'user' && Array.isArray(messages[end].content) && messages[end].content.some((c) => c.type === 'image_url') && messages[end - 1].role === 'tool') end--;
  const m = messages[end];
  if (!m) return undefined;
  if (m.role === 'tool') return typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
  if (m.role === 'user' && Array.isArray(m.content)) {
    const tr = m.content.find((c) => c.type === 'tool_result');
    if (tr) return typeof tr.content === 'string' ? tr.content : (tr.content || []).map((c) => c.text ?? '').join('');
  }
  if (m.type === 'function_call_output') return typeof m.output === 'string' ? m.output : JSON.stringify(m.output);
  return undefined;
}

/**
 * Every `[[tool:NAME {json}]]` marker of a text, in order. The JSON may hold braces and
 * markers of its own (a sub-agent's prompt that asks for a tool in turn): those belong to
 * the argument and are not markers of this text.
 */
function toolMarkers(text) {
  const out = [];
  const re = /\[\[tool(!?):([\w.-]+)\s*/g;
  let m;
  while ((m = re.exec(text))) {
    let end = re.lastIndex;
    let args = '{}';
    if (text[end] === '{') {
      let depth = 0;
      let inString = false;
      let i = end;
      for (; i < text.length; i++) {
        const c = text[i];
        if (inString) {
          if (c === '\\') i++;
          else if (c === '"') inString = false;
        } else if (c === '"') inString = true;
        else if (c === '{') depth++;
        else if (c === '}' && --depth === 0) break;
      }
      if (depth !== 0) continue;
      args = text.slice(end, i + 1);
      end = i + 1;
    }
    if (!text.startsWith(']]', end)) continue;
    out.push({ forced: m[1] === '!', name: m[2], args });
    re.lastIndex = end + 2;
  }
  return out;
}

/** Tool call ids are unique, as a provider's are: a sub-agent's call must not collide with the call that started it. */
let callSeq = 0;

const designBlock = (attributes, heading) => `\`\`\`openhub-design ${attributes}
<div style="min-height:760px;padding:24px;background:#f3efe4;color:#22301f">
  <h1 style="font-size:28px">${heading}</h1>
  <p>Two beds &amp; breakfast, from Friday to Sunday.</p>
  <ul>${Array.from({ length: 24 }, (_, i) => `<li style="padding:6px 0;border-bottom:1px solid #d9d2c0">Step ${i + 1} of the way to the hut</li>`).join('')}</ul>
  <button style="padding:12px;background:#b4542d;color:#fff">Show my ticket</button>
</div>
\`\`\``;

function plan(body, messages, toolNames) {
  const toolResult = lastToolResult(messages);
  if (toolResult !== undefined) return { kind: 'text', text: `TOOL_RESULT: ${toolResult}` };
  const text = lastUserText(messages);
  // Grok names a conversation with a request of its own that quotes the first message and has one tool, for the name.
  if ((body.tools ?? []).length === 1 && body.tools[0].name === 'session_title') return { kind: 'text', text: 'Mock session title', title: 'engine' };
  // Codex's own reviewer about a step: it quotes the conversation, markers included, so this comes first.
  if (/Assess the exact planned action below/.test(text)) return { kind: 'text', text: JSON.stringify({ outcome: 'allow', risk_level: 'low', user_authorization: 'high', rationale: 'The user asked for it.' }), review: true };
  // The extension's "Suggested next" request (`nextTaskRequest`): answered with `nextTasks.reply`.
  if (/^\s*You suggest the next task\./.test(text)) return { kind: 'text', text: 'Fix the same rounding in the CSV invoice export', next: true };
  // The beginning of a conversation that outgrew the window (`summaryRequest`).
  if (/^\s*You shorten the beginning of a conversation/.test(text)) return { kind: 'text', text: '**Goal**: the mock summary of what was said before.' };
  // Whether a correction holds for later (`lessonRequest`): answered with `lessons.reply`, by default that it does not.
  if (/^\s*You decide whether a message teaches a coding agent/.test(text)) return { kind: 'text', text: '{"lesson": ""}', lesson: true };
  // How rules can be held against code (`checkRequest`): answered with `lessons.checks`, by default that none is about code.
  if (/^\s*You say how a rule for a coding agent can be checked/.test(text)) return { kind: 'text', text: '{}', checks: true };
  // What three undone or rewritten changes have in common (`didRequest`), and what a skill lacks (`skillLineRequest`): answered with `learn`, by default nothing.
  if (/^\s*You find what a user does not want a coding agent to write/.test(text)) return { kind: 'text', text: '{"common": "", "rule": ""}', learn: 'did' };
  if (/^\s*You decide whether a user's message shows that the instructions of a skill lack/.test(text)) return { kind: 'text', text: '{"lacks": false, "line": "", "after": 0}', learn: 'line' };
  // Whether a skill fits (`fitsRequest`), and a draft of one (`draftRequest`): answered with `skills`.
  if (/^\s*You decide whether a ready-made skill fits/.test(text)) return { kind: 'text', text: '{"fits": false}', skill: 'fits' };
  if (/^\s*You write short instructions for a coding agent/.test(text)) return { kind: 'text', text: '{"name": "release-version", "when": "Use when the user asks to release a new version.", "steps": ["Raise the version.", "Add a section to the changelog.", "Push the branch."]}', skill: 'draft' };
  // `[[tool:...]]` only fires when the tool was offered; `[[tool!:...]]` fires regardless
  // (for clients that defer tool definitions, such as Claude Code's tool search).
  // Several markers in one message become several tool calls in one reply.
  const calls = toolMarkers(text).filter((c) => c.forced || toolNames.includes(c.name)).map((c, i) => ({ name: c.name, args: c.args, n: i + 1, id: `mock${++callSeq}` }));
  if (calls.length) return { kind: 'tool', name: calls[0].name, args: calls[0].args, calls };
  // A request for a session's name: an engine's own (opencode names its sessions), or the extension's (`titleRequest`).
  const ownTitle = /^\s*You name conversations\. Write a title for the conversation below/.test(text);
  const isTitle = ownTitle || (/title/i.test(JSON.stringify(body.messages?.[0] ?? body.system ?? '').slice(0, 400)) && text.length < 2000 && /generate a (brief |short )?title|title generator|You name conversations/i.test(JSON.stringify(body).slice(0, 3000)));
  if (isTitle) return { kind: 'text', text: 'Mock session title', title: ownTitle ? 'own' : 'engine' };
  // The design canvas (`src/shared/design.ts`): `[[designs]]` with its instructions draws three; a change to one draws it again.
  const change = /opening line: (title="[^"]*" id="(\w+)"[^\n]*?height="\d+")/.exec(text);
  if (change) return { kind: 'text', text: `The heading is shorter now.\n\n${designBlock(change[1], `Changed ${change[2]}`)}` };
  if (text.includes('[[designs]]') && text.includes('openhub-design')) return { kind: 'text', text: `Three directions: calm, night and ticket first.\n\n${['A', 'B', 'C'].map((id) => designBlock(`title="Hut booking" id="${id}" of="3" name="option ${id}" width="390" height="760"`, `Heading ${id}`)).join('\n\n')}\n\nWhich one do you like?`, pace: 8 };
  return { kind: 'text', text: `MOCK[${body.model}]: ${text.replace(/\[\[\w+\]\]/g, '').trim()}`, think: text.includes('[[think]]') };
}

/** Tokens over the window of a `-ctx<N>` model, or undefined when the request fits. */
function overflow(body) {
  const m = /-ctx(\d+)$/.exec(String(body.model ?? ''));
  if (!m) return undefined;
  const limit = Number(m[1]);
  const tokens = Math.ceil(JSON.stringify(body.messages ?? []).length / 4);
  return tokens > limit ? { tokens, limit } : undefined;
}

function chunks(s, n = 8) {
  const out = [];
  for (let i = 0; i < s.length; i += n) out.push(s.slice(i, i + n));
  return out;
}

function readBody(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => (d += c));
    req.on('end', () => {
      try { resolve(d ? JSON.parse(d) : {}); } catch { resolve({}); }
    });
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** `everyCall`: several markers become several calls on `/responses` too, where only the first counts otherwise. */
export function createMockLlm({ delayMs = 2, everyCall = false } = {}) {
  /** Token counts of every reply. `cached` is part of `prompt`; 0 plays a provider that reads nothing from its cache. */
  const counts = { ...USAGE };
  /** Requests received by this instance (path, auth headers, parsed body). */
  const log = [];
  /** What `GET /models` lists. Tests add and remove ids to play a provider releasing or retiring a model. */
  const models = ['mock-small', 'mock-large'];
  /**
   * What requests for a session's name are answered with. `own` is for the extension's requests
   * (`titleRequest`), `engine` for an engine's own (opencode names its sessions): a string, or a
   * function of `{ text, model }` that returns one. The extension's can also be made slow
   * (`delayMs`) or to fail with HTTP 500 (`fail`). Every such request is listed in `requests`.
   */
  const titles = { own: undefined, engine: undefined, delayMs: 0, fail: false, requests: [] };
  /** "Suggested next" requests: what they are answered with (`reply`, default a fixed task) and each one received. */
  const nextTasks = { reply: undefined, requests: [] };
  /** Lesson questions: the same. */
  const lessons = { reply: undefined, requests: [], checks: undefined, checked: [] };
  /** Skill suggestions: the answers (`fits`, `draft`) and every question received, by `kind`. */
  const skills = { fits: undefined, draft: undefined, requests: [] };
  /** Learning from what the user does: the answers (`did`, `line`) and every question received, by `kind`. */
  const learn = { did: undefined, line: undefined, requests: [] };
  /** Questions of Codex's reviewer: `reply` (`{ outcome: 'deny', rationale }`, or a function of the question's text) and each one received. */
  const reviews = { reply: undefined, requests: [] };
  /** The next answers to the chat itself, in order (see the head of this file). */
  const script = [];
  /** Applies `titles` to a planned reply. True when the request was answered here (it failed). */
  async function titleReply(pl, messages, body, res) {
    if (pl.review) {
      const text = lastUserText(messages);
      reviews.requests.push({ text });
      const set = typeof reviews.reply === 'function' ? reviews.reply(text) : reviews.reply;
      if (set) pl.text = JSON.stringify({ risk_level: 'high', user_authorization: 'low', ...set });
      return false;
    }
    if (pl.next) {
      nextTasks.requests.push({ text: lastUserText(messages), model: body.model });
      if (typeof nextTasks.reply === 'string') pl.text = nextTasks.reply;
      return false;
    }
    if (pl.lesson) {
      lessons.requests.push({ text: lastUserText(messages), model: body.model });
      if (typeof lessons.reply === 'string') pl.text = lessons.reply;
      return false;
    }
    if (pl.checks) {
      lessons.checked.push({ text: lastUserText(messages), model: body.model });
      const n = (/<rules>\n([\s\S]*)\n<\/rules>/.exec(lastUserText(messages))?.[1] ?? '').split('\n').length;
      pl.text = typeof lessons.checks === 'string' ? lessons.checks : JSON.stringify({ rules: Array.from({ length: n }, () => ({ about: 'other', words: [], files: [] })) });
      return false;
    }
    if (pl.skill) {
      skills.requests.push({ kind: pl.skill, text: lastUserText(messages), model: body.model });
      if (typeof skills[pl.skill] === 'string') pl.text = skills[pl.skill];
      return false;
    }
    if (pl.learn) {
      learn.requests.push({ kind: pl.learn, text: lastUserText(messages) });
      if (typeof learn[pl.learn] === 'string') pl.text = learn[pl.learn];
      return false;
    }
    if (!pl.title && script.length && body.tools?.length) {
      const next = script.shift();
      const calls = toolMarkers(next).map((c, i) => ({ name: c.name, args: c.args, n: i + 1, id: `mock${++callSeq}` }));
      delete pl.calls;
      Object.assign(pl, calls.length ? { kind: 'tool', name: calls[0].name, args: calls[0].args, calls } : { kind: 'text', text: next });
    }
    if (!pl.title) return false;
    const info = { text: lastUserText(messages), model: body.model };
    titles.requests.push({ kind: pl.title, ...info });
    const set = pl.title === 'own' ? titles.own : titles.engine;
    const custom = typeof set === 'function' ? set(info) : set;
    if (typeof custom === 'string') pl.text = custom;
    if (pl.title !== 'own') return false;
    if (titles.delayMs) await sleep(titles.delayMs);
    if (!titles.fail) return false;
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ type: 'error', error: { message: 'mock title failure', type: 'server_error' } }));
    return true;
  }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname.replace(/^\/v1/, '');
    if (req.method === 'GET' && p === '/models') {
      log.push({ path: '/models', headers: { authorization: req.headers.authorization, 'x-api-key': req.headers['x-api-key'] }, body: {} });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data: models.map((id) => ({ id, object: 'model', owned_by: 'mock' })) }));
      return;
    }
    if (req.method === 'GET' && p === '/__log') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(log));
      return;
    }
    if (req.method !== 'POST') { res.writeHead(404); res.end('not found'); return; }
    const body = await readBody(req);
    log.push({ path: p, headers: { authorization: req.headers.authorization, 'x-api-key': req.headers['x-api-key'] }, body });
    if (log.length > 200) log.shift();

    // Models that refuse a setting, the way real ones do: HTTP 400 naming the parameter.
    const modelName = String(body.model ?? '');
    const refuse = (message) => { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message, type: 'invalid_request_error' } })); };
    if (/-notools/.test(modelName) && body.tools?.length) return refuse(`${modelName} does not support tools`);
    if (/-noeffort/.test(modelName) && (body.reasoning_effort || body.output_config?.effort)) return refuse("Unsupported parameter: 'reasoning_effort' is not supported with this model.");

    // ---------------- OpenAI chat completions ----------------
    if (p === '/chat/completions') {
      const messages = body.messages || [];
      if (lastUserText(messages).includes('[[error]]')) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'mock failure', type: 'server_error' } })); return; }
      const over = overflow(body);
      if (over) { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: `This model's maximum context length is ${over.limit} tokens. However, your messages resulted in ${over.tokens} tokens. Please reduce the length of the messages.`, type: 'invalid_request_error', code: 'context_length_exceeded' } })); return; }
      const slow = lastUserText(messages).includes('[[slow]]'); // stream slowly enough to be stopped
      const pl = plan(body, messages, (body.tools || []).map((t) => t.function?.name));
      if (await titleReply(pl, messages, body, res)) return;
      const usage = { prompt_tokens: counts.prompt, completion_tokens: counts.completion, total_tokens: counts.prompt + counts.completion, prompt_tokens_details: { cached_tokens: counts.cached }, completion_tokens_details: { reasoning_tokens: pl.think ? counts.reasoning : 0 } };
      const id = 'chatcmpl-mock' + Date.now();
      if (!body.stream) {
        const message = pl.kind === 'tool'
          ? { role: 'assistant', content: null, tool_calls: pl.calls.map((c) => ({ id: `call_${c.id}`, type: 'function', function: { name: c.name, arguments: c.args } })) }
          : { role: 'assistant', content: pl.text };
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ id, object: 'chat.completion', model: body.model, choices: [{ index: 0, message, finish_reason: pl.kind === 'tool' ? 'tool_calls' : 'stop' }], usage }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      const send = (delta, finish = null, extra = {}) => res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`);
      send({ role: 'assistant', content: '' });
      if (pl.kind === 'tool') {
        for (const call of pl.calls) {
          send({ tool_calls: [{ index: call.n - 1, id: `call_${call.id}`, type: 'function', function: { name: call.name, arguments: '' } }] });
          for (const c of chunks(call.args, 6)) { send({ tool_calls: [{ index: call.n - 1, function: { arguments: c } }] }); await sleep(slow ? 150 : delayMs); }
        }
        send({}, 'tool_calls');
      } else {
        if (pl.think) for (const c of chunks('Thinking about it...')) { send({ reasoning_content: c }); await sleep(slow ? 150 : delayMs); }
        for (const c of chunks(pl.text)) { send({ content: c }); await sleep(slow ? 150 : (pl.pace ?? delayMs)); }
        send({}, 'stop');
      }
      res.write(`data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model: body.model, choices: [], usage })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
      return;
    }

    // ---------------- Anthropic messages ----------------
    if (p === '/messages') {
      const messages = body.messages || [];
      if (lastUserText(messages).includes('[[error]]')) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'mock failure' } })); return; }
      const over = overflow(body);
      if (over) { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: `prompt is too long: ${over.tokens} tokens > ${over.limit} maximum` } })); return; }
      const pl = plan(body, messages, (body.tools || []).map((t) => t.name));
      if (await titleReply(pl, messages, body, res)) return;
      const slowly = lastUserText(messages).includes('[[slow]]'); // stream slowly enough to be stopped
      const usage = { input_tokens: counts.prompt - counts.cached, output_tokens: counts.completion, cache_read_input_tokens: counts.cached, cache_creation_input_tokens: 0 };
      const id = 'msg_mock' + Date.now();
      if (!body.stream) {
        const content = pl.kind === 'tool' ? pl.calls.map((c) => ({ type: 'tool_use', id: `toolu_${c.id}`, name: c.name, input: JSON.parse(c.args) })) : [{ type: 'text', text: pl.text }];
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ id, type: 'message', role: 'assistant', model: body.model, content, stop_reason: pl.kind === 'tool' ? 'tool_use' : 'end_turn', stop_sequence: null, usage }));
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      ev('message_start', { message: { id, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 1 } } });
      let idx = 0;
      if (pl.kind === 'tool') {
        for (const call of pl.calls) {
          ev('content_block_start', { index: idx, content_block: { type: 'tool_use', id: `toolu_${call.id}`, name: call.name, input: {} } });
          for (const c of chunks(call.args, 6)) { ev('content_block_delta', { index: idx, delta: { type: 'input_json_delta', partial_json: c } }); await sleep(delayMs); }
          ev('content_block_stop', { index: idx });
          idx++;
        }
        ev('message_delta', { delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: usage.output_tokens } });
      } else {
        if (pl.think) {
          ev('content_block_start', { index: idx, content_block: { type: 'thinking', thinking: '' } });
          const titles = body.thinking?.display === 'titles' && ['Reading the refund rules.\n', '', 'Comparing the two limits.\n', '', 'Choosing where the check goes.\n'];
          for (const c of titles || chunks('Thinking about it...')) { ev('content_block_delta', { index: idx, delta: { type: 'thinking_delta', thinking: c } }); await sleep(titles ? 60 : delayMs); }
          ev('content_block_delta', { index: idx, delta: { type: 'signature_delta', signature: 'bW9jaw==' } });
          ev('content_block_stop', { index: idx });
          idx++;
        }
        ev('content_block_start', { index: idx, content_block: { type: 'text', text: '' } });
        for (const c of chunks(pl.text)) { ev('content_block_delta', { index: idx, delta: { type: 'text_delta', text: c } }); await sleep(slowly ? 150 : (pl.pace ?? delayMs)); }
        ev('content_block_stop', { index: idx });
        ev('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: usage.output_tokens } });
      }
      ev('message_stop', {});
      res.end();
      return;
    }

    // ---------------- OpenAI responses ----------------
    if (p === '/responses') {
      const input = Array.isArray(body.input) ? body.input : [{ role: 'user', content: String(body.input ?? '') }];
      // A namespace tool groups functions (`multi_agent_v1` holds `spawn_agent`): `[[tool:multi_agent_v1.spawn_agent {...}]]` calls one.
      const pl = plan(body, input, (body.tools || []).flatMap((t) => (t.type === 'namespace' ? (t.tools || []).map((f) => `${t.name}.${f.name}`) : [t.name])));
      if (await titleReply(pl, input, body, res)) return;
      const slowly = lastUserText(input).includes('[[slow]]'); // stream slowly enough to be stopped
      if (lastUserText(input).includes('[[error]]')) { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'mock failure', type: 'invalid_request_error' } })); return; }
      const usage = { input_tokens: counts.prompt, input_tokens_details: { cached_tokens: counts.cached }, output_tokens: counts.completion, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: counts.prompt + counts.completion };
      const id = 'resp_mock' + Date.now();
      const base = { id, object: 'response', created_at: Math.floor(Date.now() / 1000), model: body.model, status: 'in_progress', output: [] };
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      let seq = 0;
      const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number: seq++, ...data })}\n\n`);
      ev('response.created', { response: base });
      let item;
      if (pl.kind === 'tool') {
        const dot = pl.name.indexOf('.');
        const namespaced = dot > 0 && (body.tools || []).some((t) => t.type === 'namespace' && t.name === pl.name.slice(0, dot));
        item = { type: 'function_call', id: `fc_${pl.calls[0].id}`, call_id: `call_${pl.calls[0].id}`, ...(namespaced ? { namespace: pl.name.slice(0, dot), name: pl.name.slice(dot + 1) } : { name: pl.name }), arguments: pl.args, status: 'completed' };
        ev('response.output_item.added', { output_index: 0, item: { ...item, arguments: '', status: 'in_progress' } });
        ev('response.function_call_arguments.delta', { item_id: item.id, output_index: 0, delta: pl.args });
        ev('response.function_call_arguments.done', { item_id: item.id, output_index: 0, arguments: pl.args });
        ev('response.output_item.done', { output_index: 0, item });
        // Codex gets one call a reply, unless the message (`[[all]]`) or the test (`everyCall`) asks for all of them.
        if (everyCall || lastUserText(input).includes('[[all]]'))
          pl.calls.slice(1).forEach((c, i) => {
            const more = { type: 'function_call', id: `fc_${c.id}`, call_id: `call_${c.id}`, name: c.name, arguments: c.args, status: 'completed' };
            ev('response.output_item.added', { output_index: i + 1, item: { ...more, arguments: '', status: 'in_progress' } });
            ev('response.function_call_arguments.done', { item_id: more.id, output_index: i + 1, arguments: c.args });
            ev('response.output_item.done', { output_index: i + 1, item: more });
          });
      } else {
        if (pl.think) {
          const text = 'Thinking about it...';
          const thought = { type: 'reasoning', id: `rs_mock${++callSeq}`, summary: [{ type: 'summary_text', text }] };
          ev('response.output_item.added', { output_index: 0, item: { ...thought, summary: [] } });
          ev('response.reasoning_summary_part.added', { item_id: thought.id, output_index: 0, summary_index: 0, part: { type: 'summary_text', text: '' } });
          for (const c of chunks(text)) { ev('response.reasoning_summary_text.delta', { item_id: thought.id, output_index: 0, summary_index: 0, delta: c }); await sleep(slowly ? 150 : delayMs); }
          ev('response.reasoning_summary_text.done', { item_id: thought.id, output_index: 0, summary_index: 0, text });
          ev('response.output_item.done', { output_index: 0, item: thought });
        }
        item = { type: 'message', id: 'msg_mock1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: pl.text, annotations: [] }] };
        ev('response.output_item.added', { output_index: 0, item: { ...item, status: 'in_progress', content: [] } });
        ev('response.content_part.added', { item_id: item.id, output_index: 0, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } });
        for (const c of chunks(pl.text)) { ev('response.output_text.delta', { item_id: item.id, output_index: 0, content_index: 0, delta: c }); await sleep(slowly ? 150 : (pl.pace ?? delayMs)); }
        ev('response.output_text.done', { item_id: item.id, output_index: 0, content_index: 0, text: pl.text });
        ev('response.content_part.done', { item_id: item.id, output_index: 0, content_index: 0, part: item.content[0] });
        ev('response.output_item.done', { output_index: 0, item });
      }
      ev('response.completed', { response: { ...base, status: 'completed', output: [item], usage } });
      res.end();
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'unknown path ' + p } }));
  });
  return {
    server,
    log,
    models,
    titles,
    nextTasks,
    lessons,
    skills,
    learn,
    reviews,
    script,
    counts,
    listen: (port = 0) => new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server.address().port))),
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); }),
  };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const port = Number(process.env.PORT || process.argv[2] || 0);
  const mock = createMockLlm();
  mock.listen(port).then((p) => console.log(`mock-llm listening on http://127.0.0.1:${p}`));
}
