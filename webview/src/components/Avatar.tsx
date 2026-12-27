import { useEffect, useRef } from 'preact/hooks';
import type { AvatarStyle } from '../../../src/shared/protocol';
import type { Hold } from '../../../src/shared/startScene';
import type { AvatarHandle, Wind } from '../avatar/index';
import type { Mood, WorkKind } from '../avatar/face';
import type { OutfitName } from '../../../src/shared/outfits';
import { takeReactions } from '../hooks';
import { send, store } from '../store';

let loading: Promise<void> | undefined;

/** The Three.js bundle is loaded on demand so the chat is interactive before it arrives. */
function loadAvatarBundle(): Promise<void> {
  if (window.OkiAvatar) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const src = document.getElementById('root')?.dataset.avatarSrc;
    if (!src) return reject(new Error('avatar bundle location missing'));
    const script = document.createElement('script');
    script.src = src;
    // Reuse the page's CSP nonce.
    script.nonce = (document.querySelector('script[nonce]') as HTMLScriptElement | null)?.nonce ?? '';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('avatar bundle failed to load'));
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * `accent`: the colour of the model's maker, which the companion takes; undefined keeps its own teal.
 * `onHandle`: told when the character is there to be moved about (and with `undefined` when it is gone).
 * `onReach`: told how wide (in canvas heights) a move needs the canvas to be (see `Options.onReach` in the avatar).
 */
export function Avatar({ mood, work, style, poke, accent, gaze, covered, winter, outfit, hold, wind, onHandle, onReach }: { /** What he wears. */ outfit?: OutfitName;  /** A windy start screen: the wind blows, or everything holds still for now. */ wind?: Wind; /** What he holds on the start screen. */ hold?: Hold; /** Hat, scarf and mittens. */ winter?: boolean; mood: Mood; work: WorkKind; style: AvatarStyle; poke: number; accent?: string; /** Where he keeps looking instead of following the pointer; undefined lets him follow it again. */ gaze?: { x: number; y: number }; /** A panel lies over him: he does not draw. */ covered?: boolean; onHandle?: (handle: AvatarHandle | undefined) => void; onReach?: (aspect: number, left: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const handle = useRef<AvatarHandle | undefined>(undefined);
  // The bundle loads asynchronously; keep the latest props so the avatar starts in the right state.
  const latest = useRef({ mood, style, work, accent, gaze, covered, winter, outfit, hold, wind });
  latest.current = { mood, style, work, accent, gaze, covered, winter, outfit, hold, wind };

  useEffect(() => {
    let cancelled = false;
    // Wait for an idle moment: the chat itself should be usable before the companion shows up.
    const idle = window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 60));
    idle(() => {
      loadAvatarBundle()
        .then(() => {
          if (cancelled || !canvas.current || !window.OkiAvatar) return;
          const light = document.body.classList.contains('vscode-light') || document.body.classList.contains('vscode-high-contrast-light');
          handle.current = window.OkiAvatar.mount(canvas.current, { style: latest.current.style, mood: latest.current.mood, light, onReach: (a, left) => onReach?.(a, left) });
          handle.current.setWork(latest.current.work);
          handle.current.setAccent(latest.current.accent);
          // Optional: an older avatar bundle has no held gaze and simply follows the pointer.
          if (latest.current.gaze) handle.current.setGaze?.(latest.current.gaze.x, latest.current.gaze.y);
          handle.current.setCovered?.(!!latest.current.covered);
          handle.current.setWinter?.(!!latest.current.winter);
          handle.current.setOutfit?.(latest.current.outfit);
          handle.current.setHold?.(latest.current.hold);
          handle.current.setWind?.(latest.current.wind);
          onHandle?.(handle.current);
          send({ type: 'avatarReady', renderer: handle.current.renderer });
        })
        .catch((err) => send({ type: 'log', level: 'warn', message: String(err) }));
    });
    // Text chunks make talking livelier.
    let seen = store.lastDelta;
    const off = store.subscribe(() => {
      if (store.lastDelta !== seen) {
        seen = store.lastDelta;
        handle.current?.pulse();
      }
    });
    return () => {
      cancelled = true;
      off();
      onHandle?.(undefined);
      handle.current?.dispose();
      handle.current = undefined;
    };
  }, []);

  useEffect(() => handle.current?.setMood(mood), [mood]);
  useEffect(() => handle.current?.setWork(work), [work]);
  useEffect(() => handle.current?.setStyle(style), [style]);
  useEffect(() => handle.current?.setAccent(accent), [accent]);
  useEffect(() => (gaze ? handle.current?.setGaze?.(gaze.x, gaze.y) : handle.current?.clearGaze?.()), [gaze?.x, gaze?.y]);
  useEffect(() => handle.current?.setCovered?.(!!covered), [covered]);
  useEffect(() => handle.current?.setWinter?.(!!winter), [winter]);
  useEffect(() => handle.current?.setOutfit?.(outfit), [outfit]);
  useEffect(() => handle.current?.setHold?.(hold), [hold]);
  useEffect(() => handle.current?.setWind?.(wind), [wind]);
  useEffect(() => {
    if (poke) handle.current?.react('poke');
  }, [poke]);
  // Tool results that arrived with this render: a little cheer or a wince.
  useEffect(() => {
    for (const r of takeReactions()) handle.current?.react(r);
  });

  return <canvas ref={canvas} class="oki" data-mood={mood} aria-hidden="true" />;
}
