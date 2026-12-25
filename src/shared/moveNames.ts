/**
 * The names of Agent Smith's moves and how long each plays. A module of its own with no imports, so
 * the avatar bundle can take it without the rest of `avatarMoves.ts`.
 */
export const MOVE_NAMES = ['powerUp', 'victory', 'bigDance', 'commit', 'launch', 'pratfall', 'halt', 'pocketKey', 'deepBreath', 'colourSweep', 'rewind', 'sweat', 'danceRobot', 'danceTwist', 'danceFloss', 'shakeSnow', 'openGift', 'snowball', 'cocoa', 'caneDance', 'buildSnowman', 'wave', 'snowAngel', 'tossLeft', 'tossRight', 'packLeft', 'packRight', 'cry', 'juggle', 'hum', 'proud', 'sigh', 'bored'] as const;
export type MoveName = (typeof MOVE_NAMES)[number];

/** How long each move plays, in seconds. */
export const MOVE_SECONDS: Record<MoveName, number> = { powerUp: 1.5, victory: 2, bigDance: 3, commit: 1.4, launch: 1, pratfall: 1.4, halt: 0.8, pocketKey: 1, deepBreath: 1.5, colourSweep: 0.6, rewind: 0.7, sweat: 1, danceRobot: 2, danceTwist: 2, danceFloss: 2, shakeSnow: 2, openGift: 2.5, snowball: 1.6, cocoa: 2.9, caneDance: 3, buildSnowman: 3, wave: 1.9, snowAngel: 4.9, tossLeft: 1.9, tossRight: 1.9, packLeft: 6, packRight: 6, cry: 5, juggle: 5, hum: 3, proud: 2.8, sigh: 2.6, bored: 3.2 };

/** Slow moves: they are smooth at his calm frame rate. */
export const CALM_MOVES: ReadonlySet<MoveName> = new Set<MoveName>(['snowAngel', 'packLeft', 'packRight', 'cry', 'hum', 'proud', 'sigh', 'bored']);
