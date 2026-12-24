import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { COLS, ROWS, HIDDEN, DIRS, E, W, networks, place, dropY } from './engine.js';

export const COLORS = ['#ff8a5c', '#ffc53d', '#8fd14f', '#2ec4a6', '#4aa8ff', '#8a7dff', '#e56bd6', '#b8c7d9'];
const COLD = new THREE.Color(0.0, 0.42, 1.7);
const HOT = new THREE.Color(1.9, 0.2, 0.0);
const GOLD = new THREE.Color(1.7, 0.85, 0.05);
const WHITE = new THREE.Color(1.2, 1.5, 1.8);
const WHITE1 = new THREE.Color(1, 1, 1);
const BLACK = new THREE.Color(0, 0, 0);
const wx = (x) => x - (COLS - 1) / 2;
const wy = (y) => ROWS - 1 - y;
const VIS = ROWS - HIDDEN;
const uTime = { value: 0 };
const Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0);

/** Rendert de scène met MSAA in een eigen buffer; bloom op MSAA-buffers is op geïntegreerde GPU's 5x trager. */
class SmoothScenePass extends Pass {
  constructor(scene, backdrop, camera) {
    super();
    Object.assign(this, { scene, backdrop, camera, needsSwap: false, tick: 0 });
    this.back = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    scene.background = this.back.texture;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2 });
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: this.rt.texture }, opacity: { value: 1 } },
      vertexShader: CopyShader.vertexShader, fragmentShader: CopyShader.fragmentShader, depthTest: false, depthWrite: false,
    }));
  }
  setSize(w, h) { this.rt.setSize(w, h); this.back.setSize(w >> 1, h >> 1); this.tick = 0; }
  render(renderer, writeBuffer, readBuffer) {
    // Achtergrond op halve resolutie, om het andere beeld: zacht, en veel lichter voor de GPU
    if (this.tick++ % 2 === 0) {
      renderer.setRenderTarget(this.back);
      renderer.render(this.backdrop, this.camera);
    }
    renderer.setRenderTarget(this.rt);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(readBuffer);
    this.quad.render(renderer);
  }
}

function glowMaterial(params) {
  const m = new THREE.MeshStandardMaterial(params);
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 iGlow;varying vec3 vGlow;varying vec3 vW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGlow=iGlow;vW=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGlow;varying vec3 vW;uniform float uTime;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float dirF = vGlow.r > vGlow.b ? -1. : 1.;
        float wv = sin(vW.x*4.5 + sin(vW.y*3.)*.8 - uTime*7.*dirF);
        totalEmissiveRadiance += vGlow*(.72+.4*wv*wv*wv);`);
  };
  return m;
}

class Part {
  constructor(scene, geo, mat, cap) {
    geo.setAttribute('iGlow', new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.glow = geo.attributes.iGlow;
    this.cap = cap;
    this.n = 0;
    scene.add(this.mesh);
  }
  push(m, color, glow) {
    if (this.n >= this.cap) return;
    this.mesh.setMatrixAt(this.n, m);
    this.mesh.setColorAt(this.n, color);
    this.glow.setXYZ(this.n, glow.r, glow.g, glow.b);
    this.n++;
  }
  flush() {
    this.mesh.count = this.n;
    this.n = 0;
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor.needsUpdate = this.glow.needsUpdate = true;
  }
}

const armM = DIRS.map((_, i) => new THREE.Matrix4().makeRotationZ(-i * Math.PI / 2));

class Layer {
  constructor(scene, cap, mats) {
    const arm = new THREE.CylinderGeometry(0.165, 0.165, 0.5, 14, 1, true).translate(0, 0.25, 0.24);
    const collar = new THREE.CylinderGeometry(0.245, 0.245, 0.13, 16).translate(0, 0.435, 0.24);
    this.block = new Part(scene, new RoundedBoxGeometry(0.95, 0.95, 0.46, 3, 0.1), mats.block, cap);
    this.arm = new Part(scene, arm, mats.pipe, cap * 4);
    this.collar = new Part(scene, collar, mats.collar, cap * 4);
    this.hub = new Part(scene, new THREE.SphereGeometry(0.215, 18, 12).translate(0, 0, 0.24), mats.pipe, cap);
    this.ball = new Part(scene, new THREE.SphereGeometry(0.36, 24, 16).translate(0, 0, 0.3), mats.collar, cap);
    this.parts = [this.block, this.arm, this.collar, this.hub, this.ball];
    this.m = new THREE.Matrix4();
    this.dark = new THREE.Color();
    this.light = new THREE.Color();
    this.half = new THREE.Color();
  }
  cell(m, cell, color, glow) {
    this.dark.copy(color).multiplyScalar(0.42);
    this.light.copy(color).lerp(WHITE1, 0.12).multiplyScalar(1 - 0.85 * Math.min(1, Math.max(glow.r, glow.b))); // water verdringt de metaalkleur
    this.half.copy(glow).multiplyScalar(0.07);
    this.block.push(m, this.dark, this.half);
    if (cell.kind === 'bomb') { this.ball.push(m, color, glow); return; }
    this.hub.push(m, this.light, glow);
    DIRS.forEach((d, i) => {
      if (!(cell.mask & d.bit)) return;
      this.m.multiplyMatrices(m, armM[i]);
      this.arm.push(this.m, this.light, glow);
      this.collar.push(this.m, color, this.half);
    });
  }
  flush() { this.parts.forEach((p) => p.flush()); }
}

class Particles {
  constructor(scene, cap = 2200) {
    this.cap = cap; this.i = 0;
    this.p = new Float32Array(cap * 3); this.v = new Float32Array(cap * 3); this.c = new Float32Array(cap * 3);
    this.s = new Float32Array(cap); this.life = new Float32Array(cap); this.max = new Float32Array(cap).fill(1); this.a = new Float32Array(cap);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.c, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.s, 1));
    g.setAttribute('aLife', new THREE.BufferAttribute(this.a, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uScale: { value: 600 } },
      vertexShader: `attribute vec3 color;attribute float aSize,aLife;varying vec3 vC;varying float vL;uniform float uScale;
        void main(){vC=color;vL=aLife;vec4 q=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*q;gl_PointSize=aLife<=0.?0.:aSize*uScale/-q.z;}`,
      fragmentShader: `varying vec3 vC;varying float vL;void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;
        float a=smoothstep(1.,.55,d)*.55+smoothstep(.45,0.,length(gl_PointCoord-vec2(.38,.36)))*.8;gl_FragColor=vec4(vC*a*min(1.,vL*2.5),1.);}`,
    });
    this.pts = new THREE.Points(g, this.mat);
    this.pts.frustumCulled = false;
    scene.add(this.pts);
  }
  burst(x, y, color, n, power = 6, size = 0.16) {
    for (let k = 0; k < n; k++) {
      const i = this.i = (this.i + 1) % this.cap, j = i * 3, a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * power;
      this.p[j] = x + (Math.random() - 0.5) * 0.7; this.p[j + 1] = y + (Math.random() - 0.5) * 0.7; this.p[j + 2] = 0.4;
      this.v[j] = Math.cos(a) * r; this.v[j + 1] = Math.sin(a) * r + power * 0.35; this.v[j + 2] = Math.random() * power * 0.9;
      this.c[j] = color.r; this.c[j + 1] = color.g; this.c[j + 2] = color.b;
      this.s[i] = size * (0.4 + Math.random());
      this.life[i] = this.max[i] = 0.5 + Math.random() * 0.7;
    }
  }
  update(dt) {
    let busy = false;
    for (let i = 0, j = 0; i < this.cap; i++, j += 3) {
      if (this.life[i] <= 0) { this.a[i] = 0; continue; }
      busy = true;
      this.life[i] -= dt; this.a[i] = Math.max(0, this.life[i] / this.max[i]);
      this.v[j + 1] -= 17 * dt;
      this.p[j] += this.v[j] * dt; this.p[j + 1] += this.v[j + 1] * dt; this.p[j + 2] += this.v[j + 2] * dt;
      if (this.p[j + 1] < 0 && this.v[j + 1] < 0) { this.v[j + 1] *= -0.35; this.p[j + 1] = 0; }
    }
    this.pts.visible = busy;
    if (busy) for (const k of ['position', 'color', 'aSize', 'aLife']) this.pts.geometry.attributes[k].needsUpdate = true;
  }
}

export class View {
  constructor(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.32;
    this.backdrop = new THREE.Scene();
    this.backdrop.environment = this.scene.environment;
    this.backdrop.environmentIntensity = 0.32;
    this.camera = new THREE.PerspectiveCamera(32, 1, 1, 90);
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

    const key = new THREE.DirectionalLight('#fff1dc', 1.25); key.position.set(-5, 18, 14);
    const rim = new THREE.DirectionalLight('#5fc8ff', 0.7); rim.position.set(9, 2, 6);
    this.scene.add(key, rim);
    this.backdrop.add(key.clone(), rim.clone());

    this.solid = new Layer(this.scene, COLS * ROWS + 12, {
      block: glowMaterial({ roughness: 0.5, metalness: 0.1 }),
      pipe: glowMaterial({ roughness: 0.32, metalness: 0.25 }),
      collar: glowMaterial({ roughness: 0.35, metalness: 0.5 }),
    });
    const ghost = (opacity) => glowMaterial({ roughness: 0.6, transparent: true, opacity, depthWrite: false });
    this.ghost = new Layer(this.scene, 12, { block: ghost(0.16), pipe: ghost(0.42), collar: ghost(0.22) });
    this.particles = new Particles(this.scene);
    this.buildRoom();

    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 0 });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new SmoothScenePass(this.scene, this.backdrop, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.5, 1.0);
    const bloomSize = this.bloom.setSize.bind(this.bloom);
    this.bloom.setSize = (w, h) => bloomSize(w / 2, h / 2); // gloed is zacht: halve resolutie volstaat
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.quality = Math.min(devicePixelRatio, 1.75);
    this.slow = 0;
    this.insets = { top: 0, bottom: 0, side: 0 };
    this.pointer = { x: 0, y: 0 };
    this.cam = { x: 0, y: 0 };
    this.clearVisuals();
  }

  clearVisuals() {
    this.vis = new Map();
    this.sides = new Map();
    this.clearing = new Map();
    this.shake = 0; this.kick = 0; this.punch = 0;
    this.spin = 0; this.flip = 0;
    this.activePos = null; this.ghostKey = ''; this.ghostInfo = null;
  }

  buildRoom() {
    const s = this.scene;
    this.bgU = { uTime, uHue: { value: 0 }, uPulse: { value: 0 } };
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(120, 80), new THREE.ShaderMaterial({
      uniforms: this.bgU, depthWrite: false,
      vertexShader: 'varying vec2 v;void main(){v=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 v;uniform float uTime,uHue,uPulse;
        vec3 hsv(vec3 c){vec3 p=abs(fract(c.xxx+vec3(1.,2./3.,1./3.))*6.-3.);return c.z*mix(vec3(1.),clamp(p-1.,0.,1.),c.y);}
        float ca(vec2 p){float t=uTime*.35,c=0.;vec2 i=p;for(int n=0;n<4;n++){float k=t*(1.-.3/float(n+1));
          i=p+vec2(cos(k-i.x)+sin(k+i.y),sin(k-i.y)+cos(k+i.x));c+=1./length(vec2(p.x/(sin(i.x+k)/.006),p.y/(cos(i.y+k)/.006)));}
          return pow(abs(1.17-pow(c/4.,1.4)),8.);}
        void main(){float h=.56+uHue;vec2 p=v/18.;float g=smoothstep(2.,-.6,length(p*vec2(.8,1.)));
          vec3 col=mix(hsv(vec3(h+.08,.85,.02)),hsv(vec3(h,.82,.11)),g);
          float k=clamp(ca(mod(v*.32,6.283)-250.),0.,1.);
          col+=hsv(vec3(h-.05,.6,1.))*k*(.05+.1*uPulse)*(.4+g);gl_FragColor=vec4(col,1.);}`,
    }));
    bg.position.set(0, 8, -16);
    this.backdrop.add(bg);

    // Decorbuizen op de achtergrond
    const metal = new THREE.MeshStandardMaterial({ color: '#274455', metalness: 0.85, roughness: 0.35 });
    const copper = new THREE.MeshStandardMaterial({ color: '#6e3a22', metalness: 0.9, roughness: 0.32 });
    const tube = new THREE.CylinderGeometry(1, 1, 1, 20), rand = (a, b) => a + Math.random() * (b - a);
    for (let i = 0; i < 18; i++) {
      const vert = i % 3 !== 0, rad = rand(0.25, 0.75), z = rand(-11, -4), mat = i % 4 === 1 ? copper : metal;
      const pos = vert ? [(i % 2 ? 1 : -1) * rand(6.5, 20), 8, z] : [0, rand(-4, 21), z - 1];
      const m = new THREE.Mesh(tube, mat);
      m.scale.set(rad, 70, rad); m.position.set(...pos);
      if (!vert) m.rotation.z = Math.PI / 2;
      this.backdrop.add(m);
      for (let k = 0; k < 5; k++) {
        const f = new THREE.Mesh(tube, mat), o = -16 + k * 8 + rand(-2, 2);
        f.scale.set(rad * 1.3, 0.35, rad * 1.3); f.rotation.z = m.rotation.z;
        f.position.set(vert ? pos[0] : o, vert ? 8 + o : pos[1], pos[2]);
        this.backdrop.add(f);
      }
    }

    // Speelveld
    const back = new THREE.Mesh(new THREE.PlaneGeometry(COLS, VIS), new THREE.ShaderMaterial({
      transparent: true,
      vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 v;void main(){vec2 c=v*vec2(${COLS}.,${VIS}.);vec2 f=abs(fract(c)-.5);float l=smoothstep(.465,.5,max(f.x,f.y));
        float ch=mod(floor(c.x),2.);vec3 col=mix(vec3(.006,.016,.03),vec3(.011,.027,.046),ch);
        col+=vec3(.03,.1,.15)*l*.55;col+=vec3(0.,.035,.09)*exp(-c.x*1.3)+vec3(.09,.022,0.)*exp(-(${COLS}.-c.x)*1.3);gl_FragColor=vec4(col,1.);}`,
    }));
    back.position.set(0, VIS / 2 - 0.5, -0.3);
    s.add(back);

    const steel = new THREE.MeshStandardMaterial({ color: '#566a78', metalness: 0.8, roughness: 0.4 });
    this.walls = [[-1, COLD], [1, HOT]].map(([side, col]) => {
      const x = side * (COLS / 2 + 0.55);
      const mat = new THREE.MeshStandardMaterial({ color: '#0a1218', emissive: col, emissiveIntensity: 0.5, roughness: 0.15, metalness: 0.2 });
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, VIS + 1.4, 24), mat);
      pipe.position.set(x, VIS / 2 - 0.5, 0.1);
      s.add(pipe);
      for (const y of [-0.9, VIS * 0.25 - 0.5, VIS * 0.5 - 0.5, VIS * 0.75 - 0.5, VIS - 0.1]) {
        const f = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.43, 0.26, 24), steel);
        f.position.set(x, y, 0.1); s.add(f);
      }
      const nozzles = [];
      for (let r = HIDDEN; r < ROWS; r++) {
        const nm = new THREE.MeshStandardMaterial({ color: '#5d7382', metalness: 0.7, roughness: 0.42, emissive: col, emissiveIntensity: 0 });
        const n = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.34, 16), nm);
        n.rotation.z = Math.PI / 2; n.position.set(side * (COLS / 2 + 0.18), wy(r), 0.18);
        s.add(n); nozzles[r] = nm;
      }
      return { mat, nozzles };
    });
    const floor = new THREE.Mesh(new RoundedBoxGeometry(COLS + 2.4, 0.5, 1.3, 3, 0.14), steel);
    floor.position.set(0, -0.82, 0.05);
    s.add(floor);

    // Opstijgende bellen
    const n = 130, p = new Float32Array(n * 3), sd = new Float32Array(n);
    for (let i = 0; i < n; i++) { p.set([rand(-22, 22), rand(0, 34), rand(-13, 1)], i * 3); if (Math.abs(p[i * 3]) < 5.5) p[i * 3 + 2] = rand(-12, -3); sd[i] = Math.random(); }
    const bg2 = new THREE.BufferGeometry();
    bg2.setAttribute('position', new THREE.BufferAttribute(p, 3)); bg2.setAttribute('sd', new THREE.BufferAttribute(sd, 1));
    this.bubbles = new THREE.Points(bg2, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime, uScale: this.particles.mat.uniforms.uScale },
      vertexShader: `attribute float sd;uniform float uTime,uScale;varying float a;void main(){vec3 p=position;p.y=mod(p.y+uTime*(.4+sd),34.)-8.;p.x+=sin(uTime*.7+sd*40.)*.4;
        a=smoothstep(26.,18.,p.y)*(.25+sd*.4);vec4 q=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*q;gl_PointSize=(.1+sd*.32)*uScale/-q.z;}`,
      fragmentShader: `varying float a;void main(){vec2 c=gl_PointCoord-.5;float d=length(c)*2.;if(d>1.)discard;
        float r=smoothstep(.6,.95,d)*smoothstep(1.,.95,d)+smoothstep(.3,0.,length(c-vec2(-.17,-.18)))*.8;gl_FragColor=vec4(vec3(.35,.75,1.)*r*a,1.);}`,
    }));
    this.bubbles.frustumCulled = false;
    s.add(this.bubbles);
  }

  resize(insets = this.insets) {
    this.insets = insets;
    const w = innerWidth, h = innerHeight, { top, bottom, side } = insets;
    this.renderer.setPixelRatio(this.quality);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.quality);
    this.composer.setSize(w, h);
    const cam = this.camera, t = Math.tan((cam.fov * Math.PI) / 360);
    const needH = VIS + 3.7, needW = COLS + 2.4;
    const perPx = Math.max(needH / (h - top - bottom), needW / (w - side * 2));
    this.dist = (perPx * h) / (2 * t);
    this.unit = 1 / perPx;
    cam.aspect = w / h;
    cam.setViewOffset(w, h, 0, (bottom - top) / 2, w, h);
    this.particles.mat.uniforms.uScale.value = (h * this.quality) / (2 * t);
    return { half: (needW / 2) * this.unit, unit: this.unit };
  }

  toScreen(x, y) {
    const v = new THREE.Vector3(wx(x), wy(y), 0.3).project(this.camera);
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
  }

  syncNetworks(game) {
    this.sides.clear();
    const lit = [new Set(), new Set()];
    for (const n of networks(game.board)) {
      for (const c of n.cells) {
        if (n.left || n.right) this.sides.set(c.cell.id, n.left && n.right ? 'B' : n.left ? 'L' : 'R');
        if (c.y >= HIDDEN && c.x === 0 && c.cell.mask & W) lit[0].add(c.y);
        if (c.y >= HIDDEN && c.x === COLS - 1 && c.cell.mask & E) lit[1].add(c.y);
      }
    }
    this.lit = lit;
    this.ghostKey = '';
  }

  handle(e, game) {
    const calm = this.calm ? 0.25 : 1;
    switch (e.type) {
      case 'start': this.clearVisuals(); this.syncNetworks(game); break;
      case 'spawn': case 'hold': this.activePos = null; this.spin = this.flip = 0; this.syncNetworks(game); break;
      case 'rotate': this.spin += (e.dir * Math.PI) / 2; break;
      case 'mirror': this.flip = Math.PI; break;
      case 'drop':
        this.kick = Math.min(0.5, 0.12 + e.dist * 0.025) * calm;
        for (const c of game.piece.cells) this.particles.burst(wx(game.px + c.x), wy(game.py + c.y) - 0.5, new THREE.Color(0.25, 0.4, 0.5), 5, 2.6, 0.1);
        break;
      case 'lock':
        for (const c of e.piece.cells) this.vis.set(c.id, { x: wx(e.px + c.x), y: wy(e.py + c.y), v: 0, glow: new THREE.Color(0.5, 0.55, 0.6), pop: 1 });
        this.syncNetworks(game);
        break;
      case 'flow': case 'flush': case 'bomb': {
        const now = uTime.value;
        for (const c of e.cells) this.clearing.set(c.cell.id, {
          at: now + (e.type === 'bomb' ? 0.08 : 0.16 + Math.min(c.dist, 24) * 0.026),
          color: e.type === 'bomb' || (e.ids && !e.ids.has(c.cell.id)) ? HOT : e.type === 'flow' && e.combo > 1 ? GOLD : COLD,
        });
        this.punch = Math.min(1.6, 0.5 + (e.combo || 1) * 0.2 + e.cells.length * 0.012);
        this.shake = Math.min(0.5, 0.1 + e.cells.length * 0.008) * calm * (e.type === 'flow' ? 1 : 1.5);
        if (e.type === 'bomb') this.particles.burst(wx(e.x), wy(e.y), HOT, 90, 12, 0.22);
        break;
      }
      case 'gravity': this.clearing.clear(); this.syncNetworks(game); break;
      case 'level': this.punch = 1.4; break;
    }
  }

  render(game, dt) {
    uTime.value += dt;
    const T = uTime.value, solid = this.solid, decay = (k) => Math.exp(-k * dt);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    const col = (this.cols ??= COLORS.map((c) => new THREE.Color(c)));
    const goldC = (this.goldC ??= new THREE.Color('#ffce4a')), redC = (this.redC ??= new THREE.Color('#ff3b30'));
    const colorOf = (c) => (c.kind === 'wild' ? goldC : c.kind === 'bomb' ? redC : col[c.color]);
    const special = (c) => (c.kind === 'pipe' ? BLACK : (c.kind === 'bomb' ? HOT : GOLD).clone().multiplyScalar(0.35 + 0.25 * Math.sin(T * 7)));

    // Hulplijn: waar landt het blok, en wat verbindt het daar?
    const pc = game.phase === 'play' ? game.piece : null;
    let gy = 0;
    if (pc) {
      gy = dropY(game.board, pc, game.px, game.py);
      const key = `${pc.id},${game.px},${gy},${pc.cells.map((c) => c.x + c.y * 8 + c.mask * 64).join()}`;
      if (key !== this.ghostKey) {
        this.ghostKey = key;
        const info = { sides: new Map(), win: new Set() };
        if (pc.kind !== 'bomb') for (const n of networks(place(game.board, pc, game.px, gy))) {
          if (!n.left && !n.right) continue;
          for (const c of n.cells) { info.sides.set(c.cell.id, n.left ? 'L' : 'R'); if (n.left && n.right) info.win.add(c.cell.id); }
        }
        this.ghostInfo = info;
      }
    }
    const win = pc && this.ghostInfo?.win;

    // Vaste blokken
    const g = new THREE.Color();
    const alive = new Set();
    let thud = false;
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const cell = game.board[y][x];
      if (!cell) continue;
      alive.add(cell.id);
      let v = this.vis.get(cell.id);
      if (!v) this.vis.set(cell.id, (v = { x: wx(x), y: wy(y), v: 0, glow: new THREE.Color(), pop: 0 }));
      const ty = wy(y);
      if (v.y > ty) {
        v.v += 95 * dt; v.y -= v.v * dt;
        if (v.y <= ty) { v.y = ty; if (v.v > 6) { v.pop = 0.6; thud = true; } v.v = 0; }
      }
      const cl = this.clearing.get(cell.id);
      const side = this.sides.get(cell.id);
      g.copy(side === 'L' ? COLD : side === 'R' ? HOT : side === 'B' ? GOLD : BLACK);
      if (side) g.multiplyScalar(0.8);
      if (win?.has(cell.id)) g.copy(GOLD).multiplyScalar(0.55 + 0.35 * Math.sin(T * 9));
      let s = 1;
      if (cl) {
        const left = cl.at - T;
        if (left <= 0) {
          if (!cl.done) { cl.done = true; this.particles.burst(v.x, v.y, cl.color, 16, 6.5, 0.2); }
          continue;
        }
        if (left < 0.14) { g.copy(WHITE); s = 1 + (0.14 - left) * 1.6; v.glow.lerp(g, 0.5); }
      }
      v.glow.lerp(g, 1 - decay(side ? 9 : 5));
      v.pop *= decay(11);
      sc.set(s + v.pop * 0.12, s - v.pop * 0.16, 1);
      m.compose(p.set(v.x, v.y - v.pop * 0.07, 0), q.identity(), sc);
      const sp = special(cell);
      solid.cell(m, cell, colorOf(cell), cell.kind === 'pipe' ? v.glow : sp.add(v.glow));
    }
    for (const id of this.vis.keys()) if (!alive.has(id)) this.vis.delete(id);
    if (thud) this.kick = Math.max(this.kick, this.calm ? 0.04 : 0.16);

    // Vallend blok, vloeiend geïnterpoleerd
    if (pc) {
      const tx = wx(game.px) + (pc.w - 1) / 2, ty = wy(game.py) - (pc.h - 1) / 2;
      const a = (this.activePos ??= { x: tx, y: ty + 0.6, s: 0.6 });
      a.x += (tx - a.x) * (1 - decay(34)); a.y += (ty - a.y) * (1 - decay(game.soft ? 40 : 24)); a.s += (1 - a.s) * (1 - decay(18));
      this.spin *= decay(20); this.flip *= decay(14);
      if (Math.abs(this.flip) < 0.01) this.flip = 0;
      q.setFromAxisAngle(Z, this.spin).multiply(q2.setFromAxisAngle(Y, this.flip));
      const root = new THREE.Matrix4().compose(p.set(a.x, a.y, 0.12), q, sc.setScalar(a.s));
      const base = new THREE.Color(0.09, 0.1, 0.11);
      for (const c of pc.cells) {
        m.makeTranslation(c.x - (pc.w - 1) / 2, (pc.h - 1) / 2 - c.y, 0).premultiply(root);
        solid.cell(m, c, colorOf(c), special(c).clone().add(base));
        if (gy === game.py) continue;
        const sd = this.ghostInfo.sides.get(c.id);
        g.copy(win.has(c.id) ? GOLD : sd === 'L' ? COLD : sd === 'R' ? HOT : BLACK).multiplyScalar(0.9);
        m.makeTranslation(wx(game.px + c.x), wy(gy + c.y), -0.02);
        this.ghost.cell(m, c, colorOf(c), g);
      }
    }
    solid.flush(); this.ghost.flush();

    this.walls.forEach((w, i) => {
      w.mat.emissiveIntensity = 0.42 + 0.1 * Math.sin(T * 2.3 + i) + this.punch * 0.5;
      for (let r = HIDDEN; r < ROWS; r++) {
        const n = w.nozzles[r], on = this.lit?.[i].has(r) ? 0.9 : 0;
        n.emissiveIntensity += (on - n.emissiveIntensity) * (1 - decay(8));
      }
    });
    this.particles.update(dt);

    this.punch *= decay(3.2); this.shake *= decay(6); this.kick *= decay(12);
    this.bloom.strength = 0.38 + this.punch * 0.22;
    this.bgU.uPulse.value = this.punch;
    const hue = ((game.level - 1) % 10) * 0.055;
    this.bgU.uHue.value += (hue - this.bgU.uHue.value) * (1 - decay(1));

    const c = this.cam, par = this.calm ? 0 : 1;
    c.x += ((this.pointer.x * 1.5 + (pc ? (game.px + pc.w / 2 - COLS / 2) * 0.13 : 0)) * par - c.x) * (1 - decay(4));
    c.y += (this.pointer.y * -0.9 * par - c.y) * (1 - decay(4));
    const my = VIS / 2 + 0.05, sh = this.shake;
    this.camera.position.set(c.x + Math.sin(T * 71) * sh, my + 0.7 + c.y + Math.cos(T * 63) * sh - this.kick, this.dist - this.punch * 0.25);
    this.camera.lookAt(c.x * 0.12, my - this.kick, 0);
    this.camera.updateProjectionMatrix();

    this.adapt(dt);
    this.composer.render();
    return thud;
  }

  /** Verlaagt de resolutie als het toestel niet volgt, zodat het spel vlot blijft. */
  adapt(dt) {
    this.slow = dt > 0.023 ? this.slow + 1 : Math.max(this.slow < 0 ? this.slow + 1 : 0, this.slow - 0.7);
    if (this.slow < 75) return;
    this.slow = -120; // even laten bezinken voor een volgende stap
    if (this.quality > 0.8) { this.quality = Math.max(0.75, this.quality * 0.8); this.resize(); }
    else if (this.bloom.enabled) this.bloom.enabled = false;
  }
}
