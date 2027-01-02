import { stepCommand, stepKind } from './steps';
import type { BackgroundTask } from './turnStatus';
import type { ChatMessage, EngineCapabilities, ToolPart } from './types';

/**
 * Commands that run on while the chat goes on: which ones are servers, where a server can be
 * opened, and what the chat keeps of a task once it is over. Pure, shared with the webview.
 */

/** A background task that is over. */
export interface EndedTask {
  id: string;
  label: string;
  command?: string;
  startedAt: number;
  endedAt: number;
  /** `you`: stopped from its card. `agent`: something else ended it (the agent, the engine closing). Unset: it ran to its end. */
  stoppedBy?: 'you' | 'agent';
  exitCode?: number;
  /** It ended by itself and failed. */
  failed?: boolean;
  /** The end of what it printed. */
  output?: string;
  outputPath?: string;
}

/** Where in a conversation tasks ended: a folded card after the message that was the last one then. */
export interface BackgroundMark {
  id: string;
  /** The message it stands after; unset before any message. */
  afterId?: string;
  at: number;
  tasks: EndedTask[];
}

/** Tasks stopped within this long of each other share one card. */
export const TOGETHER_MS = 2500;
/** How many cards are kept per conversation, and for how many conversations. */
export const MARKS_KEPT = 40;
export const MARK_SESSIONS_KEPT = 60;
/** How much of a task's output is kept with its card. */
export const MARK_OUTPUT = 4000;

/** Add a task that ended to a conversation's cards. */
export function addMark(marks: readonly BackgroundMark[], task: EndedTask, afterId: string | undefined, id: string): BackgroundMark[] {
  const last = marks[marks.length - 1];
  const kept: EndedTask = { ...task, ...(task.output ? { output: task.output.slice(-MARK_OUTPUT) } : {}) };
  // "Stop all": one card for the tasks that were stopped together.
  if (last && task.stoppedBy && last.afterId === afterId && task.endedAt - last.at < TOGETHER_MS && last.tasks.every((t) => t.stoppedBy === task.stoppedBy)) {
    return [...marks.slice(0, -1), { ...last, tasks: [...last.tasks.filter((t) => t.id !== task.id), kept] }];
  }
  return [...marks, { id, afterId, at: task.endedAt, tasks: [kept] }].slice(-MARKS_KEPT);
}

/** One line for a card: "You stopped npm test", "Ended npm test · exit code 1". */
export function markTitle(tasks: readonly EndedTask[]): string {
  const by = tasks[0]?.stoppedBy;
  if (tasks.length > 1) return by === 'you' ? `You stopped ${tasks.length} background tasks` : `${tasks.length} background tasks ${by ? 'stopped' : 'ended'}`;
  return by === 'you' ? 'You stopped' : by ? 'Stopped' : 'Ended';
}

/** A shell command split into the simple commands it is made of, without `cd`, variables and wrappers. */
export function simpleCommands(command: string): string[] {
  return command
    .replace(/\\\r?\n/g, ' ')
    .split(/&&|\|\||;|\n|\|/)
    .map((c) =>
      c
        .trim()
        .replace(/^\(+\s*/, '')
        .replace(/^(?:[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s+)+/, '')
        .replace(/^(?:(?:sudo|nohup|time|exec|env|command|cross-env(?:-shell)?|dotenv(?:\s+-\S+(?:\s+\S+)?)*\s+--|mise\s+exec(?:\s+[^-\s]\S*)*\s+--|uv\s+run|poetry\s+run|pipenv\s+run|pdm\s+run|hatch\s+run|bundle\s+exec|npx(?:\s+-y|\s+--yes)?|pnpm\s+(?:exec|dlx)|yarn\s+dlx|bunx)\s+)+/i, '')
        .replace(/^(?:[A-Za-z_]\w*=\S*\s+)+/, ''),
    )
    .filter((c) => c && !/^cd\s/.test(c));
}

/** Commands that serve or watch until they are stopped. Each is tested against one simple command. */
const SERVERS: RegExp[] = [
  /^(?:npm|pnpm|yarn|bun)(?:\s+(?:--(?:prefix|cwd|dir|filter|workspace)|-[CFw])\s+\S+|\s+--?\S+)*(?:\s+(?:run|run-script|workspace\s+\S+))?\s+(?:dev|start|serve|server|watch|preview|storybook)(?::[\w:-]+)?(?=\s|$)/,
  /^(?:vite|webpack-dev-server|webpack\s+serve|next\s+(?:dev|start)|nuxt\s+(?:dev|start|preview)|astro\s+(?:dev|preview)|remix\s+dev|react-scripts\s+start|ng\s+serve|gatsby\s+develop|expo\s+start|parcel|storybook\s+dev|start-storybook|svelte-kit\s+dev|vitepress\s+dev|docusaurus\s+start|eleventy\s+--serve|wrangler\s+dev|netlify\s+dev|vercel\s+dev|turbo\s+(?:run\s+)?dev|nx\s+serve)(?=\s|$)(?!.*\sbuild\b)/,
  /^(?:nodemon|ts-node-dev|tsx\s+watch|node\s+--watch|http-server|live-server|browser-sync\s+start|json-server|serve)(?=\s|$)/,
  /^(?:python[\d.]*|py)(?:\s+-\S+)*?\s+(?:-m\s+)?(?:http\.server|flask\s+run|uvicorn|gunicorn|hypercorn|streamlit\s+run|jupyter(?:-lab|-notebook|\s+(?:lab|notebook)))(?=\s|$)/,
  /^(?:python[\d.]*|py)\s+(?:\S*\/)?manage\.py\s+runserver(?=\s|$)/,
  /^(?:uvicorn|gunicorn|hypercorn|daphne|flask\s+(?:\S+\s+)*run|fastapi\s+(?:dev|run)|streamlit\s+run|jupyter(?:-lab|-notebook|\s+(?:lab|notebook))|mkdocs\s+serve|celery\s+.*\bworker)(?=\s|$)/,
  /^(?:rails\s+(?:s|server)|(?:\S*\/)?bin\/(?:rails\s+(?:s|server)|dev)|puma|jekyll\s+serve|php\s+-S\s|php\s+artisan\s+serve|symfony\s+serve|mix\s+phx\.server|hugo\s+server|air|caddy\s+run|nginx\s+-g)(?=\s|$|\S)/,
  /^dotnet\s+watch(?=\s|$)/,
  // A script named for what it is: `node server.js`, `python app/dev-server.py`, `go run ./cmd/server`.
  /^(?:node|nodejs|deno(?:\s+run)?|bun(?:\s+run)?|ts-node|tsx|python[\d.]*|py|ruby|php|go\s+run)\s+(?:-\S+\s+)*(?:\S*[\\/])?(?:dev[-_.]?|http[-_.]?|web[-_.]?|api[-_.]?)?serve[rd]?(?:\.[a-z]{1,4})?(?=\s|$)/i,
  /^(?:\.\/|\.\\)?(?:mvnw?|gradlew?)(?:\.cmd|\.bat)?\s+(?:\S+\s+)*(?:spring-boot:run|quarkus:dev|quarkusDev|bootRun)(?=\s|$)/,
  /^docker(?:-compose|\s+compose)\s+(?:-\S+\s+(?:\S+\s+)?)*up(?=\s|$)(?!.*\s(?:-d|--detach)(?=\s|$))/,
  /^(?:kubectl\s+port-forward|ssh\s+-N|ngrok\s+http|cloudflared\s+tunnel|redis-server|mongod|ollama\s+serve|supabase\s+functions\s+serve)(?=\s|$)/,
  /^(?:tail\s+(?:-\S+\s+)*-[a-zA-Z]*[fF]\b|tail\s+--follow|journalctl\s+.*-f\b|(?:kubectl|docker(?:\s+compose)?)\s+logs\s+(?:\S+\s+)*(?:-f|--follow)(?=\s|$))/,
  /^(?:tsc|jest|vitest|rollup|esbuild|webpack|sass|tailwindcss|cargo)\b.*\s(?:--?watch(?:All)?|-w|watch)(?=\s|$|=true)/,
];

/** Whether a command serves or watches until it is stopped, so waiting for its end is pointless. */
export function isServerCommand(command: string | undefined): boolean {
  if (!command || command.length > 4000) return false;
  const c = command.trim();
  // Already sent to the background by the shell, or limited in time: it returns by itself.
  if (/(?:^|[^&])&\s*(?:disown\s*)?$/.test(c) || /^(?:g?timeout)\s/.test(c)) return false;
  return simpleCommands(c).some((s) => !/^(?:g?timeout)\s/.test(s) && !/\s(?:--help|--version)(?=\s|$)/.test(s) && SERVERS.some((re) => re.test(s)));
}

// eslint-disable-next-line no-control-regex
const LOCAL_URL = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d{2,5})?(?:\/[^\s"'<>)\]\u001b]*)?/i;

/** The address a server can be opened at: one it printed, else the port its command names. */
export function taskAddress(task: Pick<BackgroundTask, 'command' | 'output'>): string | undefined {
  // Colour codes sit inside the addresses dev servers print.
  // eslint-disable-next-line no-control-regex
  const said = LOCAL_URL.exec((task.output ?? '').replace(/\u001b\[[0-9;]*m/g, ''))?.[0];
  if (said) return said.replace(/0\.0\.0\.0|\[::1?\]/, 'localhost').replace(/[.,;:]+$/, '').replace(/\/$/, '');
  if (!isServerCommand(task.command)) return undefined;
  const port = /(?:--port[= ]|-p[= ]?|\bPORT=|http\.server\s+|runserver\s+(?:[\d.]+:)?|(?:localhost|127\.0\.0\.1|0\.0\.0\.0):)(\d{2,5})\b/.exec(task.command ?? '')?.[1];
  return port && Number(port) <= 65535 ? `http://localhost:${port}` : undefined;
}

/** "localhost:8001" for the card. */
export const addressLabel = (url: string): string => url.replace(/^https?:\/\//, '');

/** "41 of 63" from a test run's last lines ("[41/63] …", "41/63 passed"), where it says so. */
export function taskProgress(output: string | undefined): string | undefined {
  const lines = (output ?? '').trimEnd().split('\n').slice(-6).reverse();
  for (const l of lines) {
    const m = /(?:^|[\s[(])(\d{1,6})\s?(?:\/|of)\s?(\d{1,6})(?=[\])\s]|$)/.exec(l);
    if (m && Number(m[2]) > 1 && Number(m[1]) <= Number(m[2])) return `${m[1]} of ${m[2]}`;
  }
  return undefined;
}

/** `code` in a line for the agent: one line, no backticks of its own. */
const inline = (command: string): string => `\`${command.replace(/\s+/g, ' ').replace(/`/g, "'").trim().slice(0, 200)}\``;

/** What the agent is told with a message sent while commands it started were still running. */
export function stillRunningNote(commands: readonly string[]): string {
  const list = commands.map(inline).join(', ');
  return commands.length === 1
    ? `When this message was sent, ${list} was still running and its result was not known. Unless you have its result, do not wait for it and do not assume how it ends; if your answer depends on it, say that it is still running.`
    : `When this message was sent, these were still running and their results were not known: ${list}. Unless you have a result, do not wait for it and do not assume how it ends; if your answer depends on one, say that it is still running.`;
}

/** What the agent is told, with the next message, about tasks that ended since: for engines that do not tell it themselves. */
export function endedNote(tasks: readonly EndedTask[]): string {
  return tasks
    .map((t) => {
      const what = inline(t.command ?? t.label);
      if (t.stoppedBy === 'you') return `The user stopped the background command ${what}.`;
      if (t.stoppedBy) return `The background command ${what} was stopped before it finished.`;
      const how = t.exitCode === undefined ? (t.failed ? 'failed' : 'finished') : `finished with exit code ${t.exitCode}`;
      const tail = (t.output ?? '').trimEnd().slice(-1500);
      return `The background command ${what} ${how}.${tail ? ` The end of its output:\n${tail}` : ''}`;
    })
    .join('\n');
}

/**
 * The command the running reply waits for: the last assistant message's running shell step, not
 * one of a sub-agent. An engine that `yields` leaves its step open after it has gone on, so there
 * only a step with nothing after it holds the reply.
 */
export function commandInFront(messages: readonly ChatMessage[], how: EngineCapabilities['background']): { callId: string; command: string; startedAt?: number; part: ToolPart } | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'user') {
      // A message sent while it worked stands after the reply that is still running.
      if (m.steered) continue;
      return undefined;
    }
    for (let k = m.parts.length - 1; k >= 0; k--) {
      const p = m.parts[k];
      if (p.type === 'tool' && !p.parentCallId && !p.sub && (p.status === 'running' || p.status === 'pending') && stepKind(p.tool) === 'run') {
        const command = stepCommand(p.input);
        if (command) return { callId: p.callId, command, startedAt: p.startedAt, part: p };
      }
      if (how === 'yields' && (p.type !== 'notice')) return undefined;
    }
  }
  return undefined;
}

/** The cards of a conversation by the message they stand after; `''`: before the first. */
export function marksByMessage(marks: readonly BackgroundMark[], messages: readonly Pick<ChatMessage, 'id' | 'createdAt'>[]): Map<string, BackgroundMark[]> {
  const out = new Map<string, BackgroundMark[]>();
  const ids = new Set(messages.map((m) => m.id));
  for (const mark of marks) {
    let at = mark.afterId && ids.has(mark.afterId) ? mark.afterId : undefined;
    // Its message has another id after a reload, or was never known: the last one that is older.
    if (at === undefined) for (const m of messages) if (m.createdAt <= mark.at) at = m.id;
    out.set(at ?? '', [...(out.get(at ?? '') ?? []), mark]);
  }
  return out;
}
