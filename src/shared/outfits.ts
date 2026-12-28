/** Agent Smith's outfits: their names, for the setting and the `/` menu. The clothes are made in `webview/src/avatar/outfits.ts`. Pure. */
export const OUTFITS = ['wizard', 'chef', 'builder', 'pirate', 'astronaut', 'cowboy', 'royal', 'graduate'] as const;
export type OutfitName = (typeof OUTFITS)[number];
export const OUTFIT_LABELS: Record<OutfitName, string> = { wizard: 'Wizard', chef: 'Chef', builder: 'Builder', pirate: 'Pirate', astronaut: 'Astronaut', cowboy: 'Cowboy', royal: 'Royal', graduate: 'Graduate' };
/** The outfit a value names; `none` and everything unknown is no outfit. */
export const outfitName = (v: unknown): OutfitName | undefined => OUTFITS.find((o) => o === v);

/** Where a project's own pick is kept: in VS Code's storage of that workspace, never in the project's files. */
export const PROJECT_OUTFIT_KEY = 'avatar.outfit';
/** What he wears here: the project's own pick when each project has one (`none` is a pick too), else the one for all. */
export function outfitFor(all: unknown, each: boolean, own: unknown): OutfitName | undefined {
  return outfitName(each && (own === 'none' || outfitName(own)) ? own : all);
}
