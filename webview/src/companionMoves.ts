import { useEffect, useRef, useState } from 'preact/hooks';
import { Manners, RANDOM_DANCES, Singing, auraFor, moveAllowed, moveFor, movesSetting, turnKey, turnTools } from '../../src/shared/avatarMoves';
import type { Call, MoveContext, MoveName, MovesSetting } from '../../src/shared/avatarMoves';
import { ARRIVALS, IDLES, LONG_THINK_MS, THINKS, actFor, better, crewFor, pickOf, screenFor, vary } from '../../src/shared/actTriggers';
import { leftLabel, waitsUntil } from '../../src/shared/juiceBar';
import type { Bar } from '../../src/shared/juiceBar';
import { BAR, MOVE_SECONDS } from '../../src/shared/moveNames';
import type { ActName } from '../../src/shared/moveNames';
import type { TurnStatus } from '../../src/shared/turnStatus';
import { GRUMPY_MS, feltIn } from '../../src/shared/feelings';
import type { AvatarStyle } from '../../src/shared/protocol';
import type { ViewState } from '../../src/shared/protocol';
import { winterMove, winterMoveFor } from '../../src/shared/winter';
import { providerBrand } from '../../src/shared/providerColors';
import { agentsRunning } from '../../src/shared/subagents';
import type { AvatarHandle } from './avatar/index';
import type { Mood } from './avatar/face';
import { feelings } from './feelings';
import { link } from './start/link';
import { OPEN } from './start/bubble';
import { store, vscode } from './store';
import { voiceLevel } from './voiceLevel';

/** What the moves can ask of the avatar. Optional: an older avatar bundle has no moves. */
type MovesHandle = Partial<Pick<AvatarHandle, 'play' | 'stop' | 'setTurned' | 'setAura' | 'setCrew' | 'setSinging'>>;

const reducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
/** On the winter start screen: the first time snow settles on his hat, and about how often after that. */
const SNOW_FIRST_MS = 12_000;
const SNOW_EVERY_MS = 60_000;
const pick = <T,>(of: readonly T[]): T => of[Math.floor(Math.random() * of.length)];
/** What he does by himself needs this long without any other move before it. */
const QUIET_MS = 20_000;
/** Between two small screens beside him while he works, and between two of the things he gets lost in. */
const SCREEN_QUIET_MS = 12_000;
const THINK_EVERY_MS = 45_000;
/** In a quiet chat he does something by himself about this often (`data-idle-act-ms` on the test page). He dozes off after two minutes. */
const IDLE_EVERY_MS = 40_000;
/** While a plan limit lasts he looks this often whether he should be at the bar, and whether there is usage again. */
const BAR_LOOK_MS = 1000;
/** The user typed this recently: no move now. */
const TYPING_MS = 1600;

/** The colour a colour sweep goes to: the new model's maker's, or undefined (his own teal) when provider colours are off. */
const accentOf = (s: ViewState): string | undefined => (s.providerColors ? providerBrand(s.engine, s.model).color : undefined);

/**
 * Plays Agent Smith's moves on the roamer's avatar: it watches the view state for what calls for
 * a move (`moveFor`), keeps the manners (`Manners`), shows the running sub-agents as helpers
 * beside him and as aura levels, fills long waits (`actTriggers.ts`), and sings while the user dictates and speaks. All decisions are the pure code in
 * `src/shared/avatarMoves.ts` and `actTriggers.ts`; this only feeds it and hands the result to the avatar.
 *
 * @param handle the avatar, once its bundle has loaded
 * @returns `dance` for a double-click on him, and `sync` to call when the avatar handle arrives
 */
export function useCompanionMoves(handle: { current: MovesHandle | undefined }, opts: { style: AvatarStyle; /** The winter look is on: the winter moves too. */ winter: boolean; /** He wears a hat, of whatever kind. */ dressed: boolean; /** What of the juice bar there is room for; puts him where it can stand. */ bar: () => Bar; stands: () => boolean; /** The move that plays now. */ moving: () => string | undefined; /** Snow falls on the start screen now. */ snowing: boolean; moves: MovesSetting | undefined; hidden: boolean; mood: Mood; held: () => boolean; /** What the open turn is doing. */ status?: TurnStatus; /** He stands and nothing is in his way. */ free: () => boolean }): { /** He waits at the juice bar. */ atBar: boolean; /** He has just come: one of the ways to turn up. */ arrive: () => void; /** He came a moment ago. */ arrived: () => boolean; dance: () => void; sync: () => void; /** One of his short moves, with the usual manners. */ play: (move: MoveName) => void; /** A move of his own accord: now or not at all. */ now: (move: MoveName) => boolean; /** Ends one of these moves. */ stop: (moves: readonly MoveName[]) => void; /** A click on him. @returns false when he sulks and does not care for it */ pat: () => boolean } {
  const latest = useRef(opts);
  latest.current = opts;
  const cameAt = useRef(-Infinity);
  const [atBar, setAtBar] = useState(false);
  const api = useRef({ arrive: () => undefined as void, dance: () => undefined as void, sync: () => undefined as void, play: (_: MoveName) => undefined as void, now: (_: MoveName) => false as boolean, stop: (_: readonly MoveName[]) => undefined as void, pat: () => true as boolean });

  useEffect(() => {
    const manners = new Manners();
    const singing = new Singing();
    let prev: ViewState = store.state;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let raf = 0;

    const ctx = (): MoveContext => {
      const o = latest.current;
      return { setting: o.moves, turn: turnKey(store.state), reduced: reducedMotion(), busy: Date.now() - store.typingAt < TYPING_MS || o.hidden || o.mood === 'sleepy' || o.held() || document.hidden };
    };
    const play = (m: Call | undefined) => {
      if (m) {
        const { move, ...how } = m;
        handle.current?.play?.(move, move === 'colourSweep' ? { to: m.to } : how);
      }
      schedule();
    };
    /** A move that waits in the queue is tried again when it may play. */
    const schedule = () => {
      clearTimeout(timer);
      const wait = manners.nextPoll(Date.now());
      if (wait !== undefined) timer = setTimeout(() => play(manners.poll(Date.now(), ctx())), wait);
    };
    /** The states (not moves): helpers and aura for running sub-agents, and singing. */
    const sync = () => {
      const s = store.state;
      const o = latest.current;
      handle.current?.setCrew?.(crewFor(s, o.moves));
      handle.current?.setAura?.(o.held() ? 0 : auraFor(agentsRunning(s.messages), o.moves));
      const recording = !!s.dictation?.recording && movesSetting(o.moves) !== 'off';
      if (recording && !raf) raf = requestAnimationFrame(singFrame);
      if (!recording && !raf) handle.current?.setSinging?.(false);
    };
    /** Every frame while dictation records: sing while the user speaks. */
    const singFrame = () => {
      const recording = !!store.state.dictation?.recording && movesSetting(latest.current.moves) !== 'off';
      const level = voiceLevel.level;
      const on = singing.update(recording && !latest.current.held() && !latest.current.hidden, level, performance.now());
      handle.current?.setSinging?.(on, level);
      raf = recording ? requestAnimationFrame(singFrame) : 0;
    };
    /** On the start screen a snowman needs snow. */
    const noSnow = (m: MoveName | undefined, s: ViewState): MoveName | undefined => (m === 'buildSnowman' && s.messages.length === 0 && !latest.current.snowing ? undefined : m);
    const off = store.subscribe(() => {
      const next = store.state;
      if (next === prev) return;
      const everyday = moveFor(prev, next);
      // The third failure in a row: a small cloud of his own, once until something works again.
      if (prev.sessionId && prev.sessionId !== next.sessionId) feelings.forget();
      const felt = feltIn(prev, next);
      const cloud = felt.filter((f) => feelings.feel(f)).length > 0;
      if (felt.includes('worked')) manners.drop('cry');
      if (next.activity !== 'idle') turnBack();
      const move = cloud ? 'cry' : latest.current.winter ? ((everyday && winterMove(everyday)) ?? noSnow(winterMoveFor(prev, next), next)) : everyday;
      const call = better(move, actFor(prev, next));
      const over = prev.activity !== 'idle' && next.activity === 'idle';
      waits(next, over);
      prev = next;
      sync();
      // The limit says when it starts over: he waits for that at the bar, not asleep.
      if (call?.move === 'usageOut' && until !== undefined && barAllowed()) return;
      if (call) play(manners.offer({ ...vary(call, Math.random(), latest.current.dressed), ...(call.move === 'colourSweep' ? { to: accentOf(next) } : {}) }, Date.now(), ctx()));
    });
    // The plan's limit was reached and says when it starts over: until then he waits at the juice bar.
    let until: number | undefined, look: ReturnType<typeof setInterval> | undefined, set = '', read: ViewState['messages'] | undefined, leaves: ReturnType<typeof setTimeout> | undefined;
    const barAllowed = () => latest.current.style === 'buddy' && !reducedMotion() && moveAllowed('bar', latest.current.moves);
    const isAtBar = () => latest.current.moving() === 'bar';
    const waits = (s: ViewState, over = false) => {
      if (!over && read === s.messages && s.activity === 'idle') return;
      read = s.messages;
      const now = Date.now(), at = waitsUntil(s, now);
      if (at === until) return;
      until = at;
      clearInterval(look);
      look = undefined;
      if (at !== undefined) look = setInterval(tend, BAR_LOOK_MS);
      else leaveBar();
    };
    const leaveBar = () => {
      clearTimeout(leaves);
      set = '';
      setAtBar(false);
      if (isAtBar()) handle.current?.stop?.(['bar']);
    };
    const tend = () => {
      const now = Date.now(), o = latest.current;
      if (until === undefined) return;
      if (now >= until) {
        clearInterval(look);
        look = until = undefined;
        // One toast to it; without the bar his clock rings.
        if (!isAtBar()) return play(manners.offer('usageOut', now, ctx()));
        handle.current?.play?.('bar', { from: BAR.over, goesOn: true });
        leaves = setTimeout(leaveBar, (MOVE_SECONDS.bar - BAR.over) * 1000);
        return;
      }
      if (!barAllowed()) return void (set && leaveBar());
      if (o.hidden || document.hidden || !o.stands() || !handle.current?.play) return;
      const playing = o.moving();
      // He came with something else to do, or someone writes: the bar can wait.
      if (playing ? playing !== 'bar' : Date.now() - store.typingAt < TYPING_MS) return;
      const bar = o.bar(), key = JSON.stringify(bar);
      if (playing && key === set) return;
      const ends = until;
      handle.current.play('bar', { bar, stay: true, note: () => leftLabel(ends, Date.now()) });
      set = key;
      setAtBar(true);
    };
    waits(prev, true);

    // While he works a small screen shows what kind of step it is, once for each; a long think is one to get lost in.
    let shown: string | undefined, thoughtAt = Date.now(), lastThink: ActName | undefined;
    const work = setInterval(() => {
      const o = latest.current, now = Date.now();
      if (store.state.activity === 'idle' || !o.status || document.hidden) return;
      const running = turnTools(store.state.messages).filter((p) => p.status === 'running' && !p.parentCallId).at(-1);
      const act = screenFor(o.status, running?.tool, now), key = `${o.status.key}|${act}`;
      if (act && key !== shown && manners.now(act, now, ctx(), SCREEN_QUIET_MS)) {
        shown = key;
        return play({ move: act });
      }
      if (o.status.kind !== 'thinking' || now - o.status.since < LONG_THINK_MS || now - thoughtAt < THINK_EVERY_MS) return;
      const think = pickOf(THINKS, lastThink, o.dressed, Math.random());
      if (!manners.now(think, now, ctx(), SCREEN_QUIET_MS)) return;
      thoughtAt = now;
      lastThink = think;
      play({ move: think });
    }, 1000);

    api.current.arrive = () => {
      const o = latest.current, root = document.getElementById('root')?.dataset, c = ctx();
      if (o.style !== 'buddy' || root?.arrive === 'off' || c.busy) return;
      const state = (vscode.getState() as { arrival?: string } | undefined) ?? {};
      const asked = ARRIVALS.find((a) => a === root?.arrive), act = asked ?? pickOf(ARRIVALS, state.arrival, o.dressed, Math.random());
      const call = manners.offer(act, Date.now(), c);
      if (!call) return;
      cameAt.current = Date.now();
      vscode.setState({ ...state, arrival: act });
      play(call);
    };
    api.current.sync = () => {
      sync();
      play(manners.poll(Date.now(), ctx()));
    };
    // Snow settles on his hat now and then while the start screen is open and nothing goes on.
    const settle = () => {
      const s = store.state;
      if (latest.current.winter && latest.current.snowing && s.messages.length === 0 && s.activity === 'idle' && !manners.pending && latest.current.mood !== 'sleepy') play(manners.offer('shakeSnow', Date.now(), ctx()));
      snowTimer = setTimeout(settle, SNOW_EVERY_MS * (0.7 + Math.random() * 0.6));
    };
    let snowTimer = setTimeout(settle, SNOW_FIRST_MS);
    api.current.play = (move) => play(manners.offer(move, Date.now(), ctx()));
    /** He sulks with his back to you, and then it is forgotten. */
    let sulking: ReturnType<typeof setTimeout> | undefined;
    const turnBack = () => {
      if (sulking === undefined) return;
      clearTimeout(sulking);
      sulking = undefined;
      handle.current?.setTurned?.(false);
    };
    api.current.now = (move) => {
      const o = latest.current;
      if (o.style !== 'buddy' || o.mood !== 'idle' || until !== undefined || !handle.current?.play || !manners.now(move, Date.now(), ctx(), QUIET_MS)) return false;
      play({ move });
      return true;
    };
    api.current.stop = (moves) => {
      if (!handle.current?.stop) return;
      handle.current.stop(moves);
      manners.ended(Date.now());
    };
    api.current.pat = () => {
      const how = feelings.pat(), o = latest.current;
      if (how === 'liked' || o.style !== 'buddy' || movesSetting(o.moves) === 'off' || reducedMotion() || store.state.activity !== 'idle') return true;
      if (how === 'enough') {
        handle.current?.setTurned?.(true);
        sulking = setTimeout(turnBack, GRUMPY_MS);
      }
      link.sulks?.(how === 'enough' ? 'tooMuch' : 'grumpy');
      return how !== 'grumpy';
    };
    api.current.dance = () => sulking === undefined && play(manners.offer(pick(latest.current.winter ? ['caneDance', 'juggle'] : RANDOM_DANCES), Date.now(), ctx(), { user: true }));
    return () => {
      off();
      clearTimeout(timer);
      clearTimeout(snowTimer);
      clearInterval(look);
      clearTimeout(leaves);
      clearInterval(work);
      clearTimeout(sulking);
      cancelAnimationFrame(raf);
    };
  }, []);

  // The setting, the panel or his state changed: the states follow, and a waiting move may play.
  useEffect(() => api.current.sync(), [opts.moves, opts.hidden, opts.mood]);

  // In a quiet chat he does something by himself now and then. The start screen has habits of its own (`StartScene.tsx`).
  const lastIdle = useRef<ActName | undefined>(undefined);
  useEffect(() => {
    if (opts.mood !== 'idle' || opts.hidden) return;
    let timer: ReturnType<typeof setTimeout>;
    const every = Number(document.getElementById('root')?.dataset.idleActMs) || IDLE_EVERY_MS;
    const wait = () => {
      timer = setTimeout(() => {
        const s = store.state, o = latest.current;
        const quiet = s.messages.length > 0 && s.activity === 'idle' && s.windowFocused && !document.querySelector(OPEN) && !document.querySelector<HTMLTextAreaElement>('.input-box textarea')?.value;
        if (quiet && o.free()) {
          const act = pickOf(IDLES, lastIdle.current, o.dressed, Math.random());
          if (api.current.now(act)) lastIdle.current = act;
        }
        wait();
      }, every * (1 + Math.random() * 0.4));
    };
    wait();
    return () => {
      clearTimeout(timer);
      // Someone writes, or a turn begins: whatever he does for fun is over.
      api.current.stop(IDLES);
    };
  }, [opts.mood, opts.hidden]);

  return { atBar, arrive: () => api.current.arrive(), arrived: () => Date.now() - cameAt.current < 12_000, dance: () => api.current.dance(), sync: () => api.current.sync(), play: (move) => api.current.play(move), now: (move) => api.current.now(move), stop: (moves) => api.current.stop(moves), pat: () => api.current.pat() };
}
