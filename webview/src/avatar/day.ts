/**
 * What Agent Smith holds on the start screen: an umbrella in the rain, a coffee in the morning, a
 * lantern late at night. Made in code when he first takes it, given back when he puts it away.
 */
import { CapsuleGeometry, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry, TorusGeometry } from 'three';
import type { BufferGeometry, Material } from 'three';
import { sipAt } from './moves';
import type { Hold } from './moves';
import type { Particles } from './particles';

export interface DayRig {
  torso: Group;
  handR: Group;
  particles: Particles;
}

export class DayProps {
  readonly group = new Group();
  private readonly made: { dispose(): void }[] = [];
  private nextAt = 0;

  constructor(
    readonly hold: Hold,
    private readonly rig: DayRig,
    accent: string,
  ) {
    this.group.userData.prop = true;
    if (hold === 'umbrella') this.umbrella(accent);
    else if (hold === 'coffee') this.coffee();
    else this.lantern();
    (hold === 'coffee' ? rig.torso : rig.handR).add(this.group);
  }

  /** @param k 0..1, how far he has it up @param u seconds since he took it */
  update(t: number, u: number, k: number): void {
    const g = this.group;
    g.visible = k > 0.02;
    g.scale.setScalar(Math.max(0.01, k) * (this.hold === 'coffee' ? 1.25 : 1));
    if (this.hold === 'coffee') {
      const sip = sipAt(u);
      g.position.set(0, -0.36 + sip * 0.2, 1.24);
      g.rotation.x = -0.55 * sip;
      if (k > 0.9 && sip < 0.3 && this.due(t, 0.32)) this.rig.particles.emit('dot', { x: (Math.random() - 0.5) * 0.16, y: 0.02, z: 1.3, vx: 0.05, vy: 0.5, ttl: 1.3, size: 0.09, grow: 2.4, color: '#cfd6e2' });
    } else if (this.hold === 'umbrella') {
      g.rotation.z = 0.05 + Math.sin(t * 1.4) * 0.035;
      if (k > 0.9 && this.due(t, 0.22)) {
        // A drop bounces off the canopy.
        const x = (Math.random() - 0.5) * 2;
        this.rig.particles.emit('dot', { x, y: 2.02 - x * x * 0.42, z: 0.6, vx: x * 0.7, vy: 0.8, gravity: 5, ttl: 0.4, size: 0.06, color: '#bcd6f2' });
      }
    } else g.rotation.z = Math.sin(t * 1.6) * 0.1;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const d of this.made) d.dispose();
  }

  private umbrella(accent: string): void {
    const g = this.group;
    g.position.set(-0.5, 0, -0.55);
    const cloth = this.mat(new Color(accent).lerp(new Color('#ffffff'), 0.08), DoubleSide);
    const pale = this.mat(new Color('#f7f4ee'), DoubleSide);
    // Eight panels, two colours in turn, each a slice of one flattened dome.
    for (let i = 0; i < 8; i++) {
      const panel = this.mesh(new SphereGeometry(1.32, 8, 8, (i * Math.PI) / 4, Math.PI / 4, 0, 1.22), i % 2 ? pale : cloth);
      panel.scale.y = 0.62;
      panel.position.y = 1.02;
      g.add(panel);
    }
    const metal = this.mat(new Color('#8b8f98'));
    const pole = this.mesh(new CylinderGeometry(0.035, 0.035, 2, 8), metal);
    pole.position.set(0.4, 0.84, 0.42);
    pole.rotation.set(0.2, 0, 0.06);
    const tip = this.mesh(new CapsuleGeometry(0.035, 0.1, 3, 8), metal);
    tip.position.y = 1.9;
    g.add(pole, tip);
  }

  private coffee(): void {
    const mug = this.mat(new Color('#3d8f9e'));
    const handle = this.mesh(new TorusGeometry(0.1, 0.03, 8, 18), mug);
    handle.position.x = 0.21;
    const coffee = this.mesh(new CylinderGeometry(0.168, 0.168, 0.02, 20), this.mat(new Color('#4a2816')));
    coffee.position.y = 0.158;
    this.group.add(this.mesh(new CylinderGeometry(0.19, 0.16, 0.32, 20), mug), handle, coffee);
  }

  private lantern(): void {
    const iron = this.mat(new Color('#6d5a45'));
    const at = (m: Mesh, y: number): Mesh => ((m.position.y = y), m);
    const light = this.keep(new MeshBasicMaterial({ color: '#ffcf70' }));
    const glow = this.keep(new MeshBasicMaterial({ color: '#ffb84d', transparent: true, opacity: 0.16, depthWrite: false }));
    const ring = at(this.mesh(new TorusGeometry(0.13, 0.022, 8, 20), iron), -0.16);
    this.group.add(ring, at(this.mesh(new CylinderGeometry(0.08, 0.2, 0.12, 16), iron), -0.32), at(this.mesh(new CylinderGeometry(0.15, 0.15, 0.3, 16), light), -0.52), at(this.mesh(new CylinderGeometry(0.2, 0.2, 0.08, 16), iron), -0.7), at(this.mesh(new SphereGeometry(0.42, 16, 12), glow), -0.52));
    this.group.position.z = 0.1;
  }

  private due(t: number, every: number): boolean {
    if (t < this.nextAt && this.nextAt - t <= every) return false;
    this.nextAt = t + every;
    return true;
  }
  private keep<T extends { dispose(): void }>(x: T): T {
    this.made.push(x);
    return x;
  }
  private mat(color: Color, side?: typeof DoubleSide): MeshStandardMaterial {
    return this.keep(new MeshStandardMaterial({ color, roughness: 0.75, emissive: color.clone(), emissiveIntensity: 0.18, ...(side ? { side } : {}) }));
  }
  private mesh(g: BufferGeometry, m: Material): Mesh {
    return new Mesh(this.keep(g), m);
  }
}
