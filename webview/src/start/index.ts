/*
 * The living start screen: sky, snow, rain and what lies on the message box. A bundle of its own
 * (dist/start.js), loaded after the chat is up and only while the start screen is shown. Everything
 * is removed, and nothing of it runs, as soon as a message is sent.
 */
import type { MoveName } from '../../../src/shared/moveNames';
import type { Scene } from '../../../src/shared/startScene';
import { moonPhase, sunAt } from '../../../src/shared/startScene';
import { Breeze } from './breeze';
import { GroundLayer } from './ground';
import type { Link } from './link';
import { clearSky, el, moon } from './sky';
import { ShootingStars } from './stars';
import { Storm, clouds } from './storm';
import { Weather } from './weather';

export type StartEvent = { type: 'strike'; near: boolean; delay: number } | { type: 'star'; dir: 1 | -1; ms: number } | { type: 'landed'; on: 'snow' | 'rain'; speed: number } | { type: 'played'; what: 'angel' | 'manUp' | 'manDown' } | { type: 'plain' } | { type: 'falling' };
export interface StartOptions {
  /** Behind the words, inside the view's body. */
  back: HTMLElement;
  /** Over the message box, inside the app. */
  front: HTMLElement;
  link: Link;
  on(e: StartEvent): void;
}
export interface StartHandle {
  /** The scene at this moment. Called again as the hours pass. */
  show(scene: Scene, now: number): void;
  /** He plays in the snow by himself, if there is enough of it and room. @returns whether he does */
  amuse(): boolean;
  /** Nobody looks: everything holds still, once what he is at is done. */
  pause(on: boolean): void;
  /** Back to the plain chat: it goes within a moment. */
  leave(): void;
  dispose(): void;
}
/** The sky fades this long; the snow on the box may still be falling then. */
const FADE_MS = 550;
const isLight = (): boolean => document.body.classList.contains('vscode-light');

function mount(o: StartOptions): StartHandle {
  let sky: HTMLElement | undefined;
  let weather: Weather | undefined;
  let breeze: Breeze | undefined;
  let ground: GroundLayer | undefined;
  let stars: ShootingStars | undefined;
  let scene: Scene | undefined;
  let look = '';
  let paused = false;
  let gone: ReturnType<typeof setTimeout> | undefined;
  let faded: ReturnType<typeof setTimeout> | undefined;
  let thunder: ReturnType<typeof setTimeout> | undefined;
  const app = o.front.closest<HTMLElement>('.app')!;
  const awake = (): boolean => !paused && !document.hidden;

  const storm = new Storm(awake, ({ near, delay }) => {
    thunder = setTimeout(() => ground?.tremble(near ? 1 : 0.4), delay);
    o.on({ type: 'strike', near, delay });
  });
  /** The sky goes on behind the message box, and the moon needs room under the header. */
  const fit = (): void => {
    const body = o.back.parentElement!.getBoundingClientRect();
    o.back.style.setProperty('--below', `${Math.max(0, app.getBoundingClientRect().bottom - body.bottom)}px`);
    const slot = app.querySelector('.moon-slot');
    slot?.classList.toggle('no-room', (slot.parentElement?.getBoundingClientRect().top ?? 0) - body.top < 88);
  };
  const sizes = new ResizeObserver(fit);
  sizes.observe(o.back.parentElement!);
  const horizon = (): number => app.querySelector('.input-box')!.getBoundingClientRect().top - o.back.getBoundingClientRect().top;
  /** The sky above the greeting and the session list, less the glow of a star. */
  const free = (): number => {
    const top = o.back.getBoundingClientRect().top;
    const words = app.querySelector('.recent')?.getBoundingClientRect().top;
    return Math.min(horizon() * 0.3, (words === undefined ? Infinity : words - top) - 28);
  };
  /** What the flakes and drops come down on: the snow or the water, and his umbrella. */
  const shape = (): void => {
    if (!weather || !ground || !sky) return;
    const b = sky.getBoundingClientRect(), w = Math.max(2, Math.round(b.width)), tops = new Float32Array(w), him = o.link.him?.(), top = ground.origin.y - b.top;
    for (let x = 0; x < w; x++) {
      const h = ground.topAt(x + b.left);
      let y = h === undefined ? b.height + 50 : top - h;
      const dx = him && him.hold === 'umbrella' && ground.kind === 'rain' ? x + b.left - him.x + 2 : 99;
      if (Math.abs(dx) < 21) y = Math.min(y, him!.y - b.top - 45 + (dx * dx) / 48);
      tops[x] = y;
    }
    const box = app.querySelector('.input-box')!.getBoundingClientRect();
    weather.ground(tops, [box.left - b.left + 2, box.right - b.left - 2, top]);
  };
  const takeDown = (): void => {
    stars?.stop();
    stars = undefined;
    storm.stop();
    clearTimeout(thunder);
    weather?.dispose();
    weather = undefined;
    breeze?.dispose();
    breeze = undefined;
  };
  const drawMoon = (now: number): void => {
    const slot = app.querySelector<HTMLElement>('.moon-slot');
    if (!slot) return;
    const p = moonPhase(now), lit = (1 - Math.cos(p * 2 * Math.PI)) / 2;
    slot.style.setProperty('--lit', (0.15 + 0.85 * lit).toFixed(2));
    slot.style.setProperty('--side', (Math.sin(p * 2 * Math.PI) * (1 - lit) * 15).toFixed(1));
    slot.replaceChildren(moon(p, isLight()));
    fit();
  };
  const run = (): void => {
    const on = awake();
    weather?.run(on);
    breeze?.run(on);
    if (ground) ground.running = on;
    app.classList.toggle('start-paused', !on);
  };
  const onHidden = (): void => run();
  document.addEventListener('visibilitychange', onHidden);
  // The colours are the theme's: painted again when it changes.
  const themed = new MutationObserver(() => {
    const s = scene, l = look;
    if (s && l && !l.endsWith(String(isLight()))) handle.show(s, shownAt);
  });
  themed.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  let shownAt = 0;

  const handle: StartHandle = {
    show(next, now) {
      clearTimeout(gone);
      clearTimeout(faded);
      gone = undefined;
      shownAt = now;
      const night = sunAt(now).dark > 0.4, width = o.back.clientWidth;
      const key = `${next.weather} ${next.storm} ${next.aurora} ${night} ${isLight()}`;
      const fresh = !sky || !!sky.classList.contains('leaving') || scene?.weather !== next.weather || scene.storm !== next.storm;
      const old = sky;
      fit();
      const list = app.querySelector('.welcome');
      if (list) sizes.observe(list);
      const recent = app.querySelector('.recent');
      if (recent) sizes.observe(recent);
      scene = next;
      look = key;
      if (!fresh && next.weather !== 'clear' && old?.dataset.look === key) return; // only the clock went on
      const layer = el(`sky ${next.weather}${fresh ? '' : ' same'}`);
      layer.dataset.look = key;
      if (next.weather === 'clear') layer.append(...clearSky(now, next, horizon(), width));
      else if (night) layer.classList.add('dim');
      if (next.weather === 'rain') layer.append(el('cloud', `--map:url(${clouds(night ? '92,104,130' : '150,164,184')})`), el('cloud lit', `--map:url(${clouds('206,214,255', 0.36)})`), el('air'), el('mist'));
      takeDown();
      sky = layer;
      o.back.prepend(layer);
      old?.remove();
      if (next.weather === 'clear') {
        ground?.dispose();
        ground = undefined;
        app.querySelector('.moon-slot')?.replaceChildren();
        if (night) {
          if (!next.aurora) drawMoon(now);
          stars = new ShootingStars(layer, { awake, free, big: (dir, ms) => o.on({ type: 'star', dir, ms }) });
        }
      } else if (next.weather === 'wind') {
        ground?.dispose();
        ground = undefined;
        app.querySelector('.moon-slot')?.replaceChildren();
        if (night) {
          // The wind tears the clouds open: stars and the moon between them, now and then a shooting star.
          layer.append(...clearSky(now, next, horizon(), width).filter((e) => e.classList.contains('night')));
          drawMoon(now);
          stars = new ShootingStars(layer, { awake, free, big: (dir, ms) => o.on({ type: 'star', dir, ms }) });
        }
        breeze = new Breeze(layer, { light: isLight, box: () => {
          const b = layer.getBoundingClientRect(), i = app.querySelector('.input-box')!.getBoundingClientRect();
          return [i.left - b.left, i.right - b.left, i.top - b.top];
        } }, night);
      } else {
        app.querySelector('.moon-slot')?.replaceChildren();
        const plain = (): void => {
          weather?.dispose();
          weather = undefined;
          o.on({ type: 'plain' });
        };
        try {
          weather = new Weather(next.weather, layer, { range: next.storm ? [0.35, 1] : [0.08, 0.78], flash: (t) => storm.light(t), light: isLight, lost: plain, falling: () => o.on({ type: 'falling' }) });
        } catch {
          plain();
        }
        if (fresh || !ground) {
          ground?.dispose();
          ground = new GroundLayer(next.weather, o.front, o.back, o.link, { light: isLight, shape, hard: () => weather?.hard ?? 0.3, landed: (on, speed) => o.on({ type: 'landed', on, speed }), played: (what) => o.on({ type: 'played', what }) });
        } else ground.measure();
        if (next.storm) storm.run(layer);
      }
      run();
    },
    amuse: () => awake() && !gone && !!ground?.amuse(),
    pause(on) {
      if (on === paused) return;
      paused = on;
      run();
    },
    leave() {
      if (!sky || gone) return;
      sky.classList.add('leaving');
      app.classList.remove('start-paused');
      app.querySelector('.moon-slot')?.replaceChildren();
      stars?.stop();
      storm.stop();
      const falls = ground?.leave() ?? 0;
      faded = setTimeout(takeDown, FADE_MS);
      gone = setTimeout(() => {
        clearTimeout(faded);
        takeDown();
        ground?.dispose();
        ground = undefined;
        sky?.remove();
        sky = undefined;
        scene = undefined;
        look = '';
        gone = undefined;
      }, Math.max(FADE_MS, falls) + 50);
    },
    dispose() {
      clearTimeout(gone);
      clearTimeout(faded);
      takeDown();
      ground?.dispose();
      sky?.remove();
      sky = undefined;
      scene = undefined;
      themed.disconnect();
      sizes.disconnect();
      document.removeEventListener('visibilitychange', onHidden);
      app.classList.remove('start-paused');
    },
  };
  // For the UI tests: what runs, and a storm or a star without waiting for one.
  (o.back as unknown as { __start: unknown }).__start = {
    get state() {
      return { bits: ground?.flying, pieces: ground?.falling, clock: weather?.time, level: weather?.pace.level, weather: weather?.kind, drawn: weather?.frames ?? breeze?.frames ?? 0, windy: breeze?.state, hard: weather?.hard, ground: ground?.kind, covered: ground?.covered, steps: ground?.frames ?? 0, amount: ground?.pile.amount, heights: ground?.pile.h.slice(), origin: ground?.origin, film: ground?.film, play: ground?.play.state };
    },
    fall: (minutes: number) => ground?.pile.fall(minutes * 60),
    amuse: (only: 'angel' | 'man' | 'throw') => ground?.amuse(only),
    step: (seconds: number) => (weather ?? breeze)?.step(seconds),
    act: (move: MoveName) => o.link.act?.(move),
    strike: () => storm.strike(true),
    star: (big: boolean) => stars?.shoot(big),
  };
  return handle;
}

export type StartApi = { mount: typeof mount };
(window as unknown as { OpenHubStart: StartApi }).OpenHubStart = { mount };
