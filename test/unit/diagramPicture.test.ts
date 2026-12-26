import { describe, expect, it } from 'vitest';
import { frameOf, pictureSize } from '../../webview/src/diagramPicture';

describe('the picture of a diagram', () => {
  it('has twice the pixels of the drawing', () => {
    expect(pictureSize(300, 120)).toEqual({ width: 600, height: 240, scale: 2 });
    expect(pictureSize(0, 0)).toEqual({ width: 2, height: 2, scale: 2 });
  });

  it('stays within what a canvas can hold, in its shape', () => {
    for (const [w, h] of [[20_000, 300], [300, 60_000], [9000, 9000], [1_000_000, 1_000_000], [4096, 4096]]) {
      const p = pictureSize(w, h);
      expect(Math.max(p.width, p.height)).toBeLessThanOrEqual(8192);
      expect(p.width * p.height).toBeLessThanOrEqual(24_000_000);
      expect(Math.min(p.width, p.height)).toBeGreaterThan(0);
      if (Math.min(p.width, p.height) > 100) expect(p.width / p.height / (w / h)).toBeCloseTo(1, 1);
    }
  });

  it('takes in what is drawn past the frame, with a margin', () => {
    expect(frameOf({ x: 0, y: 0, width: 100, height: 50 })).toEqual({ x: -16, y: -16, width: 132, height: 82 });
    expect(frameOf({ x: 0, y: 0, width: 100, height: 50 }, { x: -10, y: 5, width: 200, height: 10 })).toEqual({ x: -26, y: -16, width: 232, height: 82 });
    // Nothing measurable, or nonsense: Mermaid's own frame.
    expect(frameOf({ x: 8, y: 8, width: 100, height: 50 }, { x: 0, y: 0, width: 0, height: 0 })).toEqual({ x: -8, y: -8, width: 132, height: 82 });
    expect(frameOf({ x: 0, y: 0, width: Number.NaN, height: 1 }, { x: 0, y: 0, width: Infinity, height: 1 })).toEqual({ x: 0, y: 0, width: 300, height: 150 });
  });
});
