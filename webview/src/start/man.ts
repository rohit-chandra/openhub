/**
 * How a snowman is built, as pure maths: three balls that grow as they are rolled and are lifted onto
 * each other. The ground draws them (`play.ts`) and his hands follow them (`avatar/moves.ts`), so both
 * read the same clock. In px from the middle of his body, outwards and up.
 */
export const RADII = [13.5, 9.5, 7] as const;
/** Where the snowman stands, beside him. */
export const MAN_X = 35;
/** Rolled up from, until; on its place at. */
const ROLL = [[0.35, 1.6, 1.6], [1.8, 2.55, 3.15], [3.35, 3.9, 4.55]] as const;
/** The face, the scarf and the arms. */
const DRESS = [4.6, 5.1] as const;
export const MAN_DONE = DRESS[1];
/** He stops working on it, to look at it. */
export const MAN_LOOK = 5.15;

const clamp = (v: number): number => Math.min(1, Math.max(0, v));
const soft = (v: number): number => ((t) => t * t * (3 - 2 * t))(clamp(v));

export interface Ball {
  x: number;
  y: number;
  r: number;
  /** How far it has rolled, in radians. */
  spin: number;
}
/** How high each ball's middle is on the finished snowman. */
export const manHeights = (size: number): [number, number, number] => {
  const [a, b, c] = RADII, y1 = a * 1.6 + b * 0.53;
  return [a * 0.8 * size, y1 * size, (y1 + b * 0.79 + c) * size];
};
/**
 * @param u seconds since he began @param i which ball @param size 1 for a full one, less when there is less snow
 */
export function ballAt(u: number, i: number, size: number, out: Ball): Ball {
  const [from, rolled, placed] = ROLL[i], full = RADII[i] * size, share = clamp((u - from) / (rolled - from));
  // It takes up the same amount of snow all the time, so it grows fast at first and slower later.
  out.r = full * Math.sqrt(soft(share));
  const near = i ? 22 : 25, up = manHeights(size)[i], low = i ? out.r * 0.9 : out.r * 0.8;
  if (!i) {
    out.x = near + (MAN_X - near) * soft(share);
    out.y = low;
  } else {
    const k = soft((u - rolled) / (placed - rolled));
    out.x = near + (MAN_X - near) * k;
    // Up first and then over, and set down from a little above.
    out.y = low + (up - low) * soft(k * 1.2) + Math.sin(k * Math.PI) * 3;
    if (u < rolled) out.x += Math.sin((u - from) * 9) * 2 * (1 - share);
  }
  out.spin = i * 0.7 + soft(share) * (i ? 2.2 : 1.4);
  return out;
}
export const dressAt = (u: number): number => soft((u - DRESS[0]) / (DRESS[1] - DRESS[0]));
const AREA = RADII.map((r) => r * r), ALL = AREA[0] + AREA[1] + AREA[2];
/** px² of snow in a snowman. */
export const manArea = (size: number): number => Math.PI * ALL * size * size;
/** 0..1: how much of its snow is taken up. */
export const takenAt = (u: number): number => ROLL.reduce((sum, [from, rolled], i) => sum + (AREA[i] / ALL) * soft((u - from) / (rolled - from)), 0);

/* ----- the angel ----- */
/** He lies in it from, until; then he jumps aside. */
export const ANGEL = { down: 0.15, lies: 0.65, up: 3.15, hop: 3.35, lands: 3.87 } as const;
/** How far up his arms are: 0 at his sides, 1 above his head. */
export const wingsAt = (u: number): number => {
  const k = clamp((u - ANGEL.lies) / (ANGEL.up - ANGEL.lies));
  return (0.5 - 0.5 * Math.cos(k * Math.PI * 6)) * soft(k * 9) ;
};
/** How deep he lies in it, 0..1. */
export const sunkAt = (u: number): number => soft((u - ANGEL.down) / (ANGEL.lies - ANGEL.down)) * (1 - soft((u - ANGEL.up) / (ANGEL.hop - ANGEL.up)));

/** The snowball leaves his hand. */
export const RELEASE = 1.12;
