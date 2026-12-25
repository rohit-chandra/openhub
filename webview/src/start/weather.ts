import { Pace, knownLevel, learn } from './pace';

/*
 * Falling snow and rain, drawn by the graphics card. Where a flake or a drop is follows from its
 * number and the time alone, worked out in the vertex shader: the script sends a dozen numbers per
 * frame and moves nothing itself. One canvas, on the start screen only, given back when it goes.
 */
const HEAD = `#version 300 es
precision highp float;
uniform vec2 R; uniform float T, D, A, F, day, I; uniform vec4 B; uniform vec3 P; uniform sampler2D S;
float h(float a, float b){ vec3 p = fract(vec3(a, b, a + b) * vec3(.1031, .1030, .0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
// The top of what lies on the message box at x, in px from the top.
float ground(float x){ return texture(S, vec2(x / R.x, .5)).r; }
vec4 at(vec2 p){ return vec4(p.x / R.x * 2. - 1., 1. - p.y / R.y * 2., 0., 1.); }
// Quieter behind the words of the session list.
float words(vec2 p){ float side = smoothstep(120., 250., abs(p.x - R.x * .5)); float row = smoothstep(.2, .3, p.y / B.z) * (1. - smoothstep(.66, .78, p.y / B.z)); return mix(1., mix(.32, 1., side), row); }
`;
const SNOW_V = HEAD + `out float a; out float soft;
void main(){
  float i = float(gl_VertexID), d = pow(h(i, 1.), 1.35), q = h(i, 2.), wob = h(i, 5.);
  // Bigger flakes fall faster; all of them slowly.
  float v = mix(13., 50., d) * (.82 + .36 * q), H = R.y + 24., u = T * v / H + h(i, 3.), n = floor(u), f = fract(u);
  float y = f * H - 12., since = y / v;
  float x = h(i, n + 7.) * (R.x + 160.) - 80.;
  // The wind of the whole sky, a slow swirl that differs from place to place, and each flake's own flutter.
  x += (30. * sin(T * .113) + 15. * sin(T * .247 + 1.3)) * (.35 + .75 * d) + since * 2.4 * d;
  x += 9. * sin(x * .009 + y * .012 + T * .33) + (3. + 8. * wob) * sin(since * (.55 + .7 * q) + wob * 40.) + 1.8 * sin(since * 2.1 + q * 20.);
  vec2 p = vec2(x, y);
  // A moving pointer stirs the air.
  vec2 off = p - P.xy; p += normalize(off + .001) * P.z * exp(-dot(off, off) / 5200.);
  float size = mix(1.9, 7.2, d * d) * (.85 + .3 * wob), top = ground(p.x);
  a = mix(.34, .8, d) * A * words(p) * smoothstep(-10., 12., y);
  // One in four of the near ones comes down on what lies there. All the others fall on behind the
  // see-through box, on the same way and as bright as before, to the end of the view.
  if (d > .3 && h(i, n + 13.) < .25) a *= 1. - smoothstep(top - 1., top + 3., p.y);
  soft = mix(.45, .1, d);
  gl_Position = at(p); gl_PointSize = size * D * 1.;
}`;
const SNOW_F = `#version 300 es
precision mediump float; in float a; in float soft; uniform float day; out vec4 o;
void main(){ float r = length(gl_PointCoord - .5) * 2.; float k = a * (1. - smoothstep(soft, 1., r)); o = vec4(mix(vec3(.95, .97, 1.), vec3(.45, .57, .76), day) * k, k); }`;
const RAIN_V = HEAD + `out float a; out vec2 e;
void main(){
  float i = float(gl_InstanceID), d = pow(h(i, 1.), 1.5), q = h(i, 2.);
  // Terminal speed, and the streak an eye (or a film) sees in about a fiftieth of a second.
  float v = mix(330., 900., d) * (.86 + .28 * q), len = v * mix(.02, .031, q) * mix(.62, 1., I), H = R.y + len + 60., u = T * v / H + h(i, 3.), n = floor(u), f = fract(u);
  float lean = mix(.03, .1, I) + .025 * sin(T * .19) + .014 * sin(T * .43 + 1.) + (h(i, 9.) - .5) * .012;
  float x0 = h(i, n + 11.) * (R.x + R.y * .2) - R.y * .16, y = f * H - 30.;
  int c = gl_VertexID % 6; float along = (c == 0 || c == 1 || c == 3) ? 0. : 1., side = (c == 0 || c == 2 || c == 5) ? -1. : 1.;
  float top = d > .5 ? ground(x0 + lean * y) : R.y + 99., headY = min(y, top), tailY = min(y - len, top);
  float py = mix(tailY, headY, along), w = mix(.55, 1.05, d);
  // In a gentle rain only some of the drops are there; the rest join as it grows.
  a = mix(.08, .3, d) * (.55 + .45 * h(i, n + 5.)) * A * smoothstep(-.1, .06, I - h(i, 13.)) * mix(.55, 1., words(vec2(x0 + lean * y, y))) * (1. + F * 1.6) * (tailY >= top ? 0. : 1.);
  e = vec2(side, along);
  gl_Position = at(vec2(x0 + lean * py + side * w, py));
}`;
const RAIN_F = `#version 300 es
precision mediump float; in float a; in vec2 e; uniform float day; out vec4 o;
void main(){ float k = a * (1. - e.x * e.x) * smoothstep(0., .75, e.y) * (1. - smoothstep(.93, 1., e.y)); o = vec4(mix(vec3(.74, .83, .94), vec3(.25, .36, .5), day) * k, k); }`;
  // Where near drops come down: a few beads thrown up, falling back, and a ring that widens on the water.
const HIT_V = HEAD + `out float a; out float ring; out float t;
void main(){
  float slot = floor(float(gl_VertexID) / 5.), j = mod(float(gl_VertexID), 5.), per = .34 + .5 * h(slot, 1.);
  float u = T / per + h(slot, 2.), n = floor(u); t = fract(u);
  float x = mix(B.x, B.y, h(slot, n + 3.)), s = t * per, top = ground(x); vec2 p = vec2(x, top); ring = 0.;
  if (j < 4.) {
    float g = h(slot * 5. + j, n + 1.), k = (j < 2. ? -1. : 1.);
    vec2 v = vec2(k * mix(12., 58., g), -mix(45., 125., h(slot * 5. + j, n + 2.)));
    p += v * s + vec2(0., 450. * s * s);
    v *= mix(.6, 1., I); a = p.y > top + 1. ? 0. : .75 * (1. - t * .6); gl_PointSize = mix(1.2, 2.1, g) * D;
  } else { ring = 1.; a = .5 * (1. - t) * (1. - t); p.y += 1.; gl_PointSize = (4. + 15. * sqrt(t)) * D; }
  a *= A * (1. + F) * step(h(slot, n + 9.), .12 + .88 * I); gl_Position = at(p);
}`;
const HIT_F = `#version 300 es
precision mediump float; in float a; in float ring; in float t; uniform float day; out vec4 o;
void main(){ vec2 q = (gl_PointCoord - .5) * 2.; float k;
  if (ring > .5) { q.y *= 3.4; float r = length(q); k = a * smoothstep(.62, .82, r) * (1. - smoothstep(.86, 1., r)); } else k = a * (1. - smoothstep(.4, 1., length(q)));
  o = vec4(mix(vec3(.82, .9, 1.), vec3(.24, .38, .56), day) * k, k); }`;

const NAMES = ['I', 'R', 'T', 'D', 'A', 'F', 'day', 'B', 'P', 'S'] as const;
interface Program {
  p: WebGLProgram;
  at: Record<(typeof NAMES)[number], WebGLUniformLocation | null>;
}

export class Weather {
  private readonly canvas = Object.assign(document.createElement('canvas'), { className: 'weather' });
  private gl: WebGL2RenderingContext;
  private readonly prog: Partial<Record<'snow' | 'rain' | 'hit', Program>>;
  private raf = 0;
  private last = 0;
  readonly pace = new Pace(knownLevel());
  private clock = Math.random() * 400 + 60;
  private fall = this.clock;
  /** How hard it rains, 0..1, and the strength it makes for. */
  hard: number;
  private aim: number;
  private turnAt = performance.now() + 7000;
  private size = [0, 0, 0];
  private box = [0, 1, 1];
  private pointer = { x: -999, y: -999, k: 0 };
  private on = false;
  /** Waits until the graphics card has really drawn the first picture. */
  private first: WebGLSync | undefined;
  /** Seconds it has been falling, for the tests. */
  get time(): number {
    return this.clock;
  }
  /** Pictures drawn, for the tests. */
  frames = 0;

  /** @throws where the graphics card cannot draw it: the caller shows the plain snow instead */
  constructor(
    readonly kind: 'snow' | 'rain',
    into: HTMLElement,
    private readonly o: { range: readonly [number, number]; flash: (now: number) => number; light: () => boolean; lost: () => void; falling: () => void },
  ) {
    this.hard = this.aim = o.range[0] + 0.15;
    const gl = this.canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('no WebGL2');
    this.gl = gl;
    // Only what this day needs: a card can take a second for each of them.
    this.prog = kind === 'snow' ? { snow: this.build(SNOW_V, SNOW_F) } : { rain: this.build(RAIN_V, RAIN_F), hit: this.build(HIT_V, HIT_F) };
    gl.bindVertexArray(gl.createVertexArray());
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.canvas.addEventListener('webglcontextlost', this.onLost);
    into.append(this.canvas);
    window.addEventListener('pointermove', this.onPointer, { passive: true });
  }

  run(on: boolean): void {
    this.on = on;
    this.pace.resume();
    this.last = performance.now();
    if (!on) cancelAnimationFrame(this.raf);
    this.raf = on ? requestAnimationFrame(this.draw) : 0;
  }
  /** @param tops the ground under each px column, from the canvas's top; @param box its left, right and top */
  ground(tops: Float32Array, box: [number, number, number]): void {
    this.box = box;
    this.gl.texImage2D(this.gl.TEXTURE_2D, 0, this.gl.R32F, tops.length, 1, 0, this.gl.RED, this.gl.FLOAT, tops);
    // Opened while another window is active: it holds still, but the sky is not empty over the snow on the box.
    if (!this.on && !this.frames) this.paint(performance.now(), 0);
  }
  dispose(): void {
    this.run(false);
    window.removeEventListener('pointermove', this.onPointer);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.remove();
    // A page may keep only so many contexts, and Agent Smith needs his.
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private readonly onLost = (): void => {
    this.run(false);
    this.o.lost();
  };
  private readonly onPointer = (e: PointerEvent): void => {
    if (this.kind !== 'snow' || !this.on) return;
    const b = this.canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    this.pointer = { x, y, k: Math.min(1, this.pointer.k + Math.hypot(x - this.pointer.x, y - this.pointer.y) / 260) };
  };
  private build(v: string, f: string): Program {
    const gl = this.gl, p = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'program');
    return { p, at: Object.fromEntries(NAMES.map((n) => [n, gl.getUniformLocation(p, n)])) as Program['at'] };
  }
  private readonly draw = (now: number): void => {
    if (!this.on) return;
    this.raf = requestAnimationFrame(this.draw);
    if (this.first && this.gl.clientWaitSync(this.first, 0, 0) !== this.gl.TIMEOUT_EXPIRED) {
      this.gl.deleteSync(this.first);
      this.first = undefined;
      this.o.falling();
    }
    // Thirty pictures a second are enough for snow and for rain, at half the cost of sixty; a slow computer gets fewer.
    if (this.pace.frame(now)) learn(this.pace.level);
    if (!this.pace.now.every) return cancelAnimationFrame(this.raf);
    if (now - this.last < this.pace.now.every - 4) return;
    // The time that has really passed: with few pictures a second (VS Code is still starting) it falls as fast as ever.
    const dt = Math.max(0, Math.min(0.5, (now - this.last) / 1000));
    this.last = now;
    this.paint(now, dt);
  };
  /** The picture so many seconds later, drawn at once, for the tests: its pixels can be read until this task ends. */
  step(seconds: number): void {
    this.paint(performance.now(), seconds);
  }
  private paint(now: number, dt: number): void {
    const gl = this.gl;
    this.clock += dt;
    // Showers: every 9 to 24 s the rain makes for another strength, and takes several seconds to get there.
    if (now > this.turnAt) {
      this.turnAt = now + 9000 + Math.random() * 15_000;
      const [a, b] = this.o.range, mid = (a + b) / 2;
      this.aim = this.aim > mid ? a + Math.random() * (mid - a) * 0.8 : mid + Math.random() * (b - mid);
    }
    this.hard += (this.aim - this.hard) * (1 - Math.exp(-dt / 4.5));
    // Small drops of a gentle rain fall slower than the big ones of a shower.
    this.fall += dt * (0.62 + 0.42 * this.hard);
    this.pointer.k *= Math.exp(-dt * 2.6);
    // One and a half pixels are as many as falling snow needs.
    const { sharp, share } = this.pace.now, r = Math.min(sharp, devicePixelRatio || 1), w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (this.size[0] !== w || this.size[1] !== h || this.size[2] !== r) {
      this.size = [w, h, r];
      this.canvas.width = w * r;
      this.canvas.height = h * r;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const area = (w * h) / (900 * 610), day = this.o.light() ? 1 : 0;
    const use = (name: 'snow' | 'rain' | 'hit'): void => {
      const q = this.prog[name]!;
      gl.useProgram(q.p);
      const a = q.at;
      gl.uniform2f(a.R, w, h);
      gl.uniform1f(a.T, name === 'rain' ? this.fall : this.clock);
      gl.uniform1f(a.I, this.hard);
      gl.uniform1f(a.D, r);
      // The sky it is in fades in as a whole (`start-in`).
      gl.uniform1f(a.A, 1);
      gl.uniform1f(a.F, this.o.flash(now));
      gl.uniform1f(a.day, day);
      gl.uniform4f(a.B, this.box[0], this.box[1], this.box[2], 0);
      gl.uniform3f(a.P, this.pointer.x, this.pointer.y, this.pointer.k * 26);
    };
    if (this.kind === 'snow') {
      use('snow');
      gl.drawArrays(gl.POINTS, 0, Math.round(Math.min(600, 260 * area) * share));
    } else {
      use('rain');
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, Math.round(Math.min(1400, 560 * area) * share));
      use('hit');
      gl.drawArrays(gl.POINTS, 0, 5 * Math.round(Math.min(46, (this.box[1] - this.box[0]) / 26)));
    }
    if (!this.frames++) {
      this.first = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) ?? undefined;
      gl.flush();
    }
  }
}
