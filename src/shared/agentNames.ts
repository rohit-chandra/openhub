/**
 * Names and looks for the sub-agents of a turn. A name hints at the job ("Ledger" checks the
 * refunds, "Litmus" runs the tests), so the picture can be read without its small print; no two
 * agents of a turn share one. No `vscode`, no Node.
 */

/** Jobs, most specific first, with names that suit them. */
const JOBS: readonly [RegExp, readonly string[]][] = [
  [/\b(secur\w*|vulnerab\w*|secrets?|auth\w*|permissions?|crypto\w*|passwords?|xss|csrf|cve)\b/, ['Cipher', 'Padlock', 'Sentinel', 'Moat']],
  [/\b(tests?|testing|e2e|unit|coverage|vitest|jest|pytest|qa)\b/, ['Litmus', 'Gauntlet', 'Crucible', 'Hurdle']],
  [/\b(docs?|documentation|readme|guides?|changelog|manual|lectures?|notes?|spec)\b/, ['Footnote', 'Quill', 'Margin', 'Inkwell']],
  [/\b(refunds?|billing|invoices?|ledgers?|accounting|vat|tax(?:es)?|pric\w+|costs?|usage)\b/, ['Ledger', 'Tally', 'Abacus', 'Mint']],
  [/\b(card|cards|checkout|stripe|payments?|paypal|subscriptions?)\b/, ['Swipe', 'Turnstile', 'Coin', 'Purse']],
  [/\b(perf\w*|speed|slow|latency|benchmark\w*|bench|memory|quantization|cach\w+)\b/, ['Stopwatch', 'Slipstream', 'Throttle', 'Featherweight']],
  [/\b(databases?|sql|schema|migrations?|quer(?:y|ies)|postgres|sqlite|tables?)\b/, ['Silo', 'Quarry', 'Bedrock', 'Archive']],
  [/\b(ui|ux|css|styles?|design|layout|frontend|components?|theme|colou?rs?|webview|screens?|accessib\w*)\b/, ['Easel', 'Swatch', 'Mosaic', 'Stencil']],
  [/\b(deploy\w*|release|ci|cd|build|docker|infra\w*|pipeline|workflows?|kubernetes)\b/, ['Gantry', 'Launchpad', 'Conveyor', 'Keystone']],
  [/\b(apis?|endpoints?|servers?|serving|network|http|requests?|routes?|routing|webhooks?|engines?)\b/, ['Relay', 'Switchboard', 'Courier', 'Beacon']],
  [/\b(bugs?|fix\w*|crash\w*|errors?|broken|debug\w*|flaky|fail\w*)\b/, ['Tweezers', 'Splint', 'Gremlin', 'Solder']],
  [/\b(refactor\w*|clean\w*|rename|simplif\w*|dead code|migrate|move)\b/, ['Chisel', 'Origami', 'Broom', 'Sandpaper']],
  [/\b(translat\w*|locali[sz]\w*|i18n|languages?)\b/, ['Phrasebook', 'Dragoman']],
  [/\b(git|commits?|branch\w*|diffs?|history|pull requests?|prs?)\b/, ['Timeline', 'Graft', 'Bookmark']],
  [/\b(plan\w*|architect\w*|roadmap|strateg\w*)\b/, ['Blueprint', 'Mapmaker', 'Gambit']],
  [/\b(web|internet|online|compar\w*|research\w*|sources?|articles?|papers?|options?)\b/, ['Almanac', 'Atlas', 'Telescope', 'Magpie']],
  [/\b(review\w*|audit\w*|verif\w*|check\w*|valid\w*|inspect\w*)\b/, ['Loupe', 'Plumbline', 'Caliper', 'Spyglass']],
  [/\b(find|search\w*|look|explor\w*|locate|map|where|read|scan\w*|list|understand\w*)\b/, ['Compass', 'Lantern', 'Bloodhound', 'Periscope']],
  [/\b(writ\w+|draft\w*|summar\w*|report\w*|text|copy)\b/, ['Inkling', 'Verse', 'Typeset']],
  [/\b(data|csv|json|parse\w*|logs?|metrics?|charts?|analy[sz]\w*)\b/, ['Prism', 'Sieve', 'Hopper']],
];
const OTHERS = ['Juniper', 'Marlow', 'Pepper', 'Onyx', 'Cricket', 'Nimbus', 'Rook', 'Clover', 'Zephyr', 'Biscuit', 'Saffron', 'Thistle', 'Comet', 'Maple', 'Pebble', 'Bramble', 'Dynamo', 'Fern', 'Quartz', 'Waffle'];

/** How many looks of Agent Smith there are for sub-agents (`webview/src/agents/`). */
export const AGENT_LOOKS = 9;

export interface AgentIdentity {
  name: string;
  /** Which look, 0 to `AGENT_LOOKS` - 1. */
  look: number;
}

/**
 * Names for tasks, in the order the agents were started. An agent keeps its name when others
 * join: only those before it count.
 */
export function nameAgents(tasks: readonly string[]): AgentIdentity[] {
  const used = new Set<string>();
  return tasks.map((task, i) => {
    const text = task.toLowerCase();
    // The job that is named first in the task is usually what it is about.
    const jobs = JOBS.map(([re, names]) => ({ at: re.exec(text)?.index ?? -1, names })).filter((j) => j.at >= 0);
    let name = jobs.flatMap((j) => j.names).find((n) => !used.has(n));
    // The first name of each job that fits is tried before any second one.
    name = jobs.map((j) => j.names[0]).find((n) => !used.has(n)) ?? name ?? OTHERS.find((n) => !used.has(n));
    if (!name) {
      const base = OTHERS[i % OTHERS.length];
      let k = 2;
      while (used.has(`${base} ${k}`)) k++;
      name = `${base} ${k}`;
    }
    used.add(name);
    return { name, look: i % AGENT_LOOKS };
  });
}
