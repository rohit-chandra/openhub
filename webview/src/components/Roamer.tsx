import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { MovesSetting } from '../../../src/shared/avatarMoves';
import { barFor } from '../../../src/shared/juiceBar';
import type { Bar } from '../../../src/shared/juiceBar';
import type { OutfitName } from '../../../src/shared/outfits';
import type { AvatarStyle } from '../../../src/shared/protocol';
import type { AvatarHandle } from '../avatar/index';
import type { Mood, WorkKind } from '../avatar/face';
import type { TurnStatus } from '../../../src/shared/turnStatus';
import type { Hold } from '../../../src/shared/startScene';
import { useCompanionMoves } from '../companionMoves';
import { hush } from '../start/bubble';
import { link } from '../start/link';
import type { Him } from '../start/link';
import { vscode } from '../store';
import { Avatar } from './Avatar';

/** What the character can do besides its moods. Optional: an older avatar bundle simply stands still. */
type RoamHandle = AvatarHandle & {
  /** Walk on the spot, turned left (-1) or right (1); 0 stands. */
  setWalk?(dir: -1 | 0 | 1, wade?: boolean): void;
  setCarried?(on: boolean): void;
  /** Float down under the propeller; `false` lands. */
  setFalling?(on: boolean, speed?: number): void;
};
const GRAVITY = 1400;
/** This far above the ground the propeller stops, and he drops the rest. */
const CUT_PX = 74;
/** How high he jumps to the side, and how hard he comes down (px per second). */
const HOP_PX = 24;
const HOP_LAND = 140;
interface RoamInfo {
  /** Body widths per second. */
  walkSpeed?: number;
  layout?: { bodyWidth?: number; footline?: number };
}

/** The canvas, in CSS pixels. */
const SIZE = 60;
/** Kept free at the box's right end, by the Send button. */
const RIGHT_GAP = 30;
const STROLL_AFTER_MS = 45_000;
// The avatar bundle says where his feet are and how fast he walks; these stand in until it has loaded.
const FOOTLINE = 0.827;
const BODY_WIDTH = 0.524;
/** Body widths per second. */
const WALK_SPEED = 0.591;
/** He comes up to pace, and down from it, in this long. */
const EASE_S = 0.25;
const FALL_PX_PER_S = 180;
/** How far the pointer moves before a press becomes a pick-up. */
const PICK_UP_PX = 4;

const info = (): RoamInfo => (window.OkiAvatar as unknown as RoamInfo | undefined) ?? {};
const reducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
/** How long he stands idle before a stroll. The test page shortens it (`data-roam-idle-ms`); the extension never sets it. */
const strollAfter = (): number => Number(document.getElementById('root')?.dataset.roamIdleMs) || STROLL_AFTER_MS;

function savedSpot(): number {
  const state = vscode.getState() as { roamerX?: unknown } | undefined;
  return typeof state?.roamerX === 'number' && state.roamerX >= 0 && state.roamerX <= 1 ? state.roamerX : 1;
}

/** What is over the message box, the upper one first: he stands on a card or on what runs in the background, and behind a line. */
const CARDS = ':scope > :is(.small-card, .bg-tray, .notice-rows, .att-line-row)';
const LINE = '.notice-line, .notice-rows, .att-line-row';
/** Approvals wait beside him: he keeps to the right end, where they leave room, and goes back to his place once they are answered. */
const ASKS = ':scope > .ask-lines';
/** How deep he stands behind a line: his eyes look over it. */
const BEHIND_PX = 10;
/** The least his helpers leave for the line that says what is running. */
const LINE_PX = 130;
/** Between the words of a line and the board of the juice bar. */
const WORDS_GAP = 3;
/** Where the words and buttons in here end, on screen; not the boxes round them, which may be as wide as the chat. */
function wordsEnd(el: Element): number {
  let end = 0;
  const range = document.createRange(), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    range.selectNodeContents(walk.currentNode);
    end = Math.max(end, range.getBoundingClientRect().right);
  }
  for (const b of el.querySelectorAll('button')) end = Math.max(end, b.getBoundingClientRect().right);
  return end;
}
/** What he stands on: the upper card while there is one, else the message box. */
const standsOn = (app: Element | null | undefined): Element | null | undefined => app?.querySelector(CARDS) ?? app?.querySelector('.input-box');

/**
 * Agent Smith, small, standing on the top edge of the message box. He strolls along the edge
 * when nothing has happened for a while, can be picked up and dropped anywhere in the chat
 * (he floats back down to the edge), and remembers where he stands.
 *
 * Nothing runs while he stands: one timer waits for the next stroll, and an animation frame
 * loop exists only while he walks or falls. Moving him is a transform, never layout.
 */
export function Roamer({ status, mood, work, style, accent, hidden, gaze, moves, winter, outfit, hold, snowing, windy }: { /** What he wears. */ outfit?: OutfitName;  /** What the open turn is doing. */ status?: TurnStatus; /** The wind blows on the start screen now. */ windy?: boolean; /** What he holds on the start screen. */ hold?: Hold; /** Snow falls on the start screen now. */ snowing?: boolean; /** Hat, scarf and winter moves. */ winter?: boolean; mood: Mood; work: WorkKind; style: AvatarStyle; accent?: string; hidden?: boolean; /** Held gaze: he keeps looking there and does not stroll (a turn that waits for background work). */ gaze?: { x: number; y: number }; /** `opencodeHub.avatar.moves`. */ moves?: MovesSetting }) {
  const layer = useRef<HTMLDivElement>(null);
  const el = useRef<HTMLDivElement>(null);
  const handle = useRef<RoamHandle | undefined>(undefined);
  const [poke, setPoke] = useState(0);
  const [calm, setCalm] = useState(!!link.calm);
  // Where he is: `spot` is his place along the edge (0 left, 1 right); `x`/`y` are the canvas's corner in the layer.
  const at = useRef({ spot: savedSpot(), x: 0, y: 0, mode: 'stand' as Him['mode'] });
  const raf = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const idle = useRef(false);
  const press = useRef<{ id: number; x: number; y: number; dx: number; dy: number; moved: boolean } | undefined>(undefined);
  const latest = useRef({ hold, gaze, hidden, winter });
  latest.current = { hold, gaze, hidden, winter };
  /** At the juice bar he stands on the message box itself, beside the line that says he waits, where there is room for both. */
  const onBox = useRef(false);
  const atBar = useRef(false);
  // His moves: what calls for one, the manners, copies and aura for sub-agents, singing (companionMoves.ts).
  const act = useCompanionMoves(handle, { style, moves, winter: !!winter, dressed: !!winter || !!outfit, snowing: !!snowing, hidden: !!hidden, mood, bar: () => barPlace(), stands: () => at.current.mode === 'stand', moving: () => el.current?.querySelector('canvas')?.dataset.move, status, held: () => at.current.mode === 'carried' || at.current.mode === 'fall' || at.current.mode === 'hop', free: () => at.current.mode === 'stand' && !edge()?.still });
  /**
   * A move that draws beside him, or helpers, need a wider canvas: it grows on the sides that need
   * it, so he stays where he is, and the hit area and his place on the edge stay those of the 60 px square.
   */
  const widen = (aspect: number, left: number) => {
    const canvas = el.current?.querySelector('canvas');
    if (!canvas) return;
    const w = Math.round(SIZE * Math.max(1, aspect));
    canvas.style.width = w > SIZE ? `${w}px` : '';
    canvas.style.marginLeft = w > SIZE ? `${Math.round((SIZE / 2 - left * SIZE) * 10) / 10}px` : '';
    if (el.current) el.current.dataset.reach = String(aspect);
    makeRoom();
  };
  /**
   * The line that says what is running shares the edge with his helpers: while they stand there it
   * keeps to the wider part they leave free, and gets shorter rather than run behind them.
   */
  const makeRoom = () => {
    const app = layer.current?.parentElement;
    const canvas = el.current?.querySelector('canvas');
    if (!app || !canvas) return;
    const wide = Number(canvas.dataset.crew ?? 0) > 0 && !!canvas.style.width;
    const width = layer.current!.clientWidth;
    const from = at.current.x + (parseFloat(canvas.style.marginLeft) || 0);
    const to = from + (parseFloat(canvas.style.width) || SIZE);
    const before = from >= width - to;
    app.toggleAttribute('data-helpers', wide);
    app.style.setProperty('--line-start', wide && !before ? `${Math.round(to)}px` : '0px');
    app.style.setProperty('--line-end', wide && before ? `${Math.round(width - from)}px` : '0px');
  };

  /**
   * The edge he stands on, in the layer's coordinates: how far left and right he may go, and where
   * his feet touch. A line over the message box (a notice, another session that waits) is drawn over
   * him, wherever he stands (`styles/notices.css`): he only stands still while it is there (`still`).
   */
  const edge = () => {
    const frame = layer.current?.getBoundingClientRect();
    const on = onBox.current ? layer.current?.parentElement?.querySelector('.input-box') : standsOn(layer.current?.parentElement);
    const box = on?.getBoundingClientRect();
    if (!frame || !box) return undefined;
    const asked = !!layer.current?.parentElement?.querySelector(ASKS);
    const start = box.left - frame.left;
    const max = Math.max(start, box.right - frame.left - SIZE - RIGHT_GAP);
    const left = asked ? max : start;
    // The counter stands on a line, not behind it.
    const still = !!on?.matches(LINE) && !atBar.current;
    const ground = box.top + (still ? BEHIND_PX : 0) - frame.top - (info().layout?.footline ?? FOOTLINE) * SIZE;
    return { min: left, max, still, ground, width: frame.width, height: frame.height };
  };
  const draw = () => {
    const node = el.current;
    if (!node) return;
    node.style.transform = `translate3d(${at.current.x.toFixed(1)}px, ${at.current.y.toFixed(1)}px, 0)`;
    node.dataset.state = at.current.mode;
    // How much room there is for helpers on either side, with enough left for the line that says what is running.
    const width = layer.current?.clientWidth ?? 0;
    if (at.current.mode === 'stand' && width) {
      const left = at.current.x + SIZE / 2, right = width - left, line = Math.max(LINE_PX, width * 0.45), half = SIZE / 2;
      handle.current?.setRoom?.((right - half >= line ? left : left - line) / SIZE, (left - half >= line ? right : right - line) / SIZE);
      makeRoom();
    }
    if (at.current.mode !== 'stand') hush();
    link.moved?.();
  };
  /** What of the juice bar there is room for where he stands, and on what. Only his own height moves, not his place along the edge. */
  const barPlace = (): Bar => {
    const app = layer.current?.parentElement, frame = layer.current?.getBoundingClientRect(), x = at.current.x + SIZE / 2;
    if (!app || !frame) return barFor(0.5, 0.5);
    const right = (frame.width - x) / SIZE;
    // Where the words over the message box end: he may stand beside them if the board still fits.
    let words = 0;
    for (const c of app.querySelectorAll(CARDS)) words = Math.max(words, wordsEnd(c) - frame.left);
    const beside = barFor((x - words - WORDS_GAP) / SIZE, right), low = beside.board !== 0 && x - words > SIZE * 0.8;
    if (low !== onBox.current || !atBar.current) {
      onBox.current = low;
      layer.current?.classList.toggle('beside', low);
      atBar.current = true;
      settle();
    }
    return low ? beside : barFor(x / SIZE, right);
  };
  /** To another height in one short glide. */
  const settle = () => {
    const node = el.current;
    if (!node) return;
    node.style.transition = reducedMotion() ? '' : 'transform 0.25s ease-in-out';
    stand();
    setTimeout(() => (node.style.transition = ''), 300);
  };
  /** Put him on the edge at his spot (unless he is in someone's hand or in the air). */
  const stand = () => {
    const e = edge();
    const a = at.current;
    if (!e || a.mode === 'carried' || a.mode === 'fall' || a.mode === 'hop') return;
    if (a.mode === 'stand') a.x = e.min + a.spot * (e.max - e.min);
    a.x = Math.min(e.max, Math.max(e.min, a.x));
    a.y = e.ground;
    draw();
  };
  const remember = () => {
    const e = edge();
    const a = at.current;
    // No room to choose from (an approval waits beside him): his place stays the one he had.
    if (!e || e.max <= e.min) return;
    a.spot = Math.min(1, Math.max(0, (a.x - e.min) / (e.max - e.min)));
    vscode.setState({ ...((vscode.getState() as object | undefined) ?? {}), roamerX: Number(a.spot.toFixed(3)) });
  };
  /** No stroll for now: the wait is called off, and a walk under way stops where he is. A fall always finishes. */
  const halt = () => {
    clearTimeout(timer.current);
    if (at.current.mode !== 'walk') return;
    cancelAnimationFrame(raf.current);
    handle.current?.setWalk?.(0);
    at.current.mode = 'stand';
    remember();
    draw();
  };

  /**
   * Walk along the edge to `spot`, then call `then`. The avatar walks on the spot and the canvas
   * is moved under him at his pace, easing in and out over a quarter of a second. He only walks
   * while idle (a mood change, a pick-up or a fall ends it), so the canvas moves only while the
   * avatar says he is walking (`data-walk`), and he is asked again when he is not.
   */
  const walkTo = (spot: number, then: () => void) => {
    const a = at.current;
    const e = edge();
    if (!e || a.mode !== 'stand') return;
    const dir = e.min + spot * (e.max - e.min) > a.x ? 1 : -1;
    const deep = !!link.ground?.deep;
    const speed = (deep ? 0.7 : 1) * (info().walkSpeed ?? WALK_SPEED) * (info().layout?.bodyWidth ?? BODY_WIDTH) * SIZE;
    const canvas = el.current?.querySelector('canvas');
    a.mode = 'walk';
    handle.current?.setWalk?.(dir, deep);
    let last = performance.now();
    let pace = 0;
    let refused = 0;
    const step = (now: number) => {
      const g = edge();
      if (!g || a.mode !== 'walk') return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const goal = g.min + spot * (g.max - g.min);
      const left = (goal - a.x) * dir;
      // An avatar that reports its walk and is not walking: ask again, and give up after a second of asking.
      const walking = canvas?.dataset.walk === undefined || canvas.dataset.walk === (dir > 0 ? 'right' : 'left');
      if (!walking) {
        handle.current?.setWalk?.(dir, deep);
        refused += dt;
        pace = 0;
      } else {
        refused = 0;
        // Full pace, or slower when the rest of the way is shorter than he needs to come to a stop.
        const want = left < speed * EASE_S * 0.5 ? Math.max(0.2, left / (speed * EASE_S * 0.5)) : 1;
        pace += Math.sign(want - pace) * Math.min(Math.abs(want - pace), dt / EASE_S);
        a.x += dir * speed * pace * dt;
      }
      a.y = g.ground;
      if ((goal - a.x) * dir <= 0.3 || refused > 1) {
        if (refused <= 1) a.x = goal;
        a.mode = 'stand';
        handle.current?.setWalk?.(0);
        remember();
        draw();
        return then();
      }
      draw();
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };
  /** Wait, then stroll: to another spot and (about every other time) back again. */
  const stroll = () => {
    clearTimeout(timer.current);
    if (!idle.current || reducedMotion()) return;
    const wait = strollAfter();
    timer.current = setTimeout(() => {
      const a = at.current;
      if (!idle.current || a.mode !== 'stand' || document.hidden || edge()?.still || el.current?.querySelector('canvas')?.dataset.move) return stroll();
      const home = a.spot;
      // Somewhere else: at least a quarter of the edge away.
      const far = home > 0.5 ? Math.random() * (home - 0.25) : home + 0.25 + Math.random() * (0.75 - home);
      const back = Math.random() < 0.5;
      walkTo(Math.min(1, Math.max(0, far)), () => {
        if (!back) return stroll();
        timer.current = setTimeout(() => (idle.current ? walkTo(home, stroll) : undefined), Math.min(1500, wait));
      });
    }, wait * (1 + Math.random() * 0.3));
  };

  /** One jump to the side, off what he made in the snow. */
  const hop = (dx: number, ms: number) => {
    const a = at.current;
    const e = edge();
    if (!e || a.mode !== 'stand') return;
    const from = a.x, to = Math.min(e.max, Math.max(e.min, from + dx)), started = performance.now();
    clearTimeout(timer.current);
    a.mode = 'hop';
    const step = (now: number) => {
      const g = edge();
      if (!g || a.mode !== 'hop') return;
      const k = Math.min(1, Math.max(0, (now - started) / ms));
      a.x = from + (to - from) * k;
      a.y = g.ground - HOP_PX * 4 * k * (1 - k);
      if (k === 1) {
        a.mode = 'stand';
        remember();
        draw();
        stroll();
        return link.ground?.land(HOP_LAND);
      }
      draw();
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };

  /** Let go of him: he floats straight down (with a little sway) to the edge below, and stays where he lands. */
  const drop = () => {
    const a = at.current;
    const e = edge();
    handle.current?.setCarried?.(false);
    if (!e) return;
    let x = Math.min(e.max, Math.max(e.min, a.x));
    const land = () => {
      a.x = x;
      a.y = e.ground;
      a.mode = 'stand';
      remember();
      draw();
      stroll();
      act.sync();
    };
    // Below the edge already, or no motion wanted: he is simply put down.
    if (reducedMotion() || a.y >= e.ground) return land();
    a.mode = 'fall';
    handle.current?.setFalling?.(true);
    const started = performance.now();
    let last = started;
    // On snow or water he lets go of the propeller for the last bit and lands with both feet.
    const heavy = link.ground;
    let v = heavy && e.ground - a.y < CUT_PX ? 0 : FALL_PX_PER_S;
    const step = (now: number) => {
      const g = edge();
      if (!g || a.mode !== 'fall') return;
      const dt = Math.min(0.05, (now - last) / 1000);
      if (heavy && g.ground - a.y < CUT_PX) v += GRAVITY * dt;
      a.y += v * dt;
      if (v <= FALL_PX_PER_S) a.x = Math.min(g.max, Math.max(g.min, x + Math.sin((now - started) / 260) * 5));
      last = now;
      if (a.y >= g.ground) {
        handle.current?.setFalling?.(false, heavy ? v : 0);
        if (heavy) x = a.x; // the hollow is where his feet are
        land();
        return link.ground?.land(v);
      }
      draw();
      raf.current = requestAnimationFrame(step);
    };
    draw();
    raf.current = requestAnimationFrame(step);
  };

  // For the start screen: where he is, a glance at a shooting star, and hello.
  useEffect(() => {
    let back: ReturnType<typeof setTimeout>[] = [];
    link.him = () => {
      const frame = layer.current?.getBoundingClientRect();
      if (!frame || !el.current) return undefined;
      const a = at.current;
      return { x: frame.left + a.x + SIZE / 2, y: frame.top + a.y + (info().layout?.footline ?? FOOTLINE) * SIZE, mode: a.mode, el: el.current, hold: latest.current.hold };
    };
    link.glance = (dir, ms) => {
      const free = () => !latest.current.gaze && at.current.mode === 'stand' && !latest.current.hidden;
      if (!free()) return;
      back.forEach(clearTimeout);
      handle.current?.setGaze?.(-dir * 0.9, -0.95);
      back = [setTimeout(() => free() && handle.current?.setGaze?.(dir * 0.9, -0.9), ms * 0.5), setTimeout(() => !latest.current.gaze && handle.current?.clearGaze?.(), ms + 700)];
    };
    // Not on top of the way he has just turned up.
    link.wave = () => void (act.arrived() || act.play('wave'));
    link.becalm = setCalm;
    // The ball in his hand is part of the winter outfit: without it he plays something else.
    link.act = (move) => at.current.mode === 'stand' && (latest.current.winter || (move !== 'tossLeft' && move !== 'tossRight')) && act.now(move);
    link.stop = act.stop;
    link.hop = hop;
    return () => {
      back.forEach(clearTimeout);
      link.him = link.glance = link.wave = link.becalm = link.act = link.stop = link.hop = undefined;
    };
  }, []);

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || at.current.mode === 'fall' || at.current.mode === 'hop') return;
    const frame = layer.current!.getBoundingClientRect();
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: e.clientX - frame.left - at.current.x, dy: e.clientY - frame.top - at.current.y, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    const p = press.current;
    const a = at.current;
    if (!p || p.id !== e.pointerId) return;
    if (!p.moved) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < PICK_UP_PX) return;
      p.moved = true;
      halt();
      a.mode = 'carried';
      handle.current?.setCarried?.(true);
      act.sync();
    }
    const frame = layer.current!.getBoundingClientRect();
    a.x = Math.min(frame.width - SIZE, Math.max(0, e.clientX - frame.left - p.dx));
    a.y = Math.min(frame.height - SIZE, Math.max(0, e.clientY - frame.top - p.dy));
    draw();
  };
  const onPointerUp = (e: PointerEvent) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    // The press is over (a late move event must not carry him again), but the click that follows
    // still needs to know whether it was a drag: that is not a poke.
    p.id = -1;
    setTimeout(() => press.current === p && (press.current = undefined), 0);
    if (p.moved) drop();
  };

  // He follows the box: when it grows with the text, and when the view is resized.
  useLayoutEffect(() => {
    stand();
    const app = layer.current?.parentElement;
    const box = app?.querySelector('.input-box');
    if (!app || !box || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(stand);
    ro.observe(app);
    ro.observe(box);
    // The card of what runs in the background comes and goes, and opens: he stands on it while it is there.
    // So does the line about a session that waits, and its words change its length.
    let tray: Element | null = null;
    let line: Element | null = null;
    let asks: Element | null = null;
    const look = () => {
      const waits = app.querySelector(ASKS);
      if (waits !== asks) {
        asks = waits;
        halt();
        stand();
      }
      const now = app.querySelector(CARDS);
      const words = app.querySelector(':scope > :is(.att-line-row, .notice-line)');
      if (words !== line) {
        if (line) inLine.disconnect();
        if (words) inLine.observe(words, { childList: true, subtree: true, characterData: true });
        line = words;
        halt();
        stand();
      }
      if (now === tray) return;
      if (tray) ro.unobserve(tray);
      if (now) ro.observe(now);
      tray = now;
      stand();
    };
    const inLine = new MutationObserver(stand);
    const seen = new MutationObserver(look);
    seen.observe(app, { childList: true });
    look();
    return () => (ro.disconnect(), seen.disconnect(), inLine.disconnect());
  }, []);
  // From the bar he goes back to where he stood.
  useEffect(() => {
    if (act.atBar || !atBar.current) return;
    atBar.current = onBox.current = false;
    layer.current?.classList.remove('beside');
    settle();
  }, [act.atBar]);
  // Strolls only while nothing is going on: not while the user types, a reply runs or he sleeps.
  useEffect(() => {
    // Nor while he keeps his eyes on something: he stands and waits with the turn.
    idle.current = mood === 'idle' && !hidden && !gaze;
    if (idle.current) stroll();
    else halt();
    return () => clearTimeout(timer.current);
  }, [mood, hidden, !!gaze]);
  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      clearTimeout(timer.current);
    },
    [],
  );

  return (
    <div class="roamer-layer" ref={layer} style={hidden ? { visibility: 'hidden' } : undefined}>
      <div class="roamer" ref={el} data-state="stand" data-mood={mood}>
        <Avatar
          gaze={gaze}
          covered={hidden}
          winter={winter}
          outfit={outfit}
          hold={hold}
          wind={windy ? (calm ? 'still' : 'blows') : undefined}
          // At the bar he neither droops nor dozes off.
          mood={act.atBar && (mood === 'sad' || mood === 'sleepy') ? 'idle' : mood}
          work={work}
          style={style}
          poke={poke}
          accent={accent}
          onHandle={(h) => {
            handle.current = h;
            // The bundle knows where his feet are; stand him on them.
            if (h) stand();
            if (h) act.arrive();
            if (h) act.sync();
          }}
          onReach={widen}
        />
        <button type="button" class="roamer-hit" aria-label="Agent Smith. Press to say hi; drag to move him; double-click for a dance." onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onClick={() => !press.current?.moved && act.pat() && setPoke((n) => n + 1)} onDblClick={() => !press.current?.moved && act.dance()} />
      </div>
    </div>
  );
}
