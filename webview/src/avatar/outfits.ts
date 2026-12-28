/**
 * Agent Smith's outfits: a hat and something to wear, made in code when he puts one on and given
 * back when he takes it off. The antenna goes under a closed hat, as in winter. For the 2D
 * fallback `drawOutfit` draws the hat and the colour of the clothes, flat.
 */
import { BoxGeometry, ConeGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Shape, SphereGeometry, TorusGeometry } from 'three';
import type { BufferGeometry, Object3D } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { blobGeometry } from './blob';
import { Group, Kit } from './acts/kit';
import type { Rig } from './acts/kit';
import type { OutfitName } from '../../../src/shared/outfits';

const GOLD = '#f2c14e', PI = Math.PI;

const starShape = (r: number, d = 0.03): BufferGeometry => {
  const s = new Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * PI * 2 + PI / 2, q = i % 2 ? r * 0.45 : r;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q);
  }
  return new ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
};

export class Outfit {
  private readonly kit: Kit;
  private readonly tips: Object3D[] = [];
  /** The hat covers the antenna. */
  readonly closed: boolean;
  private readonly patch?: Object3D;
  constructor(
    readonly name: OutfitName,
    rig: Rig,
  ) {
    const k = (this.kit = new Kit(rig)), all = k.group(rig.torso), hat = new Group();
    hat.position.set(0, 0.76, 0);
    hat.rotation.set(-0.08, 0, 0.06);
    all.add(hat);
    this.closed = name !== 'astronaut';
    const one = (color: string, parent: Object3D, rough: number, ...g: BufferGeometry[]) => {
      const m = k.mesh(mergeGeometries(g.map((x) => (x.index ? x.toNonIndexed() : x)).map((x) => (x.deleteAttribute('uv'), x)))!, k.std(color, rough), 0, 0, 0, parent);
      for (const x of g) x.dispose();
      return m;
    };
    /** A strip of cloth round his body, between two heights (0 the top of his head, 1 the ground); `from`..`len` round him, 0 in front. */
    const cloth = (color: string, a: number, b: number, inflate = 1.02, phi = PI, len = PI * 2) => {
      const g = blobGeometry(phi, len, (1 - b) * PI, (b - a) * PI, 40, 12, inflate), m = k.std(color, 0.85);
      m.side = DoubleSide;
      return k.mesh(g, m, 0, 0, 0, all);
    };
    /** A neckerchief with a knot. */
    const scarf = (color: string) => one(color, all, 0.9, new TorusGeometry(0.97, 0.085, 10, 40).rotateX(PI / 2).translate(0, -0.42, 0), new ConeGeometry(0.27, 0.4, 4).rotateX(PI).scale(1, 1, 0.3).translate(0, -0.62, 0.94), new SphereGeometry(0.11, 12, 8).translate(0, -0.42, 1.03));

    if (name === 'wizard') {
      one('#5b46c9', hat, 0.8, new CylinderGeometry(0.84, 0.84, 0.06, 36).scale(1, 1, 0.92), new CylinderGeometry(0.3, 0.53, 0.5, 28).translate(0, 0.26, 0));
      one(GOLD, hat, 0.4, new CylinderGeometry(0.525, 0.55, 0.12, 28).translate(0, 0.08, 0));
      const tip = new Group();
      tip.position.set(0, 0.5, 0);
      hat.add(tip);
      one('#5b46c9', tip, 0.8, new CylinderGeometry(0.16, 0.3, 0.36, 24).translate(0, 0.16, 0), new SphereGeometry(0.16, 16, 10).translate(0, 0.34, 0), new ConeGeometry(0.155, 0.4, 20).rotateZ(-0.75).translate(0.14, 0.47, 0));
      this.tips.push(tip);
      one('#ffe27a', hat, 0.5, starShape(0.12).translate(-0.12, 0.3, 0.43), starShape(0.08).translate(0.2, 0.44, 0.36));
      cloth('#4a38ad', 0.58, 0.93, 1.06, 0.62, PI * 2 - 1.24);
      one(GOLD, all, 0.4, new SphereGeometry(0.1, 12, 8).translate(0, -0.33, 1.06), new TorusGeometry(1.03, 0.05, 8, 40).rotateX(PI / 2).translate(0, -0.3, 0));
    } else if (name === 'chef') {
      one('#ffffff', hat, 0.9, new CylinderGeometry(0.5, 0.47, 0.34, 28).translate(0, 0.12, 0), new SphereGeometry(0.4, 18, 12).translate(0, 0.5, 0), ...[0, 1, 2, 3, 4, 5].map((i) => new SphereGeometry(0.29, 14, 10).translate(Math.sin((i / 6) * PI * 2) * 0.38, 0.42 + (i % 2) * 0.04, Math.cos((i / 6) * PI * 2) * 0.36)));
      scarf('#e2473f');
    } else if (name === 'builder') {
      one('#ffc328', hat, 0.35, new SphereGeometry(0.62, 26, 12, 0, PI * 2, 0, PI / 2).scale(1, 0.82, 1), new CylinderGeometry(0.72, 0.74, 0.06, 32), new CylinderGeometry(0.5, 0.5, 0.05, 28).scale(1, 1, 0.7).translate(0, -0.01, 0.52), new TorusGeometry(0.6, 0.07, 8, 20, PI).rotateY(PI / 2).scale(1, 0.86, 1).translate(0, 0.02, 0));
      cloth('#ff7a2e', 0.56, 0.86, 1.025, 0.3, PI * 2 - 0.6);
      cloth('#e8ff5a', 0.645, 0.7, 1.035, 0.3, PI * 2 - 0.6);
    } else if (name === 'pirate') {
      const s = new Shape();
      s.moveTo(-0.92, 0.02);
      s.quadraticCurveTo(-0.55, 0.62, 0, 0.66);
      s.quadraticCurveTo(0.55, 0.62, 0.92, 0.02);
      s.quadraticCurveTo(0, -0.16, -0.92, 0.02);
      one('#23262e', hat, 0.7, new ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }).rotateX(-0.12).translate(0, 0.02, 0.3), new SphereGeometry(0.56, 20, 10, 0, PI * 2, 0, PI / 2).scale(1, 0.9, 0.9));
      one('#f7f4ee', hat, 0.6, new SphereGeometry(0.14, 14, 10).scale(1, 0.95, 0.4).translate(0, 0.33, 0.5), new BoxGeometry(0.14, 0.09, 0.06).translate(0, 0.2, 0.5), ...[-1, 1].map((q) => new CylinderGeometry(0.022, 0.022, 0.42, 8).rotateZ(q * 1.1).translate(0, 0.17, 0.47)));
      one('#23262e', hat, 0.6, ...[-1, 1].map((q) => new SphereGeometry(0.035, 8, 6).translate(q * 0.055, 0.34, 0.56)));
      this.patch = one('#23262e', all, 0.7, new CylinderGeometry(0.19, 0.19, 0.05, 20).rotateX(PI / 2).rotateY(0.33).translate(0.38, 0.37, 0.93), new CylinderGeometry(0.018, 0.018, 0.62, 6).rotateZ(0.95).rotateX(-0.35).translate(0.08, 0.6, 0.86), new CylinderGeometry(0.018, 0.018, 0.4, 6).rotateZ(-0.75).rotateX(-0.35).translate(0.62, 0.56, 0.72));
      for (let i = 0; i < 4; i++) cloth(i % 2 ? '#f7f4ee' : '#d8433f', 0.6 + i * 0.07, 0.67 + i * 0.07, 1.02);
    } else if (name === 'astronaut') {
      const glass = k.ball(1.32, k.flat('#a9d4ff', 0.16), 0, 0.2, 0, all);
      glass.renderOrder = 4;
      const shine = k.mesh(new TorusGeometry(1.2, 0.035, 8, 24, 0.75), k.flat('#ffffff', 0.75), 0, 0.2, 0.45, all);
      shine.rotation.z = 0.55;
      shine.renderOrder = 5;
      one('#eef1f7', all, 0.5, new TorusGeometry(1.03, 0.13, 12, 44).rotateX(PI / 2).translate(0, -0.52, 0));
      one('#ff7a2e', all, 0.5, new TorusGeometry(1.06, 0.05, 8, 44).rotateX(PI / 2).translate(0, -0.66, 0));
      one('#eef1f7', all, 0.5, ...[-1, 1].map((q) => new CylinderGeometry(0.2, 0.2, 0.12, 20).rotateZ(PI / 2).translate(q * 1.28, 0.12, 0)));
      one('#5db4ff', all, 0.5, new BoxGeometry(0.12, 0.07, 0.05).translate(-0.12, -0.53, 1.16), new BoxGeometry(0.07, 0.07, 0.05).translate(0.06, -0.53, 1.16));
    } else if (name === 'cowboy') {
      const brim = new CylinderGeometry(0.98, 0.98, 0.07, 40, 1);
      const at = brim.getAttribute('position');
      for (let i = 0; i < at.count; i++) at.setY(i, at.getY(i) + 0.26 * at.getX(i) ** 2);
      brim.scale(1, 1, 0.74).computeVertexNormals();
      one('#a8693a', hat, 0.85, brim, new CylinderGeometry(0.4, 0.52, 0.5, 26).translate(0, 0.26, 0), ...[-1, 1].map((q) => new SphereGeometry(0.25, 14, 10).scale(0.8, 0.62, 1.35).translate(q * 0.19, 0.5, 0)));
      one('#5b3318', hat, 0.7, new CylinderGeometry(0.515, 0.535, 0.1, 26).translate(0, 0.1, 0));
      scarf('#d8433f');
      one(GOLD, hat, 0.35, starShape(0.12).translate(0, 0.13, 0.52));
    } else if (name === 'royal') {
      one(GOLD, hat, 0.3, new CylinderGeometry(0.55, 0.52, 0.2, 30, 1, true).translate(0, 0.08, 0), new CylinderGeometry(0.5, 0.5, 0.18, 30).translate(0, 0.06, 0), ...[0, 1, 2, 3, 4, 5, 6].flatMap((i) => {
        const a = (i / 7) * PI * 2, x = Math.sin(a) * 0.5, z = Math.cos(a) * 0.5;
        return [new ConeGeometry(0.17, 0.36, 4).rotateY(a).translate(x, 0.32, z), new SphereGeometry(0.065, 10, 8).translate(x, 0.52, z)];
      }));
      one('#e2473f', hat, 0.3, ...[-0.45, 0.45].map((a) => new SphereGeometry(0.065, 10, 8).translate(Math.sin(a) * 0.55, 0.08, Math.cos(a) * 0.55)));
      one('#4c9ff5', hat, 0.3, new SphereGeometry(0.08, 10, 8).translate(0, 0.08, 0.55));
      cloth('#b3263a', 0.62, 0.95, 1.07, 0.6, PI * 2 - 1.2);
      one('#f7f4ee', all, 0.95, new TorusGeometry(0.99, 0.13, 10, 40).rotateX(PI / 2).translate(0, -0.38, 0));
      one('#23262e', all, 0.9, ...[-0.75, -0.3, 0.3, 0.75].map((a, i) => new SphereGeometry(0.04, 8, 6).translate(Math.sin(a) * 1.1, -0.35 - (i % 2) * 0.05, Math.cos(a) * 1.1)));
    } else {
      one('#2b3350', hat, 0.8, new CylinderGeometry(0.5, 0.54, 0.26, 26).translate(0, 0.06, 0), new BoxGeometry(1.24, 0.07, 1.24).rotateY(PI / 4).rotateX(0.14).translate(0, 0.24, 0));
      const tassel = new Group();
      tassel.position.set(0.6, 0.27, 0.32);
      hat.add(tassel);
      one(GOLD, tassel, 0.5, new CylinderGeometry(0.022, 0.022, 0.3, 8).translate(0, -0.15, 0), new CylinderGeometry(0.04, 0.085, 0.2, 10).translate(0, -0.38, 0), new SphereGeometry(0.05, 8, 6).translate(0, 0, 0));
      one(GOLD, hat, 0.5, new CylinderGeometry(0.02, 0.02, 0.68, 6).rotateZ(PI / 2).rotateY(-0.49).translate(0.3, 0.295, 0.16));
      this.tips.push(tassel);
      cloth('#2b3350', 0.6, 0.94, 1.06, 0.34, PI * 2 - 0.68);
      one('#4c9ff5', all, 0.8, new TorusGeometry(0.99, 0.07, 8, 40).rotateX(PI / 2).translate(0, -0.36, 0));
    }
  }
  /** @param shades he has his dark glasses on: no room for an eye patch */
  update(t: number, sway: number, shades: boolean): void {
    if (this.patch) this.patch.visible = !shades;
    for (const g of this.tips) g.rotation.z = sway * 0.7 + Math.sin(t * 1.8) * 0.05;
  }
  dispose(): void {
    this.kit.dispose();
  }
}

/** The body's middle is 0,0 and `r` its size. */
export function drawOutfit(g: CanvasRenderingContext2D, name: OutfitName, r: number): void {
  const shape = (color: string, draw: () => void) => {
    g.fillStyle = color;
    g.beginPath();
    draw();
    g.fill();
  };
  const poly = (...at: number[]) => at.forEach((v, i) => i % 2 && g[i > 1 ? 'lineTo' : 'moveTo'](at[i - 1] * r, v * r));
  const oval = (x: number, y: number, w: number, h: number) => {
    g.moveTo((x + w) * r, y * r);
    g.ellipse(x * r, y * r, w * r, h * r, 0, 0, Math.PI * 2);
  };
  const collar = (color: string) => {
    g.strokeStyle = color;
    g.lineWidth = r * 0.14;
    g.beginPath();
    g.ellipse(0, r * 0.36, r * 0.98, r * 0.2, 0, 0.1 * Math.PI, 0.9 * Math.PI);
    g.stroke();
  };
  g.save();
  collar({ wizard: '#5b46c9', chef: '#e2473f', builder: '#ff7a2e', pirate: '#d8433f', astronaut: '#eef1f7', cowboy: '#d8433f', royal: '#f7f4ee', graduate: '#2b3350' }[name]);
  if (name === 'wizard') shape('#5b46c9', () => (poly(-0.5, -0.78, 0.05, -1.75, 0.3, -1.62, 0.5, -0.78), oval(0, -0.78, 0.82, 0.1)));
  else if (name === 'chef') shape('#ffffff', () => (g.rect(-0.45 * r, -1.1 * r, 0.9 * r, 0.36 * r), oval(-0.3, -1.2, 0.32, 0.28), oval(0.3, -1.2, 0.32, 0.28), oval(0, -1.32, 0.36, 0.3)));
  else if (name === 'builder') shape('#ffc328', () => (g.ellipse(0, -0.74 * r, 0.6 * r, 0.52 * r, 0, Math.PI, 0), oval(0, -0.74, 0.76, 0.08)));
  else if (name === 'pirate') {
    shape('#23262e', () => (poly(-0.95, -0.72, -0.5, -1.2, 0, -1.35, 0.5, -1.2, 0.95, -0.72), oval(0.36, -0.12, 0.19, 0.2)));
    shape('#f7f4ee', () => oval(0, -1.02, 0.13, 0.12));
  } else if (name === 'astronaut') {
    shape('rgba(169,212,255,.18)', () => oval(0, -0.14, 1.28, 1.2));
    g.strokeStyle = 'rgba(255,255,255,.7)';
    g.lineWidth = r * 0.06;
    g.beginPath();
    g.ellipse(0, -0.14 * r, 1.14 * r, 1.06 * r, 0, -0.35 * Math.PI, -0.15 * Math.PI);
    g.stroke();
  } else if (name === 'cowboy') shape('#a8693a', () => (poly(-0.46, -0.76, -0.38, -1.28, 0, -1.2, 0.38, -1.28, 0.46, -0.76), oval(0, -0.76, 0.96, 0.12)));
  else if (name === 'royal') shape(GOLD, () => poly(-0.52, -0.74, -0.58, -1.24, -0.28, -0.98, 0, -1.3, 0.28, -0.98, 0.58, -1.24, 0.52, -0.74));
  else {
    shape('#2b3350', () => (poly(-0.85, -1.05, 0, -1.3, 0.85, -1.05, 0, -0.8), g.rect(-0.46 * r, -1.02 * r, 0.92 * r, 0.3 * r)));
    shape(GOLD, () => g.rect(0.56 * r, -1.06 * r, 0.06 * r, 0.42 * r));
  }
  g.restore();
}
