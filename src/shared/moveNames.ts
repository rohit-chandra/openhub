/**
 * The names of Agent Smith's moves and how long each plays. A module of its own with no imports, so
 * the avatar bundle can take it without the rest of `avatarMoves.ts`.
 */
export const MOVE_NAMES = ['powerUp', 'victory', 'bigDance', 'commit', 'launch', 'pratfall', 'halt', 'pocketKey', 'deepBreath', 'colourSweep', 'rewind', 'sweat', 'danceRobot', 'danceTwist', 'danceFloss', 'shakeSnow', 'openGift', 'snowball', 'cocoa', 'caneDance', 'buildSnowman', 'wave', 'snowAngel', 'tossLeft', 'tossRight', 'packLeft', 'packRight', 'cry', 'juggle', 'hum', 'proud', 'sigh', 'bored'] as const;
/** The moves with things and scenery of their own, drawn by `webview/src/avatar/acts/`. */
export const ACT_NAMES = ['plane', 'planeBack', 'planeAll', 'call', 'relay', 'highFive', 'letterOut', 'letterIn', 'scrTerminal', 'scrDiff', 'scrRead', 'scrWeb', 'scrReply', 'bigKeys', 'compact', 'background', 'offline', 'usageOut', 'nightcap', 'refuse', 'duck', 'tangle', 'balloon', 'bonk', 'slowSpin', 'bug', 'fire', 'merge', 'queued', 'install', 'memory', 'rocket', 'sign', 'kite', 'telescope', 'butterfly', 'book', 'music', 'sprout', 'ball', 'gum', 'sit', 'leaf', 'peek', 'sweep', 'yawn', 'stretch', 'sneeze', 'balance', 'scratch', 'turnRound', 'popWave', 'climb', 'spring', 'parcel', 'lift', 'buildUp', 'sproutIn', 'switchOn', 'bar'] as const;
export type ActName = (typeof ACT_NAMES)[number];
export type MoveName = (typeof MOVE_NAMES)[number] | ActName;

/** How long each move plays, in seconds. */
export const MOVE_SECONDS: Record<MoveName, number> = { powerUp: 1.5, victory: 2, bigDance: 3, commit: 1.4, launch: 1, pratfall: 1.4, halt: 0.8, pocketKey: 1, deepBreath: 1.5, colourSweep: 0.6, rewind: 0.7, sweat: 1, danceRobot: 2, danceTwist: 2, danceFloss: 2, shakeSnow: 2, openGift: 2.5, snowball: 1.6, cocoa: 2.9, caneDance: 3, buildSnowman: 3, wave: 1.9, snowAngel: 4.9, tossLeft: 1.9, tossRight: 1.9, packLeft: 6, packRight: 6, cry: 5, juggle: 5, hum: 3, proud: 2.8, sigh: 2.6, bored: 3.2, plane: 6.2, planeBack: 5.4, planeAll: 6.2, call: 6.4, relay: 5.6, highFive: 3.6, letterOut: 6, letterIn: 6, scrTerminal: 5.4, scrDiff: 5.4, scrRead: 5.4, scrWeb: 5.8, scrReply: 5.4, bigKeys: 5.2, compact: 5.4, background: 7, offline: 6.6, usageOut: 7.6, nightcap: 7, refuse: 2.8, duck: 7, tangle: 5.6, balloon: 5.2, bonk: 4.4, slowSpin: 5.2, bug: 5.8, fire: 6.4, merge: 5.6, queued: 6.4, install: 6.4, memory: 6, rocket: 5.8, sign: 5, kite: 7, telescope: 7, butterfly: 7, book: 7, music: 6.4, sprout: 7.4, ball: 5.6, gum: 4.8, sit: 6.4, leaf: 6, peek: 5.6, sweep: 6, yawn: 3.4, stretch: 3.6, sneeze: 3.8, balance: 5.2, scratch: 3.2, turnRound: 5, popWave: 3.4, climb: 4, spring: 4.2, parcel: 5.6, lift: 5.4, buildUp: 3.8, sproutIn: 5.4, switchOn: 2.6, bar: 24.6 };

/**
 * The juice bar goes on for as long as a plan limit lasts (`PlayOptions.stay`): everything comes up, then once
 * a minute everyone sips, and in between nothing moves and nothing is drawn. At `over` there is usage again.
 */
export const BAR = { up: 1.6, round: 60, sipped: 11, over: 20 } as const;
/** Where in the move he is, this many seconds after he came to the bar to stay. */
export const barTime = (u: number): number => (u < BAR.up ? u : BAR.up + Math.min(BAR.sipped - BAR.up, (u - BAR.up) % BAR.round));

/** Slow moves: they are smooth at his calm frame rate. */
export const CALM_MOVES: ReadonlySet<MoveName> = new Set<MoveName>(['bar', 'snowAngel', 'packLeft', 'packRight', 'cry', 'hum', 'proud', 'sigh', 'bored']);
