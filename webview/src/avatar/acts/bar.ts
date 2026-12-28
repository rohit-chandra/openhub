/** The plan's limit is reached, so he takes two helpers to a juice bar. A board says how long it takes. */
import { BoxGeometry, ConeGeometry, CylinderGeometry, SphereGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BAR } from '../../../../src/shared/moveNames';
import { barView } from '../../../../src/shared/juiceBar';
import type { Bar } from '../../../../src/shared/juiceBar';
import { hands } from '../moves';
import type { Act } from './index';
import { GREEN, GROUND, Group, Mini, Vector3, YELLOW, arc, env, go, lookOf, mix, pop, rise } from './kit';
import type { Kit, Object3D } from './kit';

const OVER = BAR.over;
const ALL: Bar = { left: true, right: true, board: -1 };
const ROUND = 9;
/** Who sips when, never two at once. */
const sip = (u: number, i: number): number => (u > OVER || u < BAR.up ? 0 : env((u - BAR.up) % ROUND, 0.4 + i * 2.2, 0.8 + i * 2.2, 1.5 + i * 2.2, 1.9 + i * 2.2));
const back = (u: number): number => u - OVER;
const cheers = (u: number): number => env(back(u), 0.35, 0.6, 1.8, 2.1);

function glass(k: Kit, g: Object3D, juice: string, tall: boolean): Group {
  const o = new Group(), h = tall ? 0.46 : 0.32, r = tall ? 0.15 : 0.18;
  g.add(o);
  k.mesh(new CylinderGeometry(r * 0.92, r * 0.72, h * 0.8, 18), k.std(juice, 0.3), 0, h * 0.42, 0, o);
  k.mesh(new CylinderGeometry(r, r * 0.76, h, 18, 1, true), k.flat('#e6f3ff', 0.3), 0, h / 2, 0, o);
  const straw = k.rod(0.022, 0.022, h * 1.15, k.std('#ffffff'), 0.05, h * 0.85, 0, o);
  straw.rotation.z = -0.28;
  if (tall) {
    k.mesh(new ConeGeometry(0.2, 0.11, 10, 1), k.std('#ff6b8b'), -0.08, h * 1.42, 0, o).rotation.z = 0.25;
    k.rod(0.012, 0.012, 0.32, k.std('#c79a63'), -0.05, h * 1.12, 0, o).rotation.z = 0.25;
  } else k.mesh(new SphereGeometry(0.1, 12, 8).scale(1, 1, 0.35), k.std(YELLOW), -r, h, 0, o);
  return o;
}

export const bar: Act = {
  id: 'bar',
  secs: OVER + 4.6,
  mood: 'idle',
  view: barView(ALL),
  viewOf: (cast) => barView(cast.bar ?? ALL),
  clip: true,
  pose(u, p, e) {
    const on = env(u, 0.2, 0.7, OVER + 2.6, OVER + 3), s = sip(u, 0), c = cheers(u), r = u > BAR.up ? (u - BAR.up) % ROUND : 0;
    p.yaw = mix(p.yaw, s * 0.1 + 0.42 * env(r, 2.4, 2.8, 4, 4.4) - 0.42 * env(r, 4.6, 5, 6.2, 6.6), on);
    p.pitch = mix(p.pitch, 0.04 - 0.1 * s, on);
    hands(p, on, [-0.62, -0.3, 1.02], [mix(0.62, 0.2, s), mix(-0.3, -0.1, s), mix(1.02, 1.2, s)]);
    hands(p, c, [-0.62, -0.3, 1.02], [0.75, 0.62, 0.9]);
    p.lift += 0.24 * arc(back(u), 0.3, 0.7) + 0.16 * arc(back(u), 1, 1.35);
    e.bench = 1 - on;
    e.face = s > 0.4 || back(u) > 0 ? 'happy' : undefined;
  },
  make(k) {
    const at = k.cast.bar ?? ALL, there = [at.left, at.right], from = at.left ? -2.75 : -1.25, to = at.right ? 2.75 : 1.25, wide = to - from, mid = (from + to) / 2;
    const g = k.group(), counter = new Group(), v = new Vector3();
    g.add(counter);
    const wood = k.std('#8f5d3b', 0.8), top = k.std('#cfa468', 0.6);
    k.slab(wide, 0.11, 0.5, 0.05, top, mid, 0.62, 0, counter);
    k.box(wide - 0.3, 0.6, 0.3, wood, mid, 0.28, 0, counter);
    const gaps = [];
    for (let x = from + 0.4; x < to - 0.2; x += 0.47) gaps.push(new BoxGeometry(0.03, 0.56, 0.02).translate(x, 0.28, 0.16));
    k.mesh(mergeGeometries(gaps)!, k.std('#6f4429', 0.9), 0, 0, 0, counter);
    for (const x of gaps) x.dispose();
    const minis = [0, 1].map((i) => {
      if (!there[i]) return undefined;
      const look = lookOf(k.cast.looks?.[i] ?? [0, 2][i]);
      return new Mini(k, g, look.color, look.hat, i ? 2.0 : -2.0, 0.35, 0.6);
    });
    const mine = glass(k, g, '#ff9b52', true), theirs = ['#ffd54a', '#7ed17c'].map((c, i) => (there[i] ? glass(k, g, c, false) : undefined));
    // The board: how long until there is usage again.
    const board = new Group(), side = at.board || -1, off = (side < 0 ? (there[0] ? 4 : 2.6) : there[1] ? 4 : 2.6) * side;
    g.add(board);
    board.scale.setScalar(1.3);
    k.slab(2.1, 1.12, 0.08, 0.1, wood, 0, 0, 0, board);
    k.slab(1.9, 0.92, 0.09, 0.07, k.std('#1f2a2a', 0.95), 0, 0, 0.01, board);
    [-1, 1].forEach((s) => k.rod(0.05, 0.05, 1.1, wood, s * 0.8, -0.85, -0.05, board));
    const pic = k.picture(1.9, 0.92, 380, 184, board);
    pic.mesh.position.z = 0.07;
    let said = '';
    const Y = GROUND + 0.68;
    return (u) => {
      const b = back(u), leave = go(b, 2.6, 3.3), come = (at: number) => rise(u, at, 0.6) * (1 - leave), c = cheers(u);
      counter.position.set(0, GROUND - 1.1 * (1 - come(0.1)), 1.32);
      counter.visible = come(0.1) > 0.01;
      minis.forEach((m, i) => {
        const s = sip(u, i + 1), o = theirs[i], x = i ? 1.62 : -1.62;
        if (!m || !o) return;
        m.pose({ up: come(0.45 + i * 0.18), lap: 0, holds: 1 - c, arms: c, face: s > 0.4 || c > 0.2 ? 'happy' : 'idle', hop: 0.42 + 0.2 * c * Math.abs(Math.sin(b * 6)), yaw: (i ? -1 : 1) * 0.35, gx: i ? -0.6 : 0.6, roll: -0.08 * s });
        o.visible = come(0.6) > 0.5;
        o.scale.setScalar(Math.max(0.01, pop(u, 0.8 + i * 0.15) * (1 - leave)) * 0.95);
        o.position.set(mix(x, m.x * 0.94, s), Y + 0.26 * s + 0.62 * c, 1.4);
        o.rotation.z = (i ? 1 : -1) * 0.16 * s;
      });
      const s = sip(u, 0);
      k.hand(true, v);
      mine.visible = u > 0.7;
      mine.scale.setScalar(Math.max(0.01, pop(u, 0.75) * (1 - leave)) * 1.15);
      const held = Math.max(s, c);
      mine.position.set(mix(0.86, mix(0.12, v.x + 0.05, c), held), mix(Y, mix(-0.3, v.y - 0.1, c), held), mix(1.45, 1.5, held));
      mine.rotation.z = -0.1 * s;
      board.position.set(off, GROUND + 1.8 - 2.6 * (1 - come(0.75)), 0.3);
      board.visible = !!at.board && come(0.75) > 0.01;
      const text = b > 0 ? 'Back!' : (k.cast.note?.() ?? '1h 05m');
      if (text !== said) {
        said = text;
        pic.redraw((q) => {
          q.textAlign = 'center';
          q.textBaseline = 'middle';
          q.fillStyle = b > 0 ? '#6fe3a5' : '#fff';
          q.font = '800 92px system-ui, "Segoe UI", sans-serif';
          q.fillText(text, 190, 98, 350);
        });
      }
      if (k.crossed(OVER + 0.6)) {
        k.burst('spark', 0.8, 0.9, 1.4, 12, YELLOW, 1.7, 0.24);
        if (at.board) k.burst('check', off, 1.2, 0.8, 5, GREEN, 0.8, 0.26);
      }
    };
  },
};
