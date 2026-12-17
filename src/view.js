// Three.js renderer: draws the simulation each frame and turns sim events into effects.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ARENA_W, ARENA_H, PLANET, TEAM, VIEW } from './config.js';
import { wdx, wdy, rand, clamp, lerp, TAU } from './util.js';
import { buildShip, glowSprite, glowTexture, hdr } from './models.js';
import { makePlanetTextures } from './planet.js';

const TAN_HALF = Math.tan(((VIEW.fov / 2) * Math.PI) / 180);
const tmpC = new THREE.Color();
const SHIP_SCALE = 1.22;
const NO_INSETS = { t: 0, r: 0, b: 0, l: 0 };
const PLANE_Z = 45;

// Squash a sphere along z but keep its true normals, so it shades like a full sphere
// while staying below the gameplay layer.
function flatSphere(r, w, h, k = 0.2) {
  const g = new THREE.SphereGeometry(r, w, h);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * k);
  g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------------------
// Particles: one big additive point cloud, simulated on the CPU.
class Particles {
  constructor(max = 7000) {
    this.max = max;
    this.n = 0;
    const f = () => new Float32Array(max);
    this.px = f();
    this.py = f();
    this.pz = f();
    this.vx = f();
    this.vy = f();
    this.life = f();
    this.maxLife = f();
    this.s0 = f();
    this.s1 = f();
    this.r = f();
    this.g = f();
    this.b = f();
    this.a = f();
    this.drag = f();
    this.geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(max * 3), 3);
    this.aCol = new THREE.BufferAttribute(new Float32Array(max * 3), 3);
    this.aSize = new THREE.BufferAttribute(new Float32Array(max), 1);
    this.aAlpha = new THREE.BufferAttribute(new Float32Array(max), 1);
    for (const a of [this.aPos, this.aCol, this.aSize, this.aAlpha]) a.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.aPos);
    this.geo.setAttribute('aColor', this.aCol);
    this.geo.setAttribute('aSize', this.aSize);
    this.geo.setAttribute('aAlpha', this.aAlpha);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 500 } },
      vertexShader: /* glsl */ `
        attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
        uniform float uScale;
        varying vec3 vColor; varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(1.5, aSize * uScale / -mv.z);
          vColor = aColor; vAlpha = aAlpha;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor; varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = 1.0 - smoothstep(0.0, 1.0, d);
          gl_FragColor = vec4(vColor, vAlpha * a * a);
        }`,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  spawn(x, y, vx, vy, life, s0, s1, r, g, b, a = 1, drag = 0, z = 4) {
    let i = this.n;
    if (i >= this.max) i = Math.floor(Math.random() * this.max);
    else this.n++;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.s0[i] = s0;
    this.s1[i] = s1;
    this.r[i] = r;
    this.g[i] = g;
    this.b[i] = b;
    this.a[i] = a;
    this.drag[i] = drag;
  }

  kill(i) {
    const j = this.n - 1;
    for (const k of ['px', 'py', 'pz', 'vx', 'vy', 'life', 'maxLife', 's0', 's1', 'r', 'g', 'b', 'a', 'drag']) {
      this[k][i] = this[k][j];
    }
    this.n--;
  }

  update(dt, cx, cy) {
    for (let i = 0; i < this.n; ) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.kill(i);
        continue;
      }
      const k = 1 - Math.min(1, this.drag[i] * dt);
      this.vx[i] *= k;
      this.vy[i] *= k;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      i++;
    }
    const P = this.aPos.array;
    const C = this.aCol.array;
    const S = this.aSize.array;
    const A = this.aAlpha.array;
    for (let i = 0; i < this.n; i++) {
      const t = 1 - this.life[i] / this.maxLife[i];
      P[i * 3] = cx + wdx(this.px[i] - cx);
      P[i * 3 + 1] = cy + wdy(this.py[i] - cy);
      P[i * 3 + 2] = this.pz[i];
      C[i * 3] = this.r[i];
      C[i * 3 + 1] = this.g[i];
      C[i * 3 + 2] = this.b[i];
      S[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      A[i] = this.a[i] * (1 - t) * Math.min(1, t * 12 + 0.25);
    }
    for (const a of [this.aPos, this.aCol, this.aSize, this.aAlpha]) {
      a.needsUpdate = true;
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
    }
    this.geo.setDrawRange(0, this.n);
  }

  clear() {
    this.n = 0;
  }
}

// ---------------------------------------------------------------------------
const ringGeo = new THREE.PlaneGeometry(2, 2);
function ringMaterial(color, thick) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color }, uAlpha: { value: 1 }, uThick: { value: thick } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform vec3 uColor; uniform float uAlpha; uniform float uThick;
      void main(){
        float r = length(vUv * 2.0 - 1.0);
        float d = abs(r - (1.0 - uThick));
        float a = smoothstep(uThick, 0.0, d) * step(r, 1.0);
        a += 0.18 * smoothstep(1.0, 0.0, r) * smoothstep(0.0, 1.0, r); // faint fill
        gl_FragColor = vec4(uColor, a * uAlpha);
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
}

const easeOut = (t) => 1 - (1 - t) * (1 - t) * (1 - t);
const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

// ---------------------------------------------------------------------------
export class View {
  constructor(container, audio, { touch = false } = {}) {
    this.audio = audio;
    this.container = container;
    this.touch = touch;
    // touch screens: zoom in a little more and leave room around the ships for thumbs
    this.viewMinH = touch ? 640 : VIEW.minH;
    this.viewMargin = touch ? 520 : VIEW.margin;
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    // adaptive resolution: start sharp, step down if the device can't keep up
    this.maxPR = Math.min(window.devicePixelRatio || 1, 2);
    this.pr = this.maxPR;
    this.perf = { warm: 4, acc: 0, frames: 0 };
    r.setPixelRatio(this.pr);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    container.appendChild(r.domElement);
    this.renderer = r;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x010208);
    const pmrem = new THREE.PMREMGenerator(r);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.32;
    this.scene = scene;
    // gameplay layer floats just above the (flattened) planet so nothing clips into it
    this.world = new THREE.Group();
    this.world.position.z = PLANE_Z;
    scene.add(this.world);

    this.camera = new THREE.PerspectiveCamera(VIEW.fov, 1, 10, 40000);

    const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
    sun.position.set(-1, 0.75, 1.1);
    scene.add(sun);
    scene.add(new THREE.HemisphereLight(0x6f8cff, 0x1a0d22, 0.55));
    this.lights = [];
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffaa66, 0, 1100, 2);
      l.userData = { t: 1, dur: 1, peak: 0, x: 0, y: 0 };
      scene.add(l);
      this.lights.push(l);
    }

    this.composer = new EffectComposer(r);
    this.composer.setPixelRatio(this.pr);
    this.composer.addPass(new RenderPass(scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.95, 0.55, 0.8);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.cam = { x: 0, y: 0, h: 1500, shake: 0, sx: 0, sy: 0 };
    this.time = 0;
    this.recs = new Map();
    this.frame = 0;
    this.fx = [];
    this.timers = [];
    this.particles = new Particles();
    scene.add(this.particles.points);

    // Battle mode: during a fight the nebula, stars and planet fade back so the ships,
    // weapons and effects stand out. main.js sets `quiet`; `calmU` eases 0 → 1 to follow.
    this.quiet = false;
    this.calmT = 0; // linear fade progress, 0..1
    this.calmU = { value: 0 }; // eased value, shared by the background shaders
    this.buildBackground();
    this.buildPlanet();
    this.objCache = {};

    // Screen layout, measured by main.js (all in CSS px):
    this.safe = NO_INSETS; // safe-area insets (notch, home bar)
    this.hudPanels = []; // [x0, y0, x1, y1] rects of the HUD panels at the top
    this.panels = []; // HUD panels plus on-screen touch buttons: ships shouldn't hide under these
    this.hudBottom = 0;
    this.focusSide = null; // single human player: always keep this side's ship on screen
    this.showIndicators = false; // edge arrows pointing at off-screen ships
    this.buildIndicators();

    this.resize();
    window.addEventListener('resize', () => this.resize());
    // iOS can report stale sizes in the resize event right after a rotation, so also
    // watch the container itself and re-check shortly after orientation changes.
    if (window.ResizeObserver) new ResizeObserver(() => this.resize()).observe(container);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => {
      for (const ms of [100, 350, 800]) setTimeout(() => this.resize(), ms);
    });
  }

  setLayout({ safe, hudPanels, panels }) {
    this.safe = safe;
    this.hudPanels = hudPanels;
    this.panels = panels;
    this.hudBottom = hudPanels.reduce((m, p) => Math.max(m, p[3]), 0);
  }

  resize(force = false) {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (!force && this.size && this.size.w === w && this.size.h === h) return;
    this.size = { w, h };
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const pr = this.renderer.getPixelRatio();
    this.particles.mat.uniforms.uScale.value = (h * pr) / (2 * TAN_HALF);
    for (const s of this.starLayers || []) s.material.uniforms.uPR.value = pr;
    this.bloom.resolution.set(w / 2, h / 2);
  }

  // Render-space position of a wrapped world point (closest copy to the camera).
  rx(x) {
    return this.cam.x + wdx(x - this.cam.x);
  }
  ry(y) {
    return this.cam.y + wdy(y - this.cam.y);
  }

  // ---- background ----------------------------------------------------------
  buildBackground() {
    this.starLayers = [];
    // `dim`: how much this layer fades during a battle (the far, dense layers fade most;
    // the near ones stay brighter so you still feel your speed)
    const layer = (count, depth, tile, smin, smax, bright, dim) => {
      const pos = new Float32Array(count * 3);
      const col = new Float32Array(count * 3);
      const size = new Float32Array(count);
      const phase = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        pos[i * 3] = Math.random() * tile;
        pos[i * 3 + 1] = Math.random() * tile;
        const t = Math.random();
        if (t < 0.15) tmpC.setRGB(0.7, 0.8, 1.0);
        else if (t < 0.25) tmpC.setRGB(1.0, 0.85, 0.65);
        else if (t < 0.28) tmpC.setRGB(1.0, 0.6, 0.55);
        else tmpC.setRGB(0.95, 0.95, 1.0);
        let b = bright * (0.35 + Math.random() * 0.65);
        let s = smin + Math.random() * (smax - smin);
        if (Math.random() < 0.02) {
          b *= 2.2;
          s *= 1.8;
        }
        col[i * 3] = tmpC.r * b;
        col[i * 3 + 1] = tmpC.g * b;
        col[i * 3 + 2] = tmpC.b * b;
        size[i] = s;
        phase[i] = Math.random();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
      geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
      geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uCam: { value: new THREE.Vector2() },
          uTile: { value: tile },
          uDepth: { value: depth },
          uTime: { value: 0 },
          uPR: { value: 1 },
          uCalm: this.calmU,
          uDim: { value: dim },
        },
        vertexShader: /* glsl */ `
          attribute vec3 aColor; attribute float aSize; attribute float aPhase;
          uniform vec2 uCam; uniform float uTile; uniform float uDepth; uniform float uTime; uniform float uPR;
          uniform float uCalm; uniform float uDim;
          varying vec3 vColor;
          void main() {
            vec2 rel = mod(position.xy - uCam + uTile * 0.5, uTile) - uTile * 0.5;
            vec4 mv = modelViewMatrix * vec4(uCam + rel, -uDepth, 1.0);
            gl_Position = projectionMatrix * mv;
            float tw = 0.78 + 0.22 * sin(uTime * (0.8 + aPhase * 2.5) + aPhase * 50.0);
            tw = mix(tw, 0.9, uCalm * 0.7); // calmer twinkle in battle
            vec3 c = aColor * tw;
            vec3 grey = vec3(dot(c, vec3(0.3, 0.55, 0.15))) * vec3(0.92, 0.97, 1.08);
            vColor = mix(c, grey, uCalm * 0.65) * (1.0 - uCalm * uDim);
            gl_PointSize = aSize * uPR;
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vColor;
          void main() {
            float d = length(gl_PointCoord - 0.5) * 2.0;
            float a = 1.0 - smoothstep(0.0, 1.0, d);
            gl_FragColor = vec4(vColor * a * a, 1.0);
          }`,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      });
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      pts.renderOrder = -5;
      this.scene.add(pts);
      this.starLayers.push(pts);
    };
    layer(4200, 6500, 17000, 1.2, 2.4, 0.9, 0.6);
    layer(2200, 2600, 10000, 1.6, 3.0, 1.1, 0.45);
    layer(700, 900, 7000, 2.2, 3.6, 1.3, 0.3);

    // nebula: procedural fbm on a far plane that follows the camera
    const neb = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uCalm: this.calmU },
      defines: { NEB_OCT: this.touch ? 4 : 5 },
      vertexShader: /* glsl */ `
        varying vec2 vW;
        void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xy; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        varying vec2 vW; uniform float uTime; uniform float uCalm;
        float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float noise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p);
          float a = hash(i), b = hash(i + vec2(1.,0.)), c = hash(i + vec2(0.,1.)), d = hash(i + vec2(1.,1.));
          vec2 u = f*f*(3.0-2.0*f);
          return mix(a,b,u.x) + (c-a)*u.y*(1.0-u.x) + (d-b)*u.x*u.y; }
        float fbm(vec2 p){ float v = 0.0; float a = 0.5; mat2 m = mat2(1.6,1.2,-1.2,1.6);
          for(int i=0;i<NEB_OCT;i++){ v += a*noise(p); p = m*p; a *= 0.5; } return v; }
        void main(){
          vec2 p = vW * 0.00016;
          float warp = fbm(p * 0.8 + 3.1);
          float n = fbm(p + warp * 1.6 + uTime * 0.002);
          float n2 = fbm(p * 1.6 - 7.3 + warp);
          float lanes = smoothstep(0.25, 0.75, fbm(p * 3.2 + 11.0));
          vec3 purple = vec3(0.16, 0.04, 0.26);
          vec3 teal = vec3(0.02, 0.13, 0.22);
          vec3 rose = vec3(0.30, 0.06, 0.12);
          float m1 = smoothstep(0.42, 0.82, n);
          float m2 = smoothstep(0.48, 0.88, n2);
          vec3 col = purple * m1 + teal * m2 * 1.2 + rose * m1 * m2 * 1.6;
          col *= 0.55 + 0.6 * lanes;
          // battle: the clouds drain to faint slate-blue wisps so ships and shots stand out
          vec3 slate = vec3(dot(col, vec3(0.299, 0.587, 0.114))) * vec3(0.72, 0.88, 1.3);
          col = mix(col, slate, uCalm * 0.8) * (1.0 - uCalm * 0.7);
          col += vec3(0.006, 0.008, 0.02);
          gl_FragColor = vec4(col, 1.0);
        }`,
      depthWrite: false,
    });
    this.nebula = new THREE.Mesh(new THREE.PlaneGeometry(36000, 36000), neb);
    this.nebula.renderOrder = -10;
    this.nebula.frustumCulled = false;
    this.scene.add(this.nebula);
  }

  buildPlanet() {
    const { map, clouds } = makePlanetTextures();
    const g = new THREE.Group();
    const tilt = new THREE.Group();
    g.add(tilt);
    map.wrapS = THREE.RepeatWrapping;
    clouds.wrapS = THREE.RepeatWrapping;
    const surf = new THREE.Mesh(
      flatSphere(PLANET.radius, 72, 48),
      new THREE.MeshStandardMaterial({ map, color: 0xb4b4b4, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.12 }),
    );
    tilt.add(surf);
    const cl = new THREE.Mesh(
      flatSphere(PLANET.radius * 1.018, 72, 48),
      new THREE.MeshStandardMaterial({ map: clouds, color: 0xa8acb4, transparent: true, depthWrite: false, roughness: 1, envMapIntensity: 0.1, opacity: 0.8 }),
    );
    // in battle the planet keeps its shape and shading but loses some colour
    const mute = (shader) => {
      shader.uniforms.uCalm = this.calmU;
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', 'uniform float uCalm;\nvoid main() {')
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114))), uCalm * 0.45) * (1.0 - uCalm * 0.18);`,
        );
    };
    surf.material.onBeforeCompile = mute;
    cl.material.onBeforeCompile = mute;
    tilt.add(cl);
    const atmo = new THREE.Mesh(
      flatSphere(PLANET.radius * 1.16, 64, 32),
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: hdr(0x5fb4ff, 0.75) }, uCalm: this.calmU },
        vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vV;
          void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: /* glsl */ `varying vec3 vN; varying vec3 vV; uniform vec3 uColor; uniform float uCalm;
          void main(){ float f = 1.0 - abs(dot(vN, vV)); float a = pow(f, 2.2) * smoothstep(1.0, 0.82, f) * 1.4;
            gl_FragColor = vec4(uColor, a * (1.0 - uCalm * 0.5)); }`,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
      }),
    );
    g.add(atmo);
    const rim = new THREE.Mesh(
      flatSphere(PLANET.radius * 1.002, 64, 32),
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: hdr(0x7cc6ff, 0.6) } },
        vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vV;
          void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: /* glsl */ `varying vec3 vN; varying vec3 vV; uniform vec3 uColor;
          void main(){ float f = 1.0 - max(dot(vN, vV), 0.0); gl_FragColor = vec4(uColor, pow(f, 3.0)); }`,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    g.add(rim);
    this.planet = { group: g, surf, clouds: cl, map, cloudMap: clouds };
    this.scene.add(g);
  }

  // ---- camera --------------------------------------------------------------
  updateCamera(dt, sim, snap = false) {
    const ships = sim ? sim.ships.filter((s) => s && !s.dead) : [];
    const aspect = this.camera.aspect;
    // On touch screens, fit the ships into the part of the screen clear of the notch and
    // home bar.
    const safe = this.touch ? this.safe : NO_INSETS;
    const fy = clamp(1 - (safe.t + safe.b) / this.size.h, 0.6, 1);
    const fx = clamp(1 - (safe.l + safe.r) / this.size.w, 0.6, 1);
    let cx = this.cam.x;
    let cy = this.cam.y;
    let needH = this.cam.h;
    if (ships.length === 2) {
      const [a, b] = ships;
      const dx = wdx(b.x - a.x);
      const dy = wdy(b.y - a.y);
      cx = a.x + dx / 2;
      cy = a.y + dy / 2;
      needH = Math.max((Math.abs(dy) + this.viewMargin) / fy, (Math.abs(dx) + this.viewMargin) / (aspect * fx));
    } else if (ships.length === 1) {
      cx = ships[0].x;
      cy = ships[0].y;
      needH = 1150;
    }
    // VIEW.maxH limits the zoom on the short screen side; portrait screens may zoom out
    // further vertically so both ships (which spawn side by side) still fit across.
    const maxH = Math.min(aspect >= 1 ? VIEW.maxH : ARENA_H * 0.98, ARENA_H * 0.98, (ARENA_W * 0.98) / aspect);
    needH = clamp(needH * 1.08, this.viewMinH, maxH);
    // When the ships are too far apart to both fit, keep the player's own ship in view
    // (the other one gets an edge arrow).
    const fs = this.focusSide !== null && ships.length === 2 ? sim.ships[this.focusSide] : null;
    const focus = fs && !fs.dead ? fs : null;
    const frame = (H) => (focus ? this.keepInView(focus, cx, cy, snap ? H : Math.min(H, this.cam.h)) : [cx, cy]);
    let [tx, ty] = frame(needH);
    // Small screens: zoom out (up to the limit) rather than leave a ship under a HUD
    // panel or a touch button.
    if (this.touch && this.panels.length) {
      for (let i = 0; i < 12 && needH < maxH && this.covered(ships, tx, ty, needH); i++) {
        needH = Math.min(maxH, needH * 1.06);
        [tx, ty] = frame(needH);
      }
    }
    const k = snap ? 1 : 1 - Math.exp(-7 * dt);
    this.cam.x += wdx(tx - this.cam.x) * k;
    this.cam.y += wdy(ty - this.cam.y) * k;
    const kz = snap ? 1 : 1 - Math.exp(-(needH > this.cam.h ? 6 : 2.2) * dt);
    this.cam.h += (needH - this.cam.h) * kz;
    this.cam.shake *= Math.exp(-7 * dt);
    const sh = this.cam.shake;
    this.cam.sx = (Math.random() * 2 - 1) * sh;
    this.cam.sy = (Math.random() * 2 - 1) * sh;
    const height = this.cam.h / 2 / TAN_HALF;
    const [ox, oy] = this.camOffset(this.cam.h);
    this.camera.position.set(this.cam.x + this.cam.sx + ox, this.cam.y + this.cam.sy + oy, PLANE_Z + height);
  }

  // Camera position relative to the framing centre for a view of height H: nudged so the
  // centre sits a little low (clear of the HUD panels at the top) and away from the
  // notch / home bar on phones.
  camOffset(H) {
    const { w, h } = this.size;
    if (!this.touch) return [0, H * 0.05];
    const s = this.safe;
    const bias = h < 540 ? 0.05 : 0.03;
    return [(-(s.l - s.r) / 2 / w) * H * this.camera.aspect, (bias + (s.t - s.b) / 2 / h) * H];
  }

  // Screen position (px) of a world point, for a camera at (camX, camY) showing height H.
  toScreen(x, y, camX, camY, H) {
    const { w, h } = this.size;
    return [w / 2 + (wdx(x - camX) / (H * this.camera.aspect)) * w, h / 2 - (wdy(y - camY) / H) * h];
  }

  // Shift the framing centre (cx, cy) so ship s lands inside the clear part of the screen:
  // below the HUD panels and clear of the notch / home bar.
  keepInView(s, cx, cy, H) {
    const { w, h } = this.size;
    const W = H * this.camera.aspect;
    const [ox, oy] = this.camOffset(H);
    const [px, py] = this.toScreen(s.x, s.y, cx + ox, cy + oy, H);
    const pad = ((s.radius * SHIP_SCALE + 60) / H) * h;
    const x0 = this.safe.l + pad;
    const x1 = w - this.safe.r - pad;
    const y0 = Math.max(this.safe.t, this.hudBottom) + pad;
    const y1 = h - this.safe.b - pad;
    if (x1 > x0) {
      if (px < x0) cx -= ((x0 - px) / w) * W;
      else if (px > x1) cx += ((px - x1) / w) * W;
    }
    if (y1 > y0) {
      if (py < y0) cy += ((y0 - py) / h) * H;
      else if (py > y1) cy -= ((py - y1) / h) * H;
    }
    return [cx, cy];
  }

  // Would any ship sit under a HUD panel or touch button with this framing?
  covered(ships, cx, cy, H) {
    const [ox, oy] = this.camOffset(H);
    for (const s of ships) {
      const [px, py] = this.toScreen(s.x, s.y, cx + ox, cy + oy, H);
      const r = ((s.radius * SHIP_SCALE + 25) / H) * this.size.h;
      for (const [x0, y0, x1, y1] of this.panels) {
        if (px + r > x0 && px - r < x1 && py + r > y0 && py - r < y1) return true;
      }
    }
    return false;
  }

  // ---- off-screen arrows -----------------------------------------------------
  buildIndicators() {
    this.ind = [0, 1].map((side) => {
      const el = document.createElement('div');
      el.className = `offi s${side}`;
      el.innerHTML = '<i></i>';
      this.container.appendChild(el);
      return el;
    });
  }

  // An arrow at the screen edge, pointing at each ship that is off screen or hidden
  // under a HUD panel or touch button.
  updateIndicators(sim) {
    const { w, h } = this.size;
    const H = this.cam.h;
    const sf = this.safe;
    const m = 24;
    for (let side = 0; side < 2; side++) {
      const el = this.ind[side];
      const s = this.showIndicators && sim ? sim.ships[side] : null;
      let on = false;
      if (s && !s.dead) {
        const [px, py] = this.toScreen(s.x, s.y, this.camera.position.x, this.camera.position.y, H);
        const r = ((s.radius * SHIP_SCALE) / H) * h * 0.4;
        const off = px < sf.l - r || px > w - sf.r + r || py < sf.t - r || py > h - sf.b + r;
        const under = this.panels.some(([x0, y0, x1, y1]) => px > x0 && px < x1 && py > y0 && py < y1);
        if (off || under) {
          on = true;
          const ix = clamp(px, sf.l + m, w - sf.r - m);
          let iy = clamp(py, sf.t + m, h - sf.b - m);
          // keep the arrow itself out from under the HUD panels and buttons
          for (const [x0, y0, x1, y1] of this.panels) {
            if (ix > x0 - m && ix < x1 + m && iy > y0 - m && iy < y1 + m) iy = (y0 + y1) / 2 < h / 2 ? y1 + m : y0 - m;
          }
          const ang = Math.atan2(py - iy, px - ix);
          el.style.transform = `translate(${ix.toFixed(1)}px, ${iy.toFixed(1)}px) rotate(${ang.toFixed(3)}rad)`;
        }
      }
      if (el.on !== on) {
        el.on = on;
        el.classList.toggle('on', on);
      }
    }
  }

  shake(amount) {
    this.cam.shake = Math.min(42, this.cam.shake + amount);
  }

  // stereo pan for a world x position
  pan(x) {
    const vw = this.cam.h * this.camera.aspect;
    return clamp((wdx(x - this.cam.x) / (vw / 2)) * 0.75, -1, 1);
  }

  // ---- entity meshes ---------------------------------------------------------
  shipRec(s) {
    let rec = this.recs.get(s);
    if (!rec) {
      const obj = buildShip(s.def.id, TEAM[s.side].color);
      const ring = new THREE.Mesh(ringGeo, ringMaterial(hdr(TEAM[s.side].color, 0.9), 0.06));
      ring.position.z = -12;
      const rs = (s.radius * 1.7) / SHIP_SCALE;
      ring.scale.set(rs, rs, 1);
      ring.material.uniforms.uAlpha.value = 0.4;
      obj.root.add(ring);
      this.world.add(obj.root);
      rec = { kind: 'ship', obj, ring, age: 0, bank: 0, thrust: 0, flash: 0, phaseK: 0, transparent: false };
      this.recs.set(s, rec);
    }
    return rec;
  }

  syncShip(s, dt) {
    const rec = this.shipRec(s);
    rec.seen = this.frame;
    rec.age += dt;
    const { obj } = rec;
    obj.root.position.set(this.rx(s.x), this.ry(s.y), 0);
    obj.root.rotation.z = s.angle;
    rec.bank = lerp(rec.bank, s.turning * 0.5, 1 - Math.exp(-7 * dt));
    obj.body.rotation.x = -rec.bank;
    const sc = easeOutBack(Math.min(1, rec.age / 0.5)) * SHIP_SCALE;
    obj.root.scale.setScalar(Math.max(0.01, sc));

    rec.thrust = lerp(rec.thrust, s.thrusting && s.disabled <= 0 ? 1 : 0, 1 - Math.exp(-14 * dt));
    for (const f of obj.flames) {
      const l = f.userData.len * rec.thrust * (0.8 + Math.random() * 0.4);
      f.scale.x = Math.max(0.001, l);
      f.visible = rec.thrust > 0.03;
      const c = f.userData.core;
      c.scale.x = Math.max(0.001, c.userData.len * rec.thrust * (0.7 + Math.random() * 0.5));
      c.visible = f.visible;
    }
    for (const gl of obj.engineGlows) {
      const base = gl.userData.base || (gl.userData.base = gl.scale.x);
      const k = 0.55 + 0.8 * rec.thrust;
      gl.scale.set(base * k, base * k, 1);
    }

    // hit flash
    rec.flash = Math.max(0, rec.flash - dt * 6);
    const fl = rec.flash;
    obj.m.hull.emissive.setRGB(fl * 1.2, fl * 0.9, fl * 0.8);
    obj.m.panel.emissive.setRGB(fl * 0.8, fl * 0.6, fl * 0.5);

    // phase shimmer
    rec.phaseK = lerp(rec.phaseK, s.phased ? 1 : 0, 1 - Math.exp(-10 * dt));
    const transparent = rec.phaseK > 0.02;
    if (transparent !== rec.transparent) {
      rec.transparent = transparent;
      for (const m of obj.materials) {
        m.transparent = transparent || m.blending === THREE.AdditiveBlending;
        m.depthWrite = !transparent;
        m.needsUpdate = true;
      }
    }
    if (transparent) {
      const o = 1 - 0.78 * rec.phaseK + Math.sin(this.time * 30) * 0.05 * rec.phaseK;
      for (const m of obj.materials) m.opacity = o;
      if (Math.random() < 0.6) {
        const a = rand(0, TAU);
        const rr = rand(0.3, 1.2) * s.radius;
        this.particles.spawn(s.x + Math.cos(a) * rr, s.y + Math.sin(a) * rr, -s.vx * 0.1, -s.vy * 0.1, 0.5, 10, 26, 0.5, 0.2, 1.4, 0.7, 2);
      }
    }
    rec.ring.material.uniforms.uAlpha.value = (0.32 + 0.1 * Math.sin(this.time * 3)) * (1 - rec.phaseK * 0.7);

    // engine exhaust particles
    if (rec.thrust > 0.3) {
      const c = Math.cos(s.angle);
      const n = Math.sin(s.angle);
      const tc = tmpC.set(TEAM[s.side].color);
      for (const e of obj.engines) {
        const wx = s.x + c * e.x - n * e.y;
        const wy = s.y + n * e.x + c * e.y;
        const sp = rand(140, 260);
        const j = rand(-0.25, 0.25);
        this.particles.spawn(
          wx,
          wy,
          s.vx * 0.3 - Math.cos(s.angle + j) * sp,
          s.vy * 0.3 - Math.sin(s.angle + j) * sp,
          rand(0.25, 0.45),
          e.r * 2.2,
          e.r * 4.5,
          tc.r * 1.6 + 0.3,
          tc.g * 1.6 + 0.3,
          tc.b * 1.6 + 0.3,
          0.55,
          1.5,
          0,
        );
      }
    }

    // EMP'd: crackling sparks
    if (s.disabled > 0 && Math.random() < 0.7) {
      const a = rand(0, TAU);
      const rr = s.radius * rand(0.6, 1.3);
      this.particles.spawn(s.x + Math.cos(a) * rr, s.y + Math.sin(a) * rr, rand(-80, 80), rand(-80, 80), 0.18, 8, 2, 1.2, 1.8, 3, 1, 0, 14);
      if (Math.random() < 0.15) this.arcFx(s.x, s.y, Math.cos(a) * rr * 1.6, Math.sin(a) * rr * 1.6, 0x9fdcff, 0.1, 0.5);
    }

    // per-ship flourishes
    const ex = obj.extra;
    if (ex.core) {
      const p = 1 + 0.12 * Math.sin(this.time * 9) + (s.fireCd > 0 ? 0.15 : 0);
      ex.core.scale.setScalar(p);
      ex.coreGlow.material.opacity = 0.6 + 0.4 * (s.energy / s.def.energy);
      ex.rings[0].rotation.x += dt * 2.2;
      ex.rings[1].rotation.y += dt * 1.6;
    }
    if (ex.muzzle) {
      const ready = s.fireCd <= 0 && s.energy >= s.def.primary.cost ? 1 : 0.35;
      const k = ready * (0.85 + 0.15 * Math.sin(this.time * 6)) * 22;
      ex.muzzle.scale.set(k, k, 1);
    }
  }

  objCacheGet(key, make) {
    if (!this.objCache[key]) this.objCache[key] = make();
    return this.objCache[key];
  }

  makeObjMesh(o) {
    const team = TEAM[o.side].color;
    const key = (k) => `${k}:${o.side}`;
    const basic = (k, c) =>
      this.objCacheGet(key(k), () => new THREE.MeshBasicMaterial({ color: c }));
    const g = new THREE.Group();
    switch (o.kind) {
      case 'bolt': {
        const geo = this.objCacheGet('boltGeo', () => new THREE.CapsuleGeometry(2.4, 20, 4, 8).rotateZ(Math.PI / 2));
        g.add(new THREE.Mesh(geo, basic('bolt', hdr(team, 5))));
        break;
      }
      case 'droneShot': {
        const geo = this.objCacheGet('dshotGeo', () => new THREE.CapsuleGeometry(2, 12, 4, 6).rotateZ(Math.PI / 2));
        g.add(new THREE.Mesh(geo, basic('dshot', hdr(team, 4))));
        break;
      }
      case 'pellet': {
        const geo = this.objCacheGet('pelletGeo', () => new THREE.SphereGeometry(4.2, 8, 6));
        g.add(new THREE.Mesh(geo, basic('pellet', hdr(tmpC.set(team).lerp(new THREE.Color(1, 1, 1), 0.4), 5))));
        break;
      }
      case 'shard': {
        const geo = this.objCacheGet('shardGeo', () => new THREE.TetrahedronGeometry(6.5).scale(1.6, 0.8, 0.8));
        g.add(new THREE.Mesh(geo, basic('shard', hdr(tmpC.set(team).lerp(new THREE.Color(1, 0.9, 0.6), 0.5), 4.5))));
        break;
      }
      case 'orb': {
        const core = new THREE.Mesh(
          this.objCacheGet('orbCore', () => new THREE.IcosahedronGeometry(11, 2)),
          basic('orbCore', hdr(tmpC.set(team).lerp(new THREE.Color(1, 1, 1), 0.65), 6)),
        );
        const shell = new THREE.Mesh(
          this.objCacheGet('orbShell', () => new THREE.IcosahedronGeometry(17, 1)),
          this.objCacheGet(key('orbShell'), () =>
            new THREE.MeshBasicMaterial({
              color: hdr(team, 1.6),
              transparent: true,
              opacity: 0.45,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
              wireframe: true,
            }),
          ),
        );
        g.add(core, shell, glowSprite(team, 110, 1.4));
        g.userData.spin = shell;
        break;
      }
      case 'missile': {
        const body = this.objCacheGet('missileBody', () =>
          new THREE.CylinderGeometry(2.6, 2.6, 16, 8).rotateZ(Math.PI / 2),
        );
        const mat = this.objCacheGet('missileMat', () =>
          new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.6, roughness: 0.35 }),
        );
        g.add(new THREE.Mesh(body, mat));
        const nose = this.objCacheGet('missileNose', () => new THREE.ConeGeometry(2.6, 6, 8).rotateZ(-Math.PI / 2));
        const nm = new THREE.Mesh(nose, basic('missileNose', hdr(team, 2.5)));
        nm.position.x = 11;
        g.add(nm);
        const fin = this.objCacheGet('missileFin', () => new THREE.BoxGeometry(5, 10, 0.8));
        const fm = new THREE.Mesh(fin, mat);
        fm.position.x = -6;
        g.add(fm);
        const gl = glowSprite(0xffb070, 34, 1.8);
        gl.position.x = -11;
        g.add(gl);
        break;
      }
      case 'mine': {
        const body = new THREE.Mesh(
          this.objCacheGet('mineGeo', () => new THREE.IcosahedronGeometry(8.5, 0)),
          this.objCacheGet('mineMat', () =>
            new THREE.MeshStandardMaterial({ color: 0x3a4434, metalness: 0.7, roughness: 0.4, flatShading: true }),
          ),
        );
        g.add(body);
        const spikeGeo = this.objCacheGet('spikeGeo', () => new THREE.ConeGeometry(1.6, 7, 5));
        const spikeMat = this.objCacheGet('mineMat', () => null);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          const sp = new THREE.Mesh(spikeGeo, spikeMat);
          sp.position.set(Math.cos(a) * 9, Math.sin(a) * 9, 0);
          sp.rotation.z = a - Math.PI / 2;
          g.add(sp);
        }
        const light = new THREE.Mesh(
          this.objCacheGet('mineLight', () => new THREE.SphereGeometry(3.4, 8, 6)),
          new THREE.MeshBasicMaterial({ color: hdr(team, 4) }),
        );
        light.position.z = 7;
        g.add(light);
        const gl = glowSprite(team, 40, 1.2);
        gl.position.z = 8;
        g.add(gl);
        g.userData.light = light;
        g.userData.glow = gl;
        break;
      }
      case 'drone': {
        const body = new THREE.Mesh(
          this.objCacheGet('droneGeo', () => new THREE.OctahedronGeometry(9, 0).scale(1.5, 1, 0.55)),
          this.objCacheGet('droneMat', () =>
            new THREE.MeshStandardMaterial({ color: 0x8a93a3, metalness: 0.7, roughness: 0.35, flatShading: true }),
          ),
        );
        g.add(body);
        const eye = new THREE.Mesh(
          this.objCacheGet('droneEye', () => new THREE.SphereGeometry(3, 8, 6)),
          basic('droneEye', hdr(team, 4)),
        );
        eye.position.set(6, 0, 3);
        g.add(eye);
        const gl = glowSprite(team, 30, 1);
        gl.position.x = -10;
        g.add(gl);
        break;
      }
      case 'singularity': {
        const hole = new THREE.Mesh(new THREE.SphereGeometry(22, 24, 16), new THREE.MeshBasicMaterial({ color: 0x000000 }));
        hole.position.z = 2;
        const disk = new THREE.Mesh(
          new THREE.RingGeometry(20, 110, 64, 1),
          new THREE.ShaderMaterial({
            uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 }, uColor: { value: hdr(0xb05cff, 2.2) } },
            vertexShader: /* glsl */ `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
            fragmentShader: /* glsl */ `
              varying vec2 vP; uniform float uTime; uniform float uAlpha; uniform vec3 uColor;
              void main(){
                float r = length(vP); float a = atan(vP.y, vP.x);
                float t = (r - 20.0) / 90.0;
                float swirl = sin(a * 3.0 + r * 0.09 - uTime * 7.0) * 0.5 + 0.5;
                float swirl2 = sin(a * 7.0 - r * 0.05 - uTime * 11.0) * 0.5 + 0.5;
                float inner = smoothstep(0.0, 0.08, t) * pow(1.0 - t, 2.2);
                vec3 col = mix(uColor, vec3(2.5, 1.8, 3.0), pow(1.0 - t, 6.0));
                float k = inner * (0.45 + 0.55 * swirl * (0.6 + 0.4 * swirl2));
                gl_FragColor = vec4(col, k * uAlpha);
              }`,
            blending: THREE.AdditiveBlending,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        );
        const halo = glowSprite(0x7b3cff, 380, 0.7);
        halo.position.z = -4;
        g.add(halo, disk, hole);
        g.userData.disk = disk;
        g.userData.halo = halo;
        break;
      }
      default: {
        g.add(new THREE.Mesh(new THREE.SphereGeometry(4, 6, 4), basic('def', hdr(team, 3))));
      }
    }
    return g;
  }

  syncObj(o, dt) {
    let rec = this.recs.get(o);
    if (!rec) {
      const g = this.makeObjMesh(o);
      this.world.add(g);
      rec = { kind: 'obj', g, age: 0 };
      this.recs.set(o, rec);
    }
    rec.seen = this.frame;
    rec.age += dt;
    const g = rec.g;
    const x = this.rx(o.x);
    const y = this.ry(o.y);
    g.position.set(x, y, 2);
    g.rotation.z = o.angle;
    const team = TEAM[o.side].color;
    const P = this.particles;
    switch (o.kind) {
      case 'orb': {
        g.userData.spin.rotation.x += dt * 3;
        g.userData.spin.rotation.y += dt * 2;
        const s = 1 + 0.12 * Math.sin(this.time * 25);
        g.scale.setScalar(s);
        tmpC.set(team);
        P.spawn(o.x + rand(-6, 6), o.y + rand(-6, 6), o.vx * 0.15, o.vy * 0.15, 0.35, 26, 6, tmpC.r * 2, tmpC.g * 2, tmpC.b * 2, 0.5, 1, 0);
        break;
      }
      case 'missile': {
        const c = Math.cos(o.angle);
        const n = Math.sin(o.angle);
        P.spawn(o.x - c * 12, o.y - n * 12, -c * 60 + rand(-15, 15), -n * 60 + rand(-15, 15), 0.7, 7, 20, 0.22, 0.22, 0.25, 0.6, 1.2, 0);
        P.spawn(o.x - c * 11, o.y - n * 11, -c * 220, -n * 220, 0.08, 9, 3, 3, 1.6, 0.6, 1, 0, 3);
        break;
      }
      case 'bolt':
      case 'droneShot': {
        if (Math.random() < 0.5) {
          tmpC.set(team);
          P.spawn(o.x, o.y, o.vx * 0.05, o.vy * 0.05, 0.12, 6, 2, tmpC.r * 2, tmpC.g * 2, tmpC.b * 2, 0.5, 0, 0);
        }
        break;
      }
      case 'shard':
        g.scale.setScalar(1 - (o.age / o.life) * 0.5);
        break;
      case 'mine': {
        const rate = o.chasing ? 14 : o.armed ? 4 : 1.5;
        const on = Math.sin(rec.age * rate * TAU * 0.5) > 0;
        g.userData.light.visible = on;
        g.userData.glow.visible = on;
        g.rotation.x = Math.sin(rec.age * 1.3) * 0.4;
        if (o.chasing && Math.random() < 0.5) {
          tmpC.set(team);
          P.spawn(o.x, o.y, -o.vx * 0.2, -o.vy * 0.2, 0.25, 10, 3, tmpC.r * 2, tmpC.g * 2, tmpC.b * 2, 0.6, 0, 0);
        }
        break;
      }
      case 'drone': {
        g.rotation.x = Math.sin(rec.age * 5) * 0.5;
        if (Math.random() < 0.5) {
          tmpC.set(team);
          P.spawn(o.x, o.y, -o.vx * 0.2, -o.vy * 0.2, 0.2, 6, 2, tmpC.r * 2, tmpC.g * 2, tmpC.b * 2, 0.6, 0, 0);
        }
        break;
      }
      case 'singularity': {
        const life = 1 - o.age / o.life;
        const appear = Math.min(1, o.age / 0.35);
        const fade = Math.min(1, (o.life - o.age) / 0.4);
        const k = appear * fade;
        g.scale.setScalar(0.3 + 0.7 * k);
        g.userData.disk.material.uniforms.uTime.value = this.time;
        g.userData.disk.material.uniforms.uAlpha.value = k;
        g.userData.disk.rotation.z = 0;
        g.rotation.z = 0;
        g.userData.halo.material.opacity = k * 0.8;
        for (let i = 0; i < 4 * k; i++) {
          const a = rand(0, TAU);
          const r = rand(140, 360);
          const t = 0.6;
          const tang = a + Math.PI / 2;
          P.spawn(
            o.x + Math.cos(a) * r,
            o.y + Math.sin(a) * r,
            (-Math.cos(a) * r) / t + Math.cos(tang) * 140 + o.vx,
            (-Math.sin(a) * r) / t + Math.sin(tang) * 140 + o.vy,
            t,
            7,
            3,
            0.9,
            0.45,
            2.2,
            0.8,
            0,
            0,
          );
        }
        void life;
        break;
      }
    }
  }

  asteroidGeo(seed) {
    const key = 'ast' + Math.floor(seed * 6);
    return this.objCacheGet(key, () => {
      const geo = new THREE.IcosahedronGeometry(1, 1);
      const p = geo.attributes.position;
      const s = Math.floor(seed * 6) * 7.31;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const y = p.getY(i);
        const z = p.getZ(i);
        const n = 0.78 + 0.22 * Math.sin(x * 3.1 + s) * Math.cos(y * 2.7 + s * 1.3) + 0.12 * Math.sin(z * 5 + s);
        p.setXYZ(i, x * n, y * n * 0.9, z * n * 0.85);
      }
      geo.computeVertexNormals();
      return geo;
    });
  }

  syncAsteroid(a) {
    let rec = this.recs.get(a);
    if (!rec) {
      const mat = this.objCacheGet('rockMat', () =>
        new THREE.MeshStandardMaterial({ color: 0x7d7166, roughness: 0.95, metalness: 0.05, flatShading: true }),
      );
      const m = new THREE.Mesh(this.asteroidGeo(a.seed), mat);
      m.scale.setScalar(a.radius * 1.1);
      this.world.add(m);
      rec = { kind: 'ast', g: m, age: 0 };
      this.recs.set(a, rec);
    }
    rec.seen = this.frame;
    rec.g.position.set(this.rx(a.x), this.ry(a.y), 0);
    rec.g.rotation.set(a.angle * 0.7, a.angle * 0.45, a.angle);
  }

  disposeRec(rec) {
    const root = rec.kind === 'ship' ? rec.obj.root : rec.g;
    this.world.remove(root);
    if (rec.kind === 'ship') {
      root.traverse((n) => {
        if (n.geometry && n.geometry !== ringGeo) n.geometry.dispose();
      });
      for (const m of rec.obj.materials) m.dispose();
    }
  }

  // ---- effects ---------------------------------------------------------------
  addRing(x, y, r0, r1, dur, color, thick = 0.08, alpha = 1, z = 6) {
    const mesh = new THREE.Mesh(ringGeo, ringMaterial(color, thick));
    mesh.position.z = z;
    mesh.renderOrder = 6;
    this.world.add(mesh);
    this.fx.push({
      mesh,
      t: 0,
      update: (f, dt) => {
        f.t += dt / dur;
        const r = lerp(r0, r1, easeOut(Math.min(1, f.t)));
        mesh.scale.set(r, r, 1);
        mesh.position.x = this.rx(x);
        mesh.position.y = this.ry(y);
        mesh.material.uniforms.uAlpha.value = alpha * (1 - f.t);
        return f.t < 1;
      },
      dispose: () => mesh.material.dispose(),
    });
  }

  addFlash(x, y, size, dur, color, intensity = 2, z = 10) {
    const s = glowSprite(color, size, intensity);
    s.position.z = z;
    s.renderOrder = 7;
    this.world.add(s);
    this.fx.push({
      mesh: s,
      t: 0,
      update: (f, dt) => {
        f.t += dt / dur;
        const k = 1 - f.t;
        const sc = size * (0.6 + 0.6 * f.t);
        s.scale.set(sc, sc, 1);
        s.material.opacity = k * k;
        s.position.x = this.rx(x);
        s.position.y = this.ry(y);
        return f.t < 1;
      },
      dispose: () => s.material.dispose(),
    });
  }

  addLight(x, y, color, peak, dur) {
    const l = this.lights.reduce((a, b) => (a.userData.t >= b.userData.t ? a : b));
    l.color.set(color);
    Object.assign(l.userData, { t: 0, dur, peak, x, y });
  }

  // jagged lightning ribbon from (x,y) by (dx,dy)
  arcFx(x, y, dx, dy, color, dur = 0.14, width = 1) {
    const len = Math.hypot(dx, dy);
    const segs = Math.max(4, Math.min(14, Math.floor(len / 26)));
    const geoOuter = new THREE.BufferGeometry();
    const geoInner = new THREE.BufferGeometry();
    const nVerts = (segs + 1) * 2;
    const posO = new Float32Array(nVerts * 3);
    const posI = new Float32Array(nVerts * 3);
    const idx = [];
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geoOuter.setAttribute('position', new THREE.BufferAttribute(posO, 3));
    geoInner.setAttribute('position', new THREE.BufferAttribute(posI, 3));
    geoOuter.setIndex(idx);
    geoInner.setIndex(idx);
    const matO = new THREE.MeshBasicMaterial({
      color: hdr(color, 2.5),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const matI = new THREE.MeshBasicMaterial({
      color: hdr(0xffffff, 4),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geoOuter, matO), new THREE.Mesh(geoInner, matI));
    group.position.z = 12;
    group.renderOrder = 8;
    this.world.add(group);
    const ux = dx / (len || 1);
    const uy = dy / (len || 1);
    const regen = () => {
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const j = i === 0 || i === segs ? 0 : rand(-1, 1) * Math.min(26, len * 0.12) * Math.sin(t * Math.PI);
        pts.push([dx * t - uy * j, dy * t + ux * j]);
      }
      for (let i = 0; i <= segs; i++) {
        const p = pts[i];
        const q = pts[Math.min(segs, i + 1)];
        const o = pts[Math.max(0, i - 1)];
        let nx = -(q[1] - o[1]);
        let ny = q[0] - o[0];
        const nl = Math.hypot(nx, ny) || 1;
        nx /= nl;
        ny /= nl;
        const wo = 7 * width;
        const wi = 2.2 * width;
        posO.set([p[0] + nx * wo, p[1] + ny * wo, 0, p[0] - nx * wo, p[1] - ny * wo, 0], i * 6);
        posI.set([p[0] + nx * wi, p[1] + ny * wi, 1, p[0] - nx * wi, p[1] - ny * wi, 1], i * 6);
      }
      geoOuter.attributes.position.needsUpdate = true;
      geoInner.attributes.position.needsUpdate = true;
      geoOuter.computeBoundingSphere();
      geoInner.computeBoundingSphere();
    };
    regen();
    let acc = 0;
    this.fx.push({
      mesh: group,
      t: 0,
      update: (f, dt) => {
        f.t += dt / dur;
        acc += dt;
        if (acc > 0.035) {
          acc = 0;
          regen();
        }
        group.position.x = this.rx(x);
        group.position.y = this.ry(y);
        matO.opacity = 0.8 * (1 - f.t);
        matI.opacity = 1 - f.t;
        return f.t < 1;
      },
      dispose: () => {
        geoOuter.dispose();
        geoInner.dispose();
        matO.dispose();
        matI.dispose();
      },
    });
  }

  addDebris(x, y, vx, vy, mat, count, size) {
    for (let i = 0; i < count; i++) {
      const geo = this.objCacheGet('debris' + (i % 3), () =>
        i % 3 === 0 ? new THREE.TetrahedronGeometry(1) : i % 3 === 1 ? new THREE.BoxGeometry(1.4, 0.8, 0.5) : new THREE.OctahedronGeometry(0.9),
      );
      const m = new THREE.Mesh(geo, mat);
      const s = size * rand(0.5, 1.3);
      m.scale.setScalar(s);
      this.world.add(m);
      const a = rand(0, TAU);
      const sp = rand(60, 300);
      const d = { x, y, vx: vx * 0.5 + Math.cos(a) * sp, vy: vy * 0.5 + Math.sin(a) * sp, rx: rand(-6, 6), ry: rand(-6, 6) };
      const life = rand(1.2, 2.4);
      this.fx.push({
        mesh: m,
        t: 0,
        update: (f, dt) => {
          f.t += dt / life;
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          d.vx *= 1 - 0.4 * dt;
          d.vy *= 1 - 0.4 * dt;
          m.rotation.x += d.rx * dt;
          m.rotation.y += d.ry * dt;
          m.position.set(this.rx(d.x), this.ry(d.y), 5);
          const k = f.t > 0.7 ? 1 - (f.t - 0.7) / 0.3 : 1;
          m.scale.setScalar(s * k);
          if (Math.random() < 0.3) this.particles.spawn(d.x, d.y, 0, 0, 0.5, 5, 12, 1.4, 0.6, 0.2, 0.5, 0, 2);
          return f.t < 1;
        },
        dispose: () => {},
      });
    }
  }

  explosion(x, y, size, color) {
    const P = this.particles;
    const n = Math.floor(10 + 14 * size);
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU);
      const sp = rand(30, 240) * Math.sqrt(size);
      const hot = Math.random();
      P.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.3, 0.7) * Math.sqrt(size), rand(12, 22) * size, rand(26, 42) * size, 1.4 + hot * 0.9, 0.45 + hot * 0.9, 0.1 + hot * 0.25, 0.65, 2.5, 6);
    }
    for (let i = 0; i < n * 0.7; i++) {
      const a = rand(0, TAU);
      const sp = rand(250, 650) * Math.sqrt(size);
      P.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.15, 0.4), 5, 1, 3, 2.2, 1.1, 1, 3, 8);
    }
    for (let i = 0; i < n * 0.4; i++) {
      const a = rand(0, TAU);
      const sp = rand(20, 90) * size;
      P.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.8, 1.5), 20 * size, 60 * size, 0.18, 0.16, 0.17, 0.7, 1.4, 2);
    }
    this.addFlash(x, y, 120 * size, 0.25, 0xffc890, 1.3);
    if (color != null) this.addRing(x, y, 10 * size, 90 * size, 0.35, hdr(color, 1.4), 0.12, 0.8);
    if (size >= 1) this.addLight(x, y, 0xffa060, 5e4 * size, 0.4);
  }

  sparks(x, y, n, r, g, b, speed = 300) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, TAU);
      const sp = rand(0.3, 1) * speed;
      this.particles.spawn(x, y, Math.cos(a) * sp, Math.sin(a) * sp, rand(0.12, 0.3), 6, 1, r, g, b, 1, 3, 9);
    }
  }

  shipDeath(e) {
    const s = e.ship;
    const team = TEAM[e.side].color;
    const rec = this.recs.get(s);
    const mat = rec ? rec.obj.m.hull.clone() : new THREE.MeshStandardMaterial({ color: 0x777777 });
    mat.emissive.setRGB(0.6, 0.25, 0.05);
    const R = s.radius;
    this.explosion(e.x, e.y, 2.2, team);
    this.addRing(e.x, e.y, 30, 520, 0.9, hdr(0xffd6a0, 1.6), 0.05, 1);
    this.addRing(e.x, e.y, 20, 300, 0.6, hdr(team, 2), 0.1, 1);
    this.addFlash(e.x, e.y, 420, 0.45, 0xffe0b0, 1.4);
    this.addLight(e.x, e.y, 0xffb070, 2.2e5, 1.0);
    this.addDebris(e.x, e.y, e.vx, e.vy, mat, 16, R * 0.32);
    this.shake(34);
    for (let i = 1; i <= 4; i++) {
      this.timers.push({
        t: i * 0.13,
        fn: () => this.explosion(e.x + rand(-R, R) * 1.2, e.y + rand(-R, R) * 1.2, rand(0.8, 1.5), null),
      });
    }
    if (rec) {
      this.disposeRec(rec);
      this.recs.delete(s);
    }
  }

  handleEvents(events, silent = false) {
    const A = silent ? null : this.audio;
    for (const e of events) {
      switch (e.type) {
        case 'sfx':
          A && A.play(e.name, this.pan(e.x));
          break;
        case 'hit': {
          const rec = this.recs.get(e.ship);
          if (rec) rec.flash = 1;
          this.sparks(e.x, e.y, 10 + e.amount * 4, 3, 2.2, 1.2, 380);
          this.addFlash(e.x, e.y, 50 + e.amount * 16, 0.15, 0xffffff, 1.1);
          this.shake(2 + e.amount * 2.5);
          A && A.play('hit', this.pan(e.x));
          break;
        }
        case 'shipDestroyed':
          this.shipDeath(e);
          A && A.play('boomBig', this.pan(e.x));
          break;
        case 'explosion':
          this.explosion(e.x, e.y, e.size, TEAM[e.side] ? TEAM[e.side].color : null);
          break;
        case 'spark': {
          tmpC.set(TEAM[e.side] ? TEAM[e.side].color : 0xffffff);
          this.sparks(e.x, e.y, 6, tmpC.r * 3, tmpC.g * 3, tmpC.b * 3, 200);
          break;
        }
        case 'clash':
          this.sparks(e.x, e.y, 8, 3, 3, 3, 260);
          this.addFlash(e.x, e.y, 50, 0.12, 0xffffff, 1.5);
          break;
        case 'bump':
          this.sparks(e.x, e.y, 14, 2.5, 1.6, 0.8, 300);
          this.shake(6);
          break;
        case 'clang':
          this.sparks(e.x, e.y, 10, 2.6, 2.6, 2.6, 260);
          this.shake(Math.min(10, e.power / 40));
          break;
        case 'asteroidBreak': {
          for (let i = 0; i < 18; i++) {
            const a = rand(0, TAU);
            const sp = rand(40, 200);
            this.particles.spawn(e.x, e.y, e.vx + Math.cos(a) * sp, e.vy + Math.sin(a) * sp, rand(0.5, 1.1), rand(8, 16), rand(20, 36), 0.45, 0.38, 0.32, 0.8, 1.2, 3);
          }
          this.sparks(e.x, e.y, 10, 2.5, 1.8, 1, 260);
          const mat = this.objCacheGet('rockMat', () => null);
          if (mat) this.addDebris(e.x, e.y, e.vx, e.vy, mat, 5, e.radius * 0.35);
          break;
        }
        case 'warpIn': {
          const team = TEAM[e.side].color;
          const rec = this.recs.get(e.ship);
          if (rec) rec.age = 0;
          this.addRing(e.x, e.y, 260, 20, 0.5, hdr(team, 2), 0.06, 1);
          this.addRing(e.x, e.y, 20, 200, 0.6, hdr(0xffffff, 1.4), 0.04, 0.8);
          this.addFlash(e.x, e.y, 260, 0.6, team, 2);
          for (let i = 0; i < 40; i++) {
            const a = rand(0, TAU);
            const r = rand(80, 240);
            tmpC.set(team);
            this.particles.spawn(e.x + Math.cos(a) * r, e.y + Math.sin(a) * r, -Math.cos(a) * r * 2, -Math.sin(a) * r * 2, 0.45, 10, 3, tmpC.r * 3, tmpC.g * 3, tmpC.b * 3, 1, 0, 6);
          }
          A && A.play('warp', this.pan(e.x));
          break;
        }
        case 'blink': {
          const team = TEAM[e.side].color;
          tmpC.set(team);
          this.addFlash(e.x, e.y, 120, 0.3, team, 2.2);
          this.addFlash(e.x + e.dx, e.y + e.dy, 160, 0.3, 0xffffff, 2);
          this.addRing(e.x + e.dx, e.y + e.dy, 70, 10, 0.25, hdr(team, 2), 0.12, 1);
          for (let i = 0; i < 30; i++) {
            const t = Math.random();
            this.particles.spawn(e.x + e.dx * t + rand(-8, 8), e.y + e.dy * t + rand(-8, 8), rand(-30, 30), rand(-30, 30), rand(0.2, 0.45), 14, 2, tmpC.r * 2.5, tmpC.g * 2.5, tmpC.b * 2.5, 0.8, 0, 4);
          }
          break;
        }
        case 'arc': {
          const team = TEAM[e.side].color;
          this.arcFx(e.x, e.y, e.dx, e.dy, tmpC.set(team).lerp(new THREE.Color(0x9fe3ff), 0.6).getHex());
          if (Math.random() < 0.6)
            this.arcFx(e.x, e.y, e.dx * rand(0.4, 0.7) + rand(-40, 40), e.dy * rand(0.4, 0.7) + rand(-40, 40), 0x9fe3ff, 0.1, 0.5);
          this.sparks(e.x + e.dx, e.y + e.dy, 8, 1.6, 2.4, 3.5, 260);
          this.addFlash(e.x + e.dx, e.y + e.dy, 70, 0.12, 0xaee8ff, 2);
          break;
        }
        case 'emp': {
          this.addRing(e.x, e.y, 30, e.radius, 0.4, hdr(0x8fdcff, 2.4), 0.07, 1);
          this.addRing(e.x, e.y, 20, e.radius * 0.8, 0.55, hdr(0xffffff, 1.2), 0.03, 0.8);
          this.addFlash(e.x, e.y, 420, 0.4, 0x8fdcff, 1.8);
          this.addLight(e.x, e.y, 0x8fdcff, 1e5, 0.5);
          for (let i = 0; i < 10; i++) {
            const a = rand(0, TAU);
            const r = e.radius * rand(0.5, 1);
            this.arcFx(e.x, e.y, Math.cos(a) * r, Math.sin(a) * r, 0x8fdcff, 0.22, 0.7);
          }
          this.shake(10);
          break;
        }
        case 'flak':
          this.addRing(e.x, e.y, 30, 140, 0.25, hdr(0xffe0a0, 1.8), 0.1, 0.9);
          this.addFlash(e.x, e.y, 160, 0.15, 0xffd090, 1.6);
          break;
        case 'muzzle': {
          tmpC.set(TEAM[e.side].color);
          this.addFlash(e.x, e.y, 70 * e.size, 0.14, TEAM[e.side].color, 2.4);
          break;
        }
        case 'phase': {
          this.addRing(e.ship.x, e.ship.y, e.on ? 90 : 20, e.on ? 20 : 110, 0.3, hdr(0xb07cff, 2), 0.1, 0.9);
          break;
        }
        case 'collapse':
          this.addRing(e.x, e.y, 200, 10, 0.3, hdr(0xc080ff, 2), 0.1, 1);
          this.timers.push({ t: 0.3, fn: () => this.addFlash(e.x, e.y, 220, 0.3, 0xd0a0ff, 2) });
          break;
      }
    }
  }

  clearTransient() {
    for (const f of this.fx) {
      this.world.remove(f.mesh);
      f.dispose && f.dispose();
    }
    this.fx = [];
    this.timers = [];
    this.particles.clear();
  }

  // ---- main render ------------------------------------------------------------
  // Lower the render resolution when frames are consistently slow.
  trackPerf(dt) {
    const p = this.perf;
    if (p.warm > 0) {
      p.warm -= dt;
      return;
    }
    p.acc += dt;
    p.frames++;
    if (p.acc >= 2) {
      const avg = p.acc / p.frames;
      if (avg > 1 / 45 && this.pr > 1) {
        this.pr = Math.max(1, this.pr - 0.25);
        this.renderer.setPixelRatio(this.pr);
        this.composer.setPixelRatio(this.pr);
        this.resize(true);
      }
      p.acc = 0;
      p.frames = 0;
    }
  }

  render(dt, sim, { simDt = dt, snap = false } = {}) {
    this.time += dt;
    this.trackPerf(dt);
    this.frame++;
    this.updateCamera(dt, sim, snap);
    this.updateIndicators(sim);

    if (sim) {
      for (const s of sim.ships) if (s && !s.dead) this.syncShip(s, simDt);
      for (const o of sim.objects) if (!o.dead) this.syncObj(o, simDt);
      for (const a of sim.asteroids) if (!a.dead) this.syncAsteroid(a);
    }
    for (const [ent, rec] of this.recs) {
      if (rec.seen !== this.frame) {
        this.disposeRec(rec);
        this.recs.delete(ent);
      }
    }

    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      t.t -= simDt;
      if (t.t <= 0) {
        this.timers.splice(i, 1);
        t.fn();
      }
    }
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      if (!f.update(f, simDt)) {
        this.world.remove(f.mesh);
        f.dispose && f.dispose();
        this.fx.splice(i, 1);
      }
    }
    for (const l of this.lights) {
      const u = l.userData;
      u.t += dt / u.dur;
      const k = u.t < 1 ? (1 - u.t) * (1 - u.t) : 0;
      l.intensity = u.peak * k;
      l.position.set(this.rx(u.x), this.ry(u.y), PLANE_Z + 90);
    }
    this.particles.update(simDt, this.cam.x, this.cam.y);

    // background & planet: fade out over ~2 s when a battle starts, back in ~1 s after
    this.calmT = clamp(this.calmT + (this.quiet ? dt / 2.2 : -dt / 1.1), 0, 1);
    this.calmU.value = this.calmT * this.calmT * (3 - 2 * this.calmT);
    for (const s of this.starLayers) {
      s.material.uniforms.uCam.value.set(this.cam.x, this.cam.y);
      s.material.uniforms.uTime.value = this.time;
    }
    this.nebula.position.set(this.cam.x, this.cam.y, -9500);
    this.nebula.material.uniforms.uTime.value = this.time;
    const pg = this.planet.group;
    pg.position.set(this.rx(PLANET.x), this.ry(PLANET.y), 0);
    this.planet.map.offset.x -= dt * 0.006;
    this.planet.cloudMap.offset.x -= dt * 0.009;

    this.composer.render();
  }
}

// Render each ship once to a small offscreen canvas for menu thumbnails.
export function makeThumbnails(ids, W = 320, H = 220) {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(W, H);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(r);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  const sun = new THREE.DirectionalLight(0xfff1dc, 2.8);
  sun.position.set(-0.6, -0.4, 1.2);
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0x6f8cff, 0x1a0d22, 0.7));
  const cam = new THREE.PerspectiveCamera(28, W / H, 1, 3000);
  cam.up.set(0, 0, 1);
  const out = {};
  for (let side = 0; side < 2; side++) {
    for (const id of ids) {
      const obj = buildShip(id, TEAM[side].color);
      obj.root.rotation.z = side === 0 ? 0.55 : Math.PI - 0.55;
      for (const f of obj.flames) {
        f.visible = false;
        f.userData.core.visible = false;
      }
      scene.add(obj.root);
      obj.root.updateMatrixWorld(true);
      const box = new THREE.Box3();
      obj.root.traverse((n) => {
        if (n.isMesh && !(n.material && n.material.blending === THREE.AdditiveBlending)) box.expandByObject(n);
      });
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      const d = (sphere.radius / Math.sin((28 * Math.PI) / 360)) * 0.78;
      const c = sphere.center;
      cam.position.set(c.x, c.y - d * 0.62, c.z + d * 0.78);
      cam.lookAt(c);
      r.render(scene, cam);
      out[`${id}:${side}`] = r.domElement.toDataURL('image/png');
      scene.remove(obj.root);
      obj.root.traverse((n) => n.geometry && n.geometry.dispose());
      for (const m of obj.materials) m.dispose();
    }
  }
  r.dispose();
  r.forceContextLoss();
  return out;
}

export { glowTexture };
