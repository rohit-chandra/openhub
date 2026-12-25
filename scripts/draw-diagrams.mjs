#!/usr/bin/env node
// Draws the pictures of docs/ARCHITECTURE.md and the guide: docs/images/architecture.svg,
// message-journey.svg and releases.svg. They move by themselves (dots run along the arrows) and
// stand still with "reduce motion". No Chrome and no dependency: `npm run diagrams`.
//
// GitHub plays them from an <img>. The README must not use them: the Marketplace takes no SVG.
// Every arrow between two parts says what travels on it. Text is at least 12 px in a picture
// 1000 px wide, which is about the width GitHub shows.
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const out = path.join(path.resolve(import.meta.dirname, '..'), 'docs', 'images');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** Two colours for the icon tile and the border; the first one draws the arrows. */
const TONE = {
  chat: ['#2dd4bf', '#38a8f5'],
  host: ['#60a5fa', '#8b8cff'],
  opencode: ['#e8c547', '#f0a13a'],
  claude: ['#e08763', '#d9577b'],
  codex: ['#27c08d', '#2db8c8'],
  byok: ['#22d3ee', '#4b8dff'],
  copilot: ['#a371f7', '#c95be0'],
  tools: ['#f472b6', '#c76bff'],
  disk: ['#fbbf24', '#f08a4b'],
  calm: ['#8d95b8', '#aab1cf'],
};

/** Icons on a 24 px grid, drawn for this file. */
const ICON = {
  chat: 'M4 5h16v11H11l-4 4v-4H4zM8 9h8M8 12h5',
  smith: 'M12 6v-3M6 13a6 6 0 0 1 12 0v2a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5zM10 13v1.5M14 13v1.5',
  tabs: 'M3 6h7l2 2h9v11H3zM3 11h18',
  hub: 'M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M12 3v6M12 15v6M3 12h6M15 12h6',
  shield: 'M12 3l7 3v5c0 5-3 8-7 10c-4-2-7-5-7-10V6zM9 12l2 2l4-4',
  prompt: 'M4 6l6 6l-6 6M12 18h8',
  spark: 'M12 3l2 6.5L20.500 12L14 14.500L12 21l-2-6.500L3.500 12L10 9.500z',
  loop: 'M20 12a8 8 0 1 1-2.500-5.800M20 3v4h-4',
  key: 'M8 15m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0M11 12l8-8M16 7l3 3',
  pair: 'M4 8h6v8H4zM14 8h6v8h-6zM10 12h4',
  server: 'M4 5h16v6H4zM4 13h16v6H4zM8 8h.010M8 16h.010',
  cloud: 'M7 18a4 4 0 0 1 0-8a5.500 5.500 0 0 1 10.500 1A3.600 3.600 0 0 1 17 18z',
  code: 'M8 7l-5 5l5 5M16 7l5 5l-5 5',
  disk: 'M4 7c0-2 16-2 16 0v10c0 2-16 2-16 0zM4 7c0 2 16 2 16 0M4 12c0 2 16 2 16 0',
  folder: 'M3 6h6l2 2h10v11H3z',
  plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
  undo: 'M9 7L4 12l5 5M4 12h10a5 5 0 0 1 5 5v1',
  hand: 'M12 3v9M12 16h.010M4.500 20h15L12 4z',
  ask: 'M9 9a3 3 0 1 1 4 2.800c-1 .400-1 1.200-1 2.200M12 17.500h.010',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  waves: 'M4 10v4M8 7v10M12 4v16M16 8v8M20 10v4',
  frame: 'M4 5h16v14H4zM9 9l6 3l-6 3z',
  check: 'M5 13l4 4L19 7',
  chart: 'M5 20V11M12 20V4M19 20v-6',
  tag: 'M4 4h8l8 8l-8 8l-8-8zM8 8h.010',
  box: 'M4 8l8-4l8 4v9l-8 4l-8-4zM4 8l8 4l8-4M12 12v9',
  shop: 'M4 9l2-5h12l2 5M5 9v11h14V9M10 20v-6h4v6',
};

/** A picture: a dark card with a light in two corners, like the ones around it on the page. */
function picture(name, height, title, draw) {
  const defs = [];
  const used = new Set();
  const under = [];
  const over = [];
  let flows = 0;
  const grad = (tone) => {
    if (!used.has(tone)) {
      used.add(tone);
      defs.push(`<linearGradient id="${tone}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${TONE[tone][0]}"/><stop offset="1" stop-color="${TONE[tone][1]}"/></linearGradient>`);
    }
    return `url(#${tone})`;
  };
  const text = (x, y, s, size, fill, weight = 400, more = '') => `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}"${more}>${esc(s)}</text>`;
  const icon = (x, y, size, tone, id) => `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${size * 0.26}" fill="${grad(tone)}"/><path transform="translate(${x + size * 0.22} ${y + size * 0.22}) scale(${(size * 0.56) / 24})" d="${ICON[id]}" fill="none" stroke="#0d1020" stroke-width="2.300" stroke-linecap="round" stroke-linejoin="round"/>`;
  const pill = (x, y, label, color) => {
    const w = Math.max(70, label.length * 6.1 + 20);
    over.push(`<rect x="${(x - w / 2).toFixed(1)}" y="${(y - 11).toFixed(1)}" width="${w.toFixed(1)}" height="22" rx="11" fill="#12162a" stroke="${color}" stroke-opacity=".5"/>`, text(x.toFixed(1), (y + 4).toFixed(1), label, 12, '#d5d9ea', 500, ' text-anchor="middle"'));
  };
  const g = {
    section: (x, y, s) => over.push(text(x, y, s, 13, '#8f97b8', 600)),
    box(x, y, w, h, tone, id, head, sub, small = false) {
      const t = small ? 34 : 40;
      under.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="#0d1020"/>`);
      over.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="16" fill="${TONE[tone][0]}" fill-opacity=".1" stroke="${grad(tone)}" stroke-opacity=".6" stroke-width="1.500"/>`, icon(x + (small ? 11 : 14), y + (small ? 18 : 17), t, tone, id), text(x + t + (small ? 21 : 26), y + 34, head, small ? 14 : 16, '#f1f3fb', 650), text(x + t + (small ? 21 : 26), y + 54, sub, small ? 11.5 : 12.5, '#a9b0cd'));
    },
    /** A part inside a box. */
    part(x, y, w, head, sub) {
      over.push(`<rect x="${x}" y="${y}" width="${w}" height="50" rx="11" fill="#0d1020" fill-opacity=".72"/>`, text(x + 12, y + 21, head, 13.5, '#f1f3fb', 600), text(x + 12, y + 39, sub, 12, '#a9b0cd'));
    },
    /** An arrow from one point to another with dots running along it, and what they carry. */
    flow(x1, y1, x2, y2, tone, label, at = 0.5) {
      const color = TONE[tone][0];
      const flat = Math.abs(y2 - y1) < 2;
      const k = 0.55;
      const c1 = flat ? [x1 + (x2 - x1) * k, y1] : [x1, y1 + (y2 - y1) * k];
      const c2 = flat ? [x2 - (x2 - x1) * k, y2] : [x2, y2 - (y2 - y1) * k];
      const d = x1 === x2 || flat ? `M${x1},${y1}L${x2},${y2}` : `M${x1},${y1}C${c1} ${c2} ${x2},${y2}`;
      const [sx, sy] = flat ? [Math.sign(x2 - x1), 0] : [0, Math.sign(y2 - y1)];
      const tip = `M${x2 - 9 * sx - 5 * sy},${y2 - 9 * sy - 5 * sx}L${x2 - 2 * sx},${y2 - 2 * sy}L${x2 - 9 * sx + 5 * sy},${y2 - 9 * sy + 5 * sx}`;
      under.push(`<path d="${d}" fill="none" stroke="${color}" stroke-opacity=".34" stroke-width="2"/><path class="flow" style="animation-delay:-${((flows++ * 0.37) % 1.8).toFixed(2)}s" d="${d}" fill="none" stroke="${color}" stroke-width="5" stroke-linecap="round"/><path d="${tip}" fill="none" stroke="${color}" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/>`);
      if (!label) return;
      const u = 1 - at;
      const on = (a, b, c, e) => (x1 === x2 || flat ? a + (e - a) * at : u ** 3 * a + 3 * u * u * at * b + 3 * u * at * at * c + at ** 3 * e);
      const x = on(x1, c1[0], c2[0], x2);
      const y = on(y1, c1[1], c2[1], y2);
      pill(x, y, label, color);
    },
    pill: (x, y, label, tone) => pill(x, y, label, TONE[tone][0]),
    step(x, y, n, tone, head) {
      over.push(`<circle cx="${x + 15}" cy="${y}" r="15" fill="${grad(tone)}"/>`, text(x + 15, y + 5, String(n), 14, '#0d1020', 700, ' text-anchor="middle"'), text(x + 39, y + 6, head, 16.5, '#f1f3fb', 650));
    },
  };
  draw(g);
  writeFileSync(
    path.join(out, `${name}.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 ${height}" width="1000" height="${height}" role="img" aria-label="${esc(title)}" font-family="Inter,'Segoe UI',system-ui,-apple-system,'Helvetica Neue',Arial,sans-serif">
<title>${esc(title)}</title>
<style>.flow{stroke-dasharray:0 44;animation:flow 1.8s linear infinite}@keyframes flow{to{stroke-dashoffset:-44}}@media(prefers-reduced-motion:reduce){.flow{animation:none;opacity:0}}</style>
<defs>${defs.join('')}<radialGradient id="g1" cx="0" cy="0" r="1" gradientTransform="translate(40 ${height}) scale(520 ${height * 0.9})" gradientUnits="userSpaceOnUse"><stop stop-color="#2dd4bf" stop-opacity=".15"/><stop offset="1" stop-color="#2dd4bf" stop-opacity="0"/></radialGradient><radialGradient id="g2" cx="0" cy="0" r="1" gradientTransform="translate(960 0) scale(560 ${height})" gradientUnits="userSpaceOnUse"><stop stop-color="#d97757" stop-opacity=".2"/><stop offset="1" stop-color="#d97757" stop-opacity="0"/></radialGradient></defs>
<rect width="1000" height="${height}" rx="28" fill="#0d1020"/><rect width="1000" height="${height}" rx="28" fill="url(#g1)"/><rect width="1000" height="${height}" rx="28" fill="url(#g2)"/>
${under.join('\n')}
${over.join('\n')}
</svg>
`,
  );
  console.log(`docs/images/${name}.svg`);
}

picture('architecture', 868, 'The parts of OpenHub and what travels between them, from the chat down to your own tools', (g) => {
  const A = 56, B = 222, C = 440, D = 594, E = 764;
  g.section(30, 36, 'What you see');
  g.box(30, A, 300, 74, 'chat', 'chat', 'Chat view', 'Sandboxed, no network of its own');
  g.box(350, A, 300, 74, 'claude', 'smith', 'Agent Smith', 'Shows what the agent is doing');
  g.box(670, A, 300, 74, 'host', 'tabs', 'Editor tabs', 'Agents, designs, compared replies');

  g.section(30, B - 12, 'In VS Code');
  g.box(30, B, 940, 138, 'host', 'hub', 'ChatController', 'Holds the state of the chat, and hands each message to the engine you picked');
  const w = 217;
  g.part(44, B + 74, w, 'Secret check', 'Every text, before it leaves');
  g.part(44 + (w + 14.7), B + 74, w, 'Approvals', 'Ask or Auto, command guard');
  g.part(44 + 2 * (w + 14.7), B + 74, w, 'Snapshots', 'Your files, to undo a reply');
  g.part(44 + 3 * (w + 14.7), B + 74, w, 'MCP client', 'For the last two engines');
  g.flow(105, A + 74, 105, B, 'chat', 'message, files');
  g.flow(250, B, 250, A + 74, 'claude', 'the reply, live');
  g.flow(500, B, 500, A + 74, 'claude', 'steps, moods');
  g.flow(820, B, 820, A + 74, 'host', 'the same state');

  g.section(30, C - 13, 'Engines');
  const X = [30, 222, 414, 606, 798];
  const engines = [
    ['opencode', 'prompt', 'opencode', 'The default', 'new message', 'HTTP, events'],
    ['claude', 'spark', 'Claude Code', 'Your Claude plan', 'new message', 'JSON lines'],
    ['codex', 'loop', 'Codex', 'Your ChatGPT plan', 'new message', 'JSON-RPC'],
    ['byok', 'key', 'Direct BYOK', 'Your own keys', 'the whole chat', 'HTTPS'],
    ['copilot', 'pair', 'Copilot', 'VS Code models', 'the whole chat', 'model API'],
  ];
  const yours = [
    ['server', 'opencode serve', 'Local server'],
    ['prompt', 'claude', 'A process per chat'],
    ['prompt', 'codex', 'One app-server'],
    ['cloud', 'Model APIs', 'Or a local model'],
    ['code', 'VS Code', 'Copilot, others'],
  ];
  engines.forEach(([tone, id, head, sub, down, talk], i) => {
    const mid = X[i] + 86;
    g.box(X[i], C, 172, 74, tone, id, head, sub, true);
    g.flow(mid, B + 138, mid, C, tone, down);
    g.box(X[i], D, 172, 74, 'calm', yours[i][0], yours[i][1], yours[i][2], true);
    g.flow(mid - 22, C + 74, mid - 22, D, tone);
    g.flow(mid + 22, D, mid + 22, C + 74, tone);
    // One pill over both arrows: what they speak, there and back.
    g.pill(mid, (C + 74 + D) / 2, talk, tone);
  });
  g.section(30, D - 13, 'Yours');

  g.section(30, E - 13, 'Files and tools');
  g.box(30, E, 300, 74, 'disk', 'disk', 'OpenHub’s folder', 'Sessions, usage, attached files');
  g.box(350, E, 300, 74, 'codex', 'folder', 'Your project', 'The files the agent works on');
  g.box(670, E, 300, 74, 'tools', 'plug', 'MCP servers', 'Started here, or on the web');
  g.flow(212, B + 138, 212, E, 'disk', 'saves', 0.105);
  g.flow(788, B + 138, 788, E, 'tools', 'tool calls', 0.105);
  g.flow(330, D + 74, 420, E, 'claude', 'edits, commands');
  g.flow(510, D + 74, 510, E, 'codex', 'edits, commands');
  g.flow(570, D + 74, 730, E, 'codex', 'their own tools', 0.62);
});

picture('message-journey', 374, 'Five steps of one message: send, work, ask, stream and finish', (g) => {
  const steps = [
    ['chat', 'Send', [['file', 'Files read', 'Word, Excel, PDF'], ['shield', 'Secrets out', 'Masked or saved'], ['undo', 'Snapshot', 'To undo it later']]],
    ['host', 'Work', [['prompt', 'Your engine', 'Your plan or key'], ['code', 'Edits, runs', 'In your project'], ['plug', 'MCP tools', 'The ones you left on']]],
    ['disk', 'Ask', [['hand', 'Approval', 'Allow, deny, always'], ['shield', 'Guard', 'Catches rm -rf ~'], ['ask', 'Questions', 'You answer in chat']]],
    ['claude', 'Stream', [['waves', 'One format', 'From every engine'], ['frame', 'Each frame', 'Drawn at most once'], ['smith', 'Agent Smith', 'Plays along']]],
    ['codex', 'Finish', [['check', 'Changes', 'Keep or undo each'], ['chart', 'Tokens, cost', 'Counted once'], ['disk', 'Saved', 'On your computer']]],
  ];
  const w = 174;
  const gap = 17.5;
  steps.forEach(([tone, head, cards], i) => {
    const x = 30 + i * (w + gap);
    g.step(x, 46, i + 1, tone, head);
    if (i < 4) g.flow(x + 52 + head.length * 9.3, 46, x + w + gap - 4, 46, tone);
    cards.forEach(([id, title, sub], k) => g.box(x, 84 + k * 90, w, 72, tone, id, title, sub, true));
  });
});

picture('releases', 330, 'A push is tested on three systems; when main is green, the release makes itself', (g) => {
  g.section(30, 36, 'Every push and pull request');
  g.box(30, 56, 300, 74, 'host', 'code', 'Lint, types, unit tests', 'Windows, macOS and Linux');
  g.box(350, 56, 300, 74, 'claude', 'prompt', 'Real engines', 'opencode, Claude Code, Codex');
  g.box(670, 56, 300, 74, 'chat', 'frame', 'Real windows', 'Chrome, and VS Code itself');
  g.section(30, 212, 'Main, when all of it is green');
  g.box(30, 226, 300, 74, 'disk', 'tag', 'A new version', 'From package.json, with its notes');
  g.box(350, 226, 300, 74, 'tools', 'box', 'One .vsix', 'Attached to the GitHub release');
  g.box(670, 226, 300, 74, 'codex', 'shop', 'The stores', 'VS Code updates it by itself');
  g.flow(290, 130, 290, 226, 'host', 'passed');
  g.flow(420, 130, 310, 226, 'claude', 'passed', 0.4);
  g.flow(740, 130, 322, 226, 'chat', 'passed', 0.3);
  g.flow(330, 263, 350, 263, 'disk');
  g.flow(650, 263, 670, 263, 'tools');
});
