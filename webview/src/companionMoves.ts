import { useEffect, useRef } from 'preact/hooks';
import { Manners, RANDOM_DANCES, Singing, agentShow, moveFor, movesSetting, turnKey } from '../../src/shared/avatarMoves';
import type { MoveContext, MoveName, MovesSetting } from '../../src/shared/avatarMoves';
import type { ViewState } from '../../src/shared/protocol';
import { winterMove, winterMoveFor } from '../../src/shared/winter';
import { providerBrand } from '../../src/shared/providerColors';
import { agentsRunning } from '../../src/shared/subagents';
import type { AvatarHandle } from './avatar/index';
import type { Mood } from './avatar/face';
import { store } from './store';
import { voiceLevel } from './voiceLevel';

/** What the moves can ask of the avatar. Optional: an older avatar bundle has no moves. */
type MovesHandle = Partial<Pick<AvatarHandle, 'play' | 'setAura' | 'setClones' | 'setSinging'>>;

const reducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
/** On the winter start screen: the first time snow settles on his hat, and about how often after that. */
const SNOW_FIRST_MS = 12_000;
const SNOW_EVERY_MS = 60_000;
/** The user typed this recently: no move now. */
const TYPING_MS = 1600;

/** The colour a colour sweep goes to: the new model's maker's, or undefined (his own teal) when provider colours are off. */
const accentOf = (s: ViewState): string | undefined => (s.providerColors ? providerBrand(s.engine, s.model).color : undefined);

/**
 * Plays Agent Smith's moves on the roamer's avatar: it watches the view state for what calls for
 * a move (`moveFor`), keeps the manners (`Manners`), shows the running sub-agents as copies and
 * aura levels, and sings while the user dictates and speaks. All decisions are the pure code in
 * `src/shared/avatarMoves.ts`; this only feeds it and hands the result to the avatar.
 *
 * @param handle the avatar, once its bundle has loaded
 * @returns `dance` for a double-click on him, and `sync` to call when the avatar handle arrives
 */
export function useCompanionMoves(handle: { current: MovesHandle | undefined }, opts: { /** The winter look is on: the winter moves too. */ winter: boolean; /** Snow falls on the start screen now. */ snowing: boolean; moves: MovesSetting | undefined; hidden: boolean; mood: Mood; held: () => boolean }): { dance: () => void; sync: () => void; /** One of his short moves, with the usual manners. */ play: (move: MoveName) => void } {
  const latest = useRef(opts);
  latest.current = opts;
  const api = useRef({ dance: () => undefined as void, sync: () => undefined as void, play: (_: MoveName) => undefined as void });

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
    const play = (m: { move: MoveName; to?: string } | undefined) => {
      if (m) handle.current?.play?.(m.move, m.move === 'colourSweep' ? { to: m.to } : undefined);
      schedule();
    };
    /** A move that waits in the queue is tried again when it may play. */
    const schedule = () => {
      clearTimeout(timer);
      const wait = manners.nextPoll(Date.now());
      if (wait !== undefined) timer = setTimeout(() => play(manners.poll(Date.now(), ctx())), wait);
    };
    /** The states (not moves): copies and aura for running sub-agents, and singing. */
    const sync = () => {
      const s = store.state;
      const o = latest.current;
      const show = agentShow(o.held() ? 0 : agentsRunning(s.messages), o.moves);
      handle.current?.setClones?.(show.clones);
      handle.current?.setAura?.(show.aura);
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
      const move = latest.current.winter ? ((everyday && winterMove(everyday)) ?? noSnow(winterMoveFor(prev, next), next)) : everyday;
      prev = next;
      sync();
      if (move) play(manners.offer(move, Date.now(), ctx(), { to: move === 'colourSweep' ? accentOf(next) : undefined }));
    });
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
    api.current.dance = () => play(manners.offer(latest.current.winter ? 'caneDance' : RANDOM_DANCES[Math.floor(Math.random() * RANDOM_DANCES.length)], Date.now(), ctx(), { user: true }));
    return () => {
      off();
      clearTimeout(timer);
      clearTimeout(snowTimer);
      cancelAnimationFrame(raf);
    };
  }, []);

  // The setting, the panel or his state changed: the states follow, and a waiting move may play.
  useEffect(() => api.current.sync(), [opts.moves, opts.hidden, opts.mood]);

  return { dance: () => api.current.dance(), sync: () => api.current.sync(), play: (move) => api.current.play(move) };
}
