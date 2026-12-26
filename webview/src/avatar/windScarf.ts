/**
 * The long ends of his scarf in the wind: two strips of cloth, tied at his neck. Each is a chain of
 * points that gravity pulls down and the air pushes along: strongly across the cloth, hardly along
 * it, with the square of the speed. That is why they hang in a lull, lift with a gust and stream when
 * it blows hard. Eddies shed by the cloth run down it as a wave, faster in a stronger wind.
 */
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshStandardMaterial, TorusGeometry, Vector3 } from 'three';
import type { Group } from 'three';

/** How long each step of the sums is: the same on every computer, whatever its frame rate. */
const STEP = 1 / 120;
const GRAVITY = 9.5;
/** Push of the air on the cloth, for the square of its speed. */
const PUSH = 1.5;
const NODES = 13;
/** The body as the cloth feels it. */
const BODY = 1.1;
const FLOOR = -1.02;
/** Wind of strength 1, in his units a second (he is about two high). */
export const WIND_SPEED = 9;

class Strip {
  readonly mesh: Mesh;
  private readonly p: Vector3[];
  private readonly q: Vector3[];
  private readonly gap: number;
  private phase: number;
  private readonly tan = new Vector3();
  private readonly side = new Vector3();
  private readonly face = new Vector3();
  private readonly tmp = new Vector3();

  constructor(
    private readonly root: Vector3,
    length: number,
    private readonly wide: number,
    private readonly beat: number,
    mat: MeshStandardMaterial,
    tip: string,
  ) {
    this.gap = length / (NODES - 1);
    this.p = Array.from({ length: NODES }, (_, i) => new Vector3(root.x, Math.max(FLOOR, root.y - i * this.gap), root.z));
    this.q = this.p.map((v) => v.clone());
    this.phase = beat * 5;
    const geo = new BufferGeometry(), index: number[] = [], red = new Color('#d8303a'), white = new Color('#f7f4ee'), green = new Color(tip);
    // Every stretch has corners of its own, so that the bands end in a clean line.
    for (let i = 0; i < NODES - 1; i++) index.push(i * 4, i * 4 + 1, i * 4 + 3, i * 4, i * 4 + 3, i * 4 + 2);
    geo.setAttribute('position', new BufferAttribute(new Float32Array((NODES - 1) * 4 * 3), 3));
    geo.setAttribute('normal', new BufferAttribute(new Float32Array((NODES - 1) * 4 * 3), 3));
    const colours = new Float32Array((NODES - 1) * 4 * 3);
    for (let i = 0; i < NODES - 1; i++) {
      const c = i === NODES - 2 || i === NODES - 5 ? white : i === NODES - 4 ? green : red;
      for (let v = 0; v < 4; v++) c.toArray(colours, (i * 4 + v) * 3);
    }
    geo.setAttribute('color', new BufferAttribute(colours, 3));
    geo.setIndex(index);
    this.mesh = new Mesh(geo, mat);
    this.mesh.frustumCulled = false;
  }

  /** @param at the knot now @param wind his units a second, to the right */
  step(at: Vector3, wind: number): void {
    const { p, q } = this;
    p[0].copy(at);
    q[0].copy(at);
    const hard = Math.abs(wind);
    this.phase += STEP * Math.PI * 2 * (0.5 + 0.2 * hard) * this.beat;
    for (let i = 1; i < NODES; i++) {
      const a = p[i], b = q[i], s = i / (NODES - 1);
      let vx = (a.x - b.x) / STEP, vy = (a.y - b.y) / STEP, vz = (a.z - b.z) / STEP;
      this.tan.subVectors(a, p[i - 1]).normalize();
      // The air against the cloth here, split into along it and across it.
      // Close to the ground the air has to go up and round him.
      const rx = wind - vx, ry = hard * 0.15 - vy, rz = -vz, along = rx * this.tan.x + ry * this.tan.y + rz * this.tan.z;
      const nx = rx - along * this.tan.x, ny = ry - along * this.tan.y, nz = rz - along * this.tan.z, speed = Math.hypot(rx, ry, rz);
      const across = Math.min(PUSH * speed, 40), slip = across * 0.16;
      // The wave of the eddies: up and down the cloth, across it, stronger towards the free end.
      const lift = Math.sin(this.phase - s * 6.2) * 0.34 * hard * hard * s, turn = Math.cos(this.phase * 0.63 - s * 4.4) * 0.1 * hard * hard * s;
      vx += STEP * (across * nx + slip * along * this.tan.x - lift * this.tan.y);
      vy += STEP * (across * ny + slip * along * this.tan.y + lift * this.tan.x - GRAVITY);
      vz += STEP * (across * nz + slip * along * this.tan.z + turn);
      // The friction inside the cloth.
      const keep = 1 - 1.1 * STEP;
      b.copy(a);
      a.x += vx * keep * STEP;
      a.y += vy * keep * STEP;
      a.z += vz * keep * STEP;
    }
    for (let n = 0; n < 10; n++) {
      for (let i = 1; i < NODES; i++) {
        const a = p[i - 1], b = p[i], d = this.tmp.subVectors(b, a), l = d.length() || 1e-6, off = (l - this.gap) / l;
        if (i === 1) b.addScaledVector(d, -off);
        else {
          a.addScaledVector(d, off * 0.5);
          b.addScaledVector(d, -off * 0.5);
        }
      }
      for (let i = 1; i < NODES; i++) {
        const v = p[i], r = Math.hypot(v.x, v.y * 1.02, v.z);
        // It lies on his back, and on the message box.
        if (r < BODY && r > 1e-4) v.multiplyScalar(1 + (BODY / r - 1) * 0.5);
        if (v.y < FLOOR) {
          v.y = FLOOR;
          q[i].x += (v.x - q[i].x) * 0.06;
        }
      }
    }
  }

  /** @param k 0..1, how far it is out */
  draw(k: number): void {
    const pos = this.mesh.geometry.getAttribute('position') as BufferAttribute, nor = this.mesh.geometry.getAttribute('normal') as BufferAttribute, { p } = this;
    let lx = 0, ly = 0, lz = 0, rx = 0, ry = 0, rz = 0, fx = 0, fy = 0, fz = 1;
    for (let i = 0; i < NODES; i++) {
      this.tan.subVectors(p[Math.min(NODES - 1, i + 1)], p[Math.max(0, i - 1)]).normalize();
      const s = i / (NODES - 1), roll = Math.sin(this.phase * 0.8 - s * 5) * 0.55 * s;
      this.face.set(0.12, roll, 1).normalize();
      this.side.crossVectors(this.face, this.tan).normalize();
      this.face.crossVectors(this.tan, this.side);
      const w = this.wide * (0.42 + 0.1 * Math.min(1, s * 3)) * k, a = p[i];
      const nlx = a.x - this.side.x * w, nly = a.y - this.side.y * w, nlz = a.z - this.side.z * w, nrx = a.x + this.side.x * w, nry = a.y + this.side.y * w, nrz = a.z + this.side.z * w;
      if (i) {
        const v = (i - 1) * 4;
        pos.setXYZ(v, lx, ly, lz);
        pos.setXYZ(v + 1, rx, ry, rz);
        pos.setXYZ(v + 2, nlx, nly, nlz);
        pos.setXYZ(v + 3, nrx, nry, nrz);
        nor.setXYZ(v, fx, fy, fz);
        nor.setXYZ(v + 1, fx, fy, fz);
        nor.setXYZ(v + 2, this.face.x, this.face.y, this.face.z);
        nor.setXYZ(v + 3, this.face.x, this.face.y, this.face.z);
      }
      [lx, ly, lz, rx, ry, rz] = [nlx, nly, nlz, nrx, nry, nrz];
      [fx, fy, fz] = [this.face.x, this.face.y, this.face.z];
    }
    pos.needsUpdate = nor.needsUpdate = true;
  }
  /** Where the free end is, for the tests. */
  get end(): Vector3 {
    return this.p[NODES - 1];
  }
  knot(torso: Group, out: Vector3): Vector3 {
    return torso.localToWorld(out.copy(this.root));
  }
}

export class WindScarf {
  private readonly mat = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.9, emissive: new Color('#d8303a'), emissiveIntensity: 0.1 });
  private readonly strips: Strip[];
  private readonly loop: Mesh;
  private readonly from: Vector3[];
  private readonly to: Vector3[];
  private readonly at = new Vector3();
  private left = 0;

  constructor(
    scene: { add(o: Mesh): unknown },
    private readonly torso: Group,
  ) {
    this.strips = [new Strip(new Vector3(0.1, -0.24, -1.02), 2.15, 0.3, 1, this.mat, '#2f9e62'), new Strip(new Vector3(-0.12, -0.34, -1.12), 1.7, 0.27, 1.23, this.mat, '#f7f4ee')];
    this.from = this.strips.map((s) => s.knot(torso, new Vector3()));
    this.to = this.from.map((v) => v.clone());
    // Out of the winter outfit's days this is all he wears: the scarf round his neck.
    this.loop = new Mesh(new TorusGeometry(0.985, 0.13, 12, 48), new MeshStandardMaterial({ color: '#d8303a', roughness: 0.85, emissive: new Color('#d8303a'), emissiveIntensity: 0.16 }));
    this.loop.rotation.x = Math.PI / 2;
    this.loop.scale.set(1, 1, 0.9);
    this.loop.position.y = -0.36;
    for (const o of [this.loop, ...this.strips.map((s) => s.mesh)]) o.userData.prop = true;
    torso.add(this.loop);
    for (const s of this.strips) scene.add(s.mesh);
  }

  /** @param wind his units a second, the walk already taken off @param own he wears a scarf already @param k 0..1, how far it is out */
  update(dt: number, wind: number, own: boolean, k = 1): void {
    this.loop.visible = !own;
    this.loop.scale.set(1, 1, 0.9 * k);
    this.torso.updateWorldMatrix(true, false);
    this.strips.forEach((s, i) => (this.from[i].copy(this.to[i]), s.knot(this.torso, this.to[i])));
    this.left = Math.min(0.1, this.left + dt);
    const n = Math.floor(this.left / STEP);
    this.left -= n * STEP;
    // The knot moves evenly through the steps of a frame, so that a turn of his does not tug.
    for (let k = 1; k <= n; k++) this.strips.forEach((s, i) => s.step(this.at.lerpVectors(this.from[i], this.to[i], k / n), wind));
    for (const s of this.strips) s.draw(k);
  }

  /** The free ends, for the tests. */
  get ends(): readonly Vector3[] {
    return this.strips.map((s) => s.end);
  }

  dispose(): void {
    for (const s of this.strips) {
      s.mesh.removeFromParent();
      s.mesh.geometry.dispose();
    }
    this.loop.removeFromParent();
    this.loop.geometry.dispose();
    (this.loop.material as MeshStandardMaterial).dispose();
    this.mat.dispose();
  }
}
