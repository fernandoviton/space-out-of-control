// Procedural low-poly ship models. Every ship faces +X; +Z points at the camera.
import * as THREE from 'three';

export function hdr(color, k = 1) {
  return new THREE.Color(color).multiplyScalar(k);
}

let glowTex = null;
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

export function glowSprite(color, size, intensity = 1.5) {
  const m = new THREE.SpriteMaterial({
    map: glowTexture(),
    color: hdr(color, intensity),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  });
  const s = new THREE.Sprite(m);
  s.scale.set(size, size, 1);
  return s;
}

function shape(pts) {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  return s;
}

function extrude(pts, depth, bevel = 1.5) {
  const g = new THREE.ExtrudeGeometry(shape(pts), {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    steps: 1,
    curveSegments: 6,
  });
  g.translate(0, 0, -depth / 2);
  return g;
}

// Mirror a list of [x,y] points (nose -> tail, y>=0) into a closed outline.
function mirror(half) {
  const back = half
    .slice()
    .reverse()
    .filter((p) => p[1] !== 0)
    .map(([x, y]) => [x, -y]);
  return [...half, ...back];
}

function mats(hullColor, panelColor, team) {
  return {
    hull: new THREE.MeshStandardMaterial({
      color: hullColor,
      metalness: 0.55,
      roughness: 0.38,
      flatShading: true,
    }),
    panel: new THREE.MeshStandardMaterial({
      color: panelColor,
      metalness: 0.65,
      roughness: 0.45,
      flatShading: true,
    }),
    accent: new THREE.MeshStandardMaterial({
      color: team,
      emissive: team,
      emissiveIntensity: 1.6,
      metalness: 0.2,
      roughness: 0.4,
    }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x0b1626,
      emissive: hdr(team, 0.25),
      metalness: 0.9,
      roughness: 0.08,
    }),
    glow: new THREE.MeshBasicMaterial({ color: hdr(team, 3) }),
  };
}

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}

function cylX(r, len, mat, x, y, z, seg = 10) {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  g.rotateZ(Math.PI / 2);
  return mesh(g, mat, x, y, z);
}

function box(w, h, d, mat, x, y, z) {
  return mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
}

// Engine nozzle + flame + glow. Returns the flame so it can be scaled by thrust.
function engine(group, ctx, x, y, z, r, team) {
  group.add(cylX(r, r * 1.6, ctx.m.panel, x, y, z));
  const disc = cylX(r * 0.75, 0.6, ctx.m.glow, x - r * 0.85, y, z);
  group.add(disc);
  const flameGeo = new THREE.ConeGeometry(r * 0.85, 1, 10, 1, true);
  flameGeo.translate(0, 0.5, 0);
  flameGeo.rotateZ(Math.PI / 2); // tip now points toward -X
  const flameMat = new THREE.MeshBasicMaterial({
    color: hdr(team, 2.2),
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const flame = new THREE.Mesh(flameGeo, flameMat);
  flame.position.set(x - r * 0.9, y, z);
  flame.userData.len = r * 5;
  flame.scale.set(0.001, 1, 1);
  group.add(flame);
  const coreGeo = new THREE.ConeGeometry(r * 0.4, 1, 8, 1, true);
  coreGeo.translate(0, 0.5, 0);
  coreGeo.rotateZ(Math.PI / 2);
  const core = new THREE.Mesh(
    coreGeo,
    new THREE.MeshBasicMaterial({
      color: hdr(0xfff2d0, 3),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  core.scale.set(0.001, 1, 1);
  flame.userData.core = core;
  core.position.copy(flame.position);
  core.userData.len = r * 3;
  group.add(core);
  const glow = glowSprite(team, r * 4, 1.2);
  glow.position.set(x - r * 1.2, y, z);
  group.add(glow);
  ctx.flames.push(flame);
  ctx.engineGlows.push(glow);
  ctx.engines.push({ x: x - r * 1.2, y, z, r });
}

const BUILDERS = {
  kestrel(g, ctx, team) {
    const m = ctx.m;
    const hull = mirror([
      [32, 0],
      [18, 4],
      [4, 7],
      [-12, 8],
      [-20, 6],
      [-23, 3],
      [-23, 0],
    ]);
    g.add(mesh(extrude(hull, 7, 2), m.hull));
    for (const sgn of [1, -1]) {
      const wing = [
        [6, 6 * sgn],
        [-8, 27 * sgn],
        [-16, 28 * sgn],
        [-13, 6 * sgn],
      ];
      const w = mesh(extrude(wing, 2.4, 0.8), m.panel, 0, 0, -1);
      g.add(w);
      g.add(box(5, 2.2, 2.6, m.accent, -12, 27.5 * sgn, -1));
      g.add(cylX(1.4, 11, m.panel, 20, 5 * sgn, 0, 6));
    }
    const canopy = new THREE.SphereGeometry(5, 12, 8);
    canopy.scale(2.1, 0.9, 0.7);
    g.add(mesh(canopy, m.glass, 8, 0, 4.8));
    g.add(box(22, 1.6, 1, m.accent, -6, 0, 5.2));
    engine(g, ctx, -24, 0, 0, 5, team);
  },

  leviathan(g, ctx, team) {
    const m = ctx.m;
    const hull = mirror([
      [72, 0],
      [50, 14],
      [22, 22],
      [-38, 36],
      [-60, 34],
      [-70, 22],
      [-70, 0],
    ]);
    g.add(mesh(extrude(hull, 14, 3), m.hull));
    const deck = mirror([
      [44, 0],
      [22, 12],
      [-38, 22],
      [-56, 17],
      [-56, 0],
    ]);
    g.add(mesh(extrude(deck, 6, 1.5), m.panel, 0, 0, 10));
    g.add(box(18, 24, 10, m.hull, -40, 0, 17));
    g.add(box(10, 16, 10, m.panel, -42, 0, 25));
    g.add(box(1.5, 13, 2.5, m.accent, -36.6, 0, 27));
    // main cannon
    const turret = new THREE.CylinderGeometry(11, 12, 6, 12);
    turret.rotateX(Math.PI / 2);
    g.add(mesh(turret, m.panel, 12, 0, 15));
    g.add(cylX(4, 52, m.hull, 44, 0, 17, 10));
    g.add(cylX(5.5, 6, m.panel, 70, 0, 17, 10));
    const muzzle = glowSprite(team, 22, 1.3);
    muzzle.position.set(74, 0, 17);
    g.add(muzzle);
    ctx.extra.muzzle = muzzle;
    // hangars
    for (const sgn of [1, -1]) {
      g.add(box(36, 11, 11, m.panel, -18, 38 * sgn, 0));
      g.add(box(26, 1.2, 6, m.accent, -18, 43.8 * sgn, 0));
      g.add(box(30, 2, 1, m.accent, 6, 23 * sgn, 7.5));
    }
    for (const y of [-18, 0, 18]) engine(g, ctx, -74, y, 0, 7.5, team);
  },

  arbiter(g, ctx, team) {
    const m = ctx.m;
    const hull = mirror([
      [48, 0],
      [34, 8],
      [10, 11],
      [-34, 12],
      [-44, 8],
      [-44, 0],
    ]);
    g.add(mesh(extrude(hull, 10, 2), m.hull));
    for (const sgn of [1, -1]) {
      g.add(cylX(6.5, 54, m.panel, -2, 21 * sgn, 0, 12));
      const cap = new THREE.ConeGeometry(6.5, 10, 12);
      cap.rotateZ(-Math.PI / 2);
      g.add(mesh(cap, m.hull, 30, 21 * sgn, 0));
      for (const z of [-3, 3]) {
        const tip = new THREE.ConeGeometry(1.6, 5, 6);
        tip.rotateZ(-Math.PI / 2);
        g.add(mesh(tip, m.accent, 36, 21 * sgn, z));
      }
      g.add(box(12, 10, 4, m.panel, -6, 14 * sgn, 0));
      g.add(box(30, 1.4, 1.2, m.accent, -4, 21 * sgn, 6.6));
      engine(g, ctx, -30, 21 * sgn, 0, 4, team);
    }
    const dome = new THREE.SphereGeometry(7, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    dome.rotateX(Math.PI / 2);
    g.add(mesh(dome, m.glass, -12, 0, 6));
    g.add(cylX(0.8, 14, m.panel, -30, 0, 10, 5));
    engine(g, ctx, -46, -6, 0, 4.5, team);
    engine(g, ctx, -46, 6, 0, 4.5, team);
  },

  wraith(g, ctx, team) {
    const m = ctx.m;
    const blade = mirror([
      [36, 0],
      [20, 10],
      [4, 22],
      [-16, 32],
      [-32, 37],
      [-21, 20],
      [-13, 8],
      [-15, 0],
    ]);
    g.add(mesh(extrude(blade, 5, 1.6), m.hull));
    const spine = mirror([
      [28, 0],
      [10, 5],
      [-14, 4],
      [-14, 0],
    ]);
    g.add(mesh(extrude(spine, 6, 1.2), m.panel, 0, 0, 3.5));
    // glowing leading edges
    const edge = (x1, y1, x2, y2) => {
      const len = Math.hypot(x2 - x1, y2 - y1);
      const b = box(len, 1.4, 1.4, m.accent, (x1 + x2) / 2, (y1 + y2) / 2, 2.6);
      b.rotation.z = Math.atan2(y2 - y1, x2 - x1);
      g.add(b);
    };
    for (const s of [1, -1]) {
      edge(34, 1 * s, 20, 10 * s);
      edge(20, 10 * s, 4, 22 * s);
      edge(4, 22 * s, -16, 32 * s);
    }
    const canopy = new THREE.SphereGeometry(4, 10, 6);
    canopy.scale(2.4, 1, 0.6);
    g.add(mesh(canopy, m.glass, 12, 0, 6));
    engine(g, ctx, -16, 7, 0, 3.6, team);
    engine(g, ctx, -16, -7, 0, 3.6, team);
  },

  tempest(g, ctx, team) {
    const m = ctx.m;
    const body = mirror([
      [-2, 0],
      [-10, 14],
      [-36, 12],
      [-41, 6],
      [-41, 0],
    ]);
    g.add(mesh(extrude(body, 10, 2), m.hull));
    for (const sgn of [1, -1]) {
      const fin = [
        [-12, 13 * sgn],
        [-24, 28 * sgn],
        [-34, 27 * sgn],
        [-31, 11 * sgn],
      ];
      g.add(mesh(extrude(fin, 3, 1), m.panel));
      g.add(box(12, 1.6, 1.6, m.accent, -26, 25 * sgn, 2));
    }
    const coreMat = new THREE.MeshBasicMaterial({ color: hdr(0x8fdcff, 0.85) });
    const core = mesh(new THREE.IcosahedronGeometry(9, 2), coreMat, 10, 0, 0);
    g.add(core);
    ctx.extra.core = core;
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(16, 2.2, 6, 24), m.panel);
    ring1.position.set(10, 0, 0);
    ring1.rotation.y = Math.PI / 2;
    g.add(ring1);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(16, 1.6, 6, 24), m.hull);
    ring2.position.set(10, 0, 0);
    g.add(ring2);
    ctx.extra.rings = [ring1, ring2];
    for (const a of [-0.5, 0, 0.5]) {
      const prong = new THREE.CylinderGeometry(1.2, 2.6, 26, 6);
      prong.rotateZ(-Math.PI / 2);
      const p = mesh(prong, m.panel, 10 + Math.cos(a) * 24, Math.sin(a) * 24, 0);
      p.rotation.z = a;
      g.add(p);
      const tip = mesh(new THREE.SphereGeometry(2.6, 8, 6), m.glow, 10 + Math.cos(a) * 37, Math.sin(a) * 37, 0);
      g.add(tip);
    }
    const coreGlow = glowSprite(0x7fd8ff, 34, 0.45);
    coreGlow.position.set(10, 0, 0);
    g.add(coreGlow);
    ctx.extra.coreGlow = coreGlow;
    engine(g, ctx, -42, -6, 0, 4, team);
    engine(g, ctx, -42, 6, 0, 4, team);
  },

  mantis(g, ctx, team) {
    const m = ctx.m;
    const seg = (r, sx, sy, sz, x, mat) => {
      const geo = new THREE.SphereGeometry(r, 9, 6);
      geo.scale(sx, sy, sz);
      g.add(mesh(geo, mat, x, 0, 0));
    };
    seg(8, 1.4, 0.95, 0.75, 27, m.hull);
    seg(11, 1.25, 1, 0.8, 9, m.panel);
    seg(14, 1.7, 1, 0.72, -20, m.hull);
    // carapace ridges
    for (const x of [-30, -20, -10]) g.add(box(2.4, 22, 3, m.panel, x, 0, 8));
    for (const sgn of [1, -1]) {
      // folded raptorial arms
      const upper = box(24, 4, 4, m.panel, 0, 0, 0);
      upper.position.set(20, 12 * sgn, 2);
      upper.rotation.z = 0.5 * sgn;
      g.add(upper);
      const fore = box(20, 3, 3, m.hull, 0, 0, 0);
      fore.position.set(36, 13 * sgn, 2);
      fore.rotation.z = -0.35 * sgn;
      g.add(fore);
      const claw = new THREE.ConeGeometry(2.2, 9, 5);
      claw.rotateZ(-Math.PI / 2);
      const c = mesh(claw, m.accent, 47, 9.5 * sgn, 2);
      c.rotation.z = -0.7 * sgn;
      g.add(c);
      // wing fins
      const fin = [
        [0, 8 * sgn],
        [-14, 30 * sgn],
        [-26, 30 * sgn],
        [-20, 8 * sgn],
      ];
      const f = mesh(extrude(fin, 2, 0.8), m.panel, 0, 0, 3);
      g.add(f);
      g.add(mesh(new THREE.SphereGeometry(2, 8, 6), m.glow, 33, 4 * sgn, 4));
    }
    const bay = glowSprite(team, 26, 1.0);
    bay.position.set(-44, 0, 0);
    g.add(bay);
    engine(g, ctx, -40, 7, 0, 3.6, team);
    engine(g, ctx, -40, -7, 0, 3.6, team);
  },
};

const PALETTE = {
  kestrel: [0xd5dbe4, 0x404a5c],
  leviathan: [0x5f6876, 0x2c323c],
  arbiter: [0x9aa59a, 0x59634e],
  wraith: [0x2c2440, 0x4d3c70],
  tempest: [0x8ea7c6, 0x3c4a63],
  mantis: [0x557f3b, 0x2a3d1f],
};

// Returns { root, body, flames, engineGlows, engines, materials, extra }
export function buildShip(id, teamColor) {
  const [hc, pc] = PALETTE[id];
  const ctx = {
    m: mats(hc, pc, teamColor),
    flames: [],
    engineGlows: [],
    engines: [],
    extra: {},
  };
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  BUILDERS[id](body, ctx, teamColor);
  const materials = Object.values(ctx.m);
  return { root, body, flames: ctx.flames, engineGlows: ctx.engineGlows, engines: ctx.engines, materials, m: ctx.m, extra: ctx.extra };
}
