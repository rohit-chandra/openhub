import type { Feeling } from '../../../src/shared/feelings';

/**
 * What Agent Smith says on the start screen. Every line is written here, none by a model: no tokens,
 * no network. A few a day, and none twice before its list has run out.
 */
export const LINES = {
  morning: ['Morning. Coffee first, then the bug.', 'You’re early. I respect that.', 'Morning. Shall we break something?'],
  afternoon: ['Afternoon. Where were we?', 'Back from lunch? The code waited.', 'Afternoon. The bug had lunch too.'],
  evening: ['Evening. One more thing, or one more hour?', 'Still here? Same.', 'Evening. Famous last words: “quick fix”.'],
  owl: ['It’s late. I won’t tell anyone.', 'The bug will still be there tomorrow.', 'Night shift. I brought a lantern.'],
  again: ['Oh, you again. Good.', 'Back already? I’d just sat down.', 'New session, clean slate.', 'I knew you’d be back.'],
  snow: ['Snow on the message box. Not my ticket.', 'I’m not shovelling that.', 'Click the snow. Go on.'],
  rain: ['Good day to stay in and refactor.', 'I brought an umbrella. Where’s yours?', 'Rain. At least it isn’t in production.'],
  wind: ['Hold on to your hat. I am.', 'My scarf has its own event loop.', 'Good day for moving fast.'],
  storm: ['Count the seconds. Divide by three.', 'Good time to push to a remote.'],
  strike: ['That one was close.', 'I felt that in my antenna.'],
  aurora: ['Look up. No, higher.', 'Best light show with zero dependencies.'],
  fullMoon: ['Full moon. Expect odd behaviour in CI.'],
  star: ['Shooting star. I wished for green tests.', 'Did you see that one?'],
  landSnow: ['That’s a me-shaped hole.', 'Soft landing. Mostly.'],
  landRain: ['Splash. Worth it.', 'My feet are wet now.'],
  witty: ['Naming things: still unsolved.', 'It works on my machine. I am the machine.', 'Another tab. Of course.', 'I read the docs. Somebody had to.', 'I’d type it for you, but look at these hands.', 'No meetings on this message box. You’re welcome.', 'Legacy code: it worked, so nobody asked.', '“One small change.” Sure.'],
  cheer: ['Small steps. They add up.', 'Nobody gets it right first time. Not even CI.', 'Stuck is part of the job. Keep going.', 'Take a walk. Bugs hate that.', 'You’ve got this. I’ve got snacks.', 'Hard problem. Right person.'],
  angel: ['Symmetrical. Ship it.', 'I should do that more.'],
  manUp: ['Looks nothing like me. Good.', 'Built it with no config.'],
  manDown: ['He had a name, you know.', 'Rebuild scheduled.'],
  trick: ['Three balls, no dependencies.', 'I practise while you read.'],
  happy: ['Good session, this.', 'Hm-hm-hm.'],
  proud: ['Look at us.', 'Good day. I’m telling people.'],
  down: ['Not my best hour.', 'A pat would help.'],
  tooMuch: ['Okay. That’s enough patting.', 'I’m filing a ticket about this.'],
  grumpy: ['Hmph.', 'Give me twenty seconds.'],
  bored: ['No rush.', 'Anything? A typo, even?'],
  sleepy: ['It’s past eleven. Commit and go to bed?', 'My lantern’s running low.'],
  /** A pack of its own, off until it is switched on (`opencodeHub.avatar.memes`). */
  meme: ['You’re absolutely right. I haven’t read it yet.', 'Run it again. Change nothing.', 'It’s DNS. What was the question?', 'node_modules needs its own postcode.', 'Temporary fix. See you in ten years.', 'It compiles. Nobody move.', 'Tokens spent. Wisdom gained. Mostly tokens.', 'Bot one: add it. Bot two: remove it. Me: snacks.', 'Fixed one bug. Met two new ones.'],
  friday: ['Friday deploy? I’ll get my helmet.', 'It’s Friday. Merge gently.', 'Straight to main? On a Friday? Respect.'],
} as const satisfies Record<string, readonly string[]>;
export type RemarkKind = keyof typeof LINES;

/** What he picks from by himself: dry lines and kind ones in turn, and mostly kind ones when things go badly. */
const BY_FEELING: Record<Feeling, readonly RemarkKind[]> = {
  calm: ['witty', 'cheer', 'witty'],
  happy: ['happy', 'witty', 'cheer'],
  proud: ['proud', 'cheer'],
  down: ['down', 'cheer', 'cheer'],
  grumpy: ['grumpy'],
  bored: ['bored', 'witty'],
  sleepy: ['sleepy', 'cheer'],
};
export function kindsFor(feeling: Feeling, now: number, memes: boolean): readonly RemarkKind[] {
  const light = feeling !== 'down' && feeling !== 'grumpy';
  return [...BY_FEELING[feeling], ...(light && memes ? (['meme', 'meme'] as const) : []), ...(light && new Date(now).getDay() === 5 ? (['friday'] as const) : [])];
}

export const PER_DAY = 6;
/** Between two remarks, whatever happens. */
export const GAP_MS = 40_000;

/** What is kept between windows: how many today, and which lines of each list are used up. */
export interface RemarkState {
  day: string;
  count: number;
  used: Partial<Record<RemarkKind, number[]>>;
}
const isList = (v: unknown): v is number[] => Array.isArray(v) && v.every((i) => Number.isInteger(i));

export class Remarks {
  private at = -Infinity;
  private state: RemarkState;
  constructor(
    saved: unknown,
    private readonly save: (s: RemarkState) => void,
    private readonly random: () => number = Math.random,
  ) {
    const s = (saved ?? {}) as Partial<RemarkState>;
    const used: RemarkState['used'] = {};
    for (const k of Object.keys(LINES) as RemarkKind[]) if (isList(s.used?.[k])) used[k] = s.used[k].filter((i) => i >= 0 && i < LINES[k].length);
    this.state = { day: typeof s.day === 'string' ? s.day : '', count: typeof s.count === 'number' && s.count >= 0 ? s.count : 0, used };
  }
  /** He has said something today. */
  spokeOn(day: string): boolean {
    return this.state.day === day && this.state.count > 0;
  }
  /** A line for this moment, or undefined: the day's few are spent, or one was only just said. Call `said` once it is on screen. */
  pick(kind: RemarkKind, day: string, now: number): { text: string; said: () => void } | undefined {
    const today = this.state.day === day ? this.state.count : 0;
    if (today >= PER_DAY || now - this.at < GAP_MS) return undefined;
    const lines = LINES[kind];
    let used = this.state.used[kind] ?? [];
    if (used.length >= lines.length) used = [];
    const left = lines.map((_, i) => i).filter((i) => !used.includes(i));
    const i = left[Math.min(left.length - 1, Math.floor(this.random() * left.length))];
    return {
      text: lines[i],
      said: () => {
        this.at = now;
        this.state = { day, count: today + 1, used: { ...this.state.used, [kind]: [...used, i] } };
        this.save(this.state);
      },
    };
  }
}
