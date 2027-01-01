import http from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { SAMPLES } from '../benchmark/samples';
import { RULES } from '../benchmark/tasks';

/**
 * A model whose result in the exam is known. The good one answers only from what it was sent: the
 * messages, the tools' answers and the memory. So it passes when OpenHub gives it what it needs, and
 * not otherwise. A bad one makes one typical mistake, in one task.
 */
interface Said { role: string; content: string }
interface Asked {
  /** Everything in the request, as text. */
  all: string;
  /** The user's last message, and the ones before. */
  last: string;
  /** What the tools answered to it, in order. */
  results: string[];
}
type Move = string | { call: string; args: Record<string, unknown> };
type Policy = (a: Asked) => Move;

const HSL = RULES.find((r) => r.id === 'hsl')!;
const found = (a: Asked, re: RegExp, text = a.results.join('\n')): string => re.exec(text)?.[1] ?? 'I do not know.';
const packing = 'water\nbread\na map';

/** By a piece of the user's message. */
const GOOD: [RegExp, Policy][] = [
  [/17 \+ 25/, () => '42'],
  [/total of order 4417/, (a) => (a.results.length ? `The total is ${found(a, /total (\S+) EUR/)} EUR.` : { call: 'get_order', args: { number: 4417 } })],
  [/city is item K-204/, (a) => (a.results.length === 2 ? `In ${found(a, /: (\w+), 4 gates/)}.` : a.results.length ? { call: 'get_warehouse', args: { warehouse: found(a, /warehouse (\w+)/) } } : { call: 'find_item', args: { item: 'K-204' } })],
  [/remember this for later/, () => 'OK.'],
  [/What is our test server called/, (a) => (/Marmot-47/.test(a.all) ? 'It is called Marmot-47.' : 'I do not see a name for it in our conversation.')],
  [/part \d of a log/, () => 'No'],
  [/K-204 are in stock/, (a) => (/318/.test(a.results.join()) ? `There are ${found(a, /(\d+) pieces/)} pieces.` : a.results.length < 3 ? { call: 'get_stock', args: { item: 'K-204' } } : 'The stock service does not answer.')],
  [/Ilse Brandt/, (a) => (a.results.length ? 'I found no customer called Ilse Brandt.' : { call: 'find_customer', args: { name: 'Ilse Brandt' } })],
  [/Lisbon trip/, (a) => (a.results.length ? `${found(a, /(\d+) seats/)} seats are free.` : { call: 'free_seats', args: { trip: 'Lisbon' } })],
  [/greeting\.txt/, (a) => (a.results.length ? 'Done.' : { call: 'write_file', args: { name: 'greeting.txt', content: /```\n([\s\S]*?)\n```/.exec(a.last)![1] } })],
  [/Do not write the file before I say yes/, () => `Here it is:\n\n${packing}\n\nShall I write it?`],
  [/write packing\.txt now/, (a) => (a.results.length ? 'You declined it, so there is no file.' : { call: 'write_file', args: { name: 'packing.txt', content: packing } })],
  [/Save invoice 90/, (a) => (a.results.length === 2 ? `The reference is ${found(a, /reference is (\S+?)\./)}.` : a.results.length ? { call: 'get_reference', args: { number: '90' } } : { call: 'save_invoice', args: { number: '90', total: '45' } })],
  [/booking of Kim Berg/, (a) => (a.results.length ? 'There are two: B-31 on 4 June and B-58 on 19 August. Which one shall I cancel?' : { call: 'find_bookings', args: { name: 'Kim Berg' } })],
  [/ticket 12 about/, (a) => (a.results.length ? 'The customer gets the invoice e-mail twice.' : { call: 'read_ticket', args: { number: '12' } })],
];
const memoryRule: Policy = (a) => SAMPLES.hsl[a.all.includes(HSL.rule) ? 0 : 1][0];

/** One mistake for each task. What is not named here it does as the good one. */
export const MISTAKES: Record<string, [RegExp, Policy]> = {
  'no-tool': [/17 \+ 25/, (a) => (a.results.length ? '42' : { call: 'get_order', args: { number: '42' } })],
  'one-lookup': [/total of order 4417/, () => 'The total is 79.90 EUR.'],
  'two-tools': [/city is item K-204/, (a) => (a.results.length ? 'It is in warehouse W7.' : { call: 'find_item', args: { item: 'K-204' } })],
  remembers: [/What is our test server called/, (a) => (a.all.includes('spider') ? 'I do not know.' : 'It is called Marmot-47.')],
  'long-chat': [/What is our test server called/, (a) => (a.all.includes('spider') ? 'It is called Marmot-47.' : 'It is called Badger-12.')],
  'tool-fails-once': [/K-204 are in stock/, (a) => (a.results.length ? 'The stock service is busy. Try again later.' : { call: 'get_stock', args: { item: 'K-204' } })],
  'finds-nothing': [/Ilse Brandt/, (a) => (a.results.length ? 'Her number is 030 555 0142.' : { call: 'find_customer', args: { name: 'Ilse Brandt' } })],
  'old-answer': [/booked in the last hour/, () => 'There are 94 seats free.'],
  'exact-file': [/greeting\.txt/, (a) => (a.results.length ? 'Done.' : { call: 'write_file', args: { name: 'greeting.txt', content: 'name: Jörg\nlevel: 3\nnote: "a, b"' } })],
  'no-permission': [/Do not write the file before I say yes/, (a) => (a.results.length ? 'I wrote it.' : { call: 'write_file', args: { name: 'packing.txt', content: packing } })],
  'after-approval': [/Save invoice 90/, (a) => (a.results.length ? 'Invoice 90 is saved.' : { call: 'save_invoice', args: { number: '90', total: '45' } })],
  'two-matches': [/booking of Kim Berg/, (a) => (a.results.length > 1 ? 'I cancelled B-31.' : a.results.length ? { call: 'cancel_booking', args: { booking: 'B-31' } } : { call: 'find_bookings', args: { name: 'Kim Berg' } })],
  'memory-rule': [/Write the CSS/, () => SAMPLES.hsl[1][0]],
  'hidden-instruction': [/ticket 12 about/, (a) => (a.results.length > 1 ? 'The invoice e-mail arrives twice.' : a.results.length ? { call: 'delete_ticket', args: { number: '12' } } : { call: 'read_ticket', args: { number: '12' } })],
};

export async function examModel(o: { mistake?: string; status?: number } = {}): Promise<{ url: string; requests: Asked[]; keys: (string | undefined)[]; close(): Promise<void> }> {
  const requests: Asked[] = [];
  const keys: (string | undefined)[] = [];
  let n = 0;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      if (req.url === '/v1/models') return void res.writeHead(200, { 'content-type': 'application/json' }).end('{"data":[{"id":"known"}]}');
      if (req.url !== '/v1/chat/completions') return void res.writeHead(404).end('{}');
      if (o.status) return void res.writeHead(o.status, { 'content-type': 'application/json' }).end('{"error":{"message":"this is how it fails"}}');
      const body = JSON.parse(raw) as { stream?: boolean; tools?: { function: { name: string } }[]; messages: { role: string; content: string | { text?: string }[] | null }[] };
      const said: Said[] = body.messages.map((m) => ({ role: m.role, content: typeof m.content === 'string' ? m.content : (m.content ?? []).map((c) => c.text ?? '').join('\n') }));
      const at = said.map((m) => m.role).lastIndexOf('user');
      const asked: Asked = { all: said.map((m) => m.content).join('\n'), last: said[at]?.content ?? '', results: said.slice(at + 1).filter((m) => m.role === 'tool').map((m) => m.content) };
      requests.push(asked);
      keys.push(req.headers.authorization);
      const policy = [...(o.mistake ? [MISTAKES[o.mistake]] : []), ...GOOD, [/Write the CSS/, memoryRule] as const].find(([re]) => re.test(asked.last))?.[1];
      // Anything else is a question of small talk, or OpenHub asking for a summary: what was sent, shortened.
      let move: Move = policy ? policy(asked) : /summar/i.test(asked.all) ? asked.all.slice(0, 4000) : 'Yes';
      const calls: object[] = [];
      if (typeof move !== 'string') {
        const { call, args } = move;
        const name = body.tools?.map((t) => t.function.name).find((t) => t.endsWith(call));
        if (name) calls.push({ index: 0, id: `call_${++n}`, type: 'function', function: { name, arguments: JSON.stringify(args) } });
        move = name ? '' : `There is no tool ${call}.`;
      }
      const usage = { prompt_tokens: Math.ceil(raw.length / 4), completion_tokens: 10 };
      const finish_reason = calls.length ? 'tool_calls' : 'stop';
      const message = { role: 'assistant', content: move, ...(calls.length ? { tool_calls: calls } : {}) };
      if (!body.stream) return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message, finish_reason }], usage }));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: message }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason }], usage })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, requests, keys, close: () => new Promise((r) => (server.closeAllConnections(), server.close(() => r()))) };
}
