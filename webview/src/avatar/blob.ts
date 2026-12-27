import { BufferAttribute, BufferGeometry, Color } from 'three';
import { profile } from './motion';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const smooth = (lo: number, hi: number, x: number): number => {
  const t = clamp((x - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * A patch of the body surface. With the full angular range it is the body itself (with a
 * colour gradient and a pale belly baked into vertex colours); with a narrow range and a
 * little inflation it is the decal that carries the face.
 */
export function blobGeometry(phi0: number, phiLen: number, t0: number, tLen: number, segU: number, segV: number, inflate: number, colors?: { top: Color; bottom: Color; belly: Color }): BufferGeometry {
  const pos = new Float32Array((segU + 1) * (segV + 1) * 3);
  const uv = new Float32Array((segU + 1) * (segV + 1) * 2);
  const col = colors ? new Float32Array((segU + 1) * (segV + 1) * 3) : undefined;
  const tmp = new Color();
  let n = 0;
  for (let j = 0; j <= segV; j++) {
    const [r, y] = profile(t0 + (tLen * j) / segV);
    for (let i = 0; i <= segU; i++, n++) {
      const phi = phi0 + (phiLen * i) / segU;
      pos[n * 3] = r * Math.sin(phi) * inflate;
      pos[n * 3 + 1] = y * inflate;
      pos[n * 3 + 2] = r * Math.cos(phi) * inflate;
      uv[n * 2] = i / segU;
      uv[n * 2 + 1] = j / segV;
      if (col && colors) {
        tmp.copy(colors.bottom).lerp(colors.top, smooth(-0.9, 0.9, y));
        // A pale oval on the lower front.
        const a = Math.atan2(Math.sin(phi), Math.cos(phi));
        const d = Math.hypot(a / 0.82, (y + 0.5) / 0.46);
        tmp.lerp(colors.belly, (1 - smooth(0.55, 1, d)) * 0.9);
        col[n * 3] = tmp.r;
        col[n * 3 + 1] = tmp.g;
        col[n * 3 + 2] = tmp.b;
      }
    }
  }
  const index: number[] = [];
  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      const a = j * (segU + 1) + i;
      const b = a + 1;
      const c = a + segU + 1;
      const d = c + 1;
      index.push(a, b, d, a, d, c);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  if (col) geo.setAttribute('color', new BufferAttribute(col, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  if (phiLen === Math.PI * 2) {
    // All the way round: both edges of the seam get one normal, or it shows as a line on his back.
    const nor = geo.getAttribute('normal');
    for (let j = 0; j <= segV; j++) {
      const a = j * (segU + 1), b = a + segU, sum = [nor.getX(a) + nor.getX(b), nor.getY(a) + nor.getY(b), nor.getZ(a) + nor.getZ(b)], l = Math.hypot(...sum) || 1;
      for (const i of [a, b]) nor.setXYZ(i, sum[0] / l, sum[1] / l, sum[2] / l);
    }
  }
  return geo;
}
