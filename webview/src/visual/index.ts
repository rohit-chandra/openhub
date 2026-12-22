import { buildFrame, prepare } from './frame';
import { Refused } from './instrument';

/**
 * The live visuals bundle: the parser, the guard and the frame. Loaded only when a reply holds an
 * `openhub-visual` block, so the chat does not carry it otherwise.
 */
declare global {
  interface Window {
    OhVisual?: { prepare: typeof prepare; buildFrame: typeof buildFrame; Refused: typeof Refused };
    /** three.js as text, for the frame (`dist/visualThree.js`). */
    OhThreeSource?: string;
  }
}
window.OhVisual = { prepare, buildFrame, Refused };
