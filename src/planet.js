// Procedural planet surface + cloud textures (equirectangular, seamless on the sphere).
import * as THREE from 'three';

function makeNoise3(seed) {
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let s = seed >>> 0 || 1;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) vals[i] = rnd();
  const fade = (t) => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;
  const h = (x, y, z) => vals[perm[perm[perm[x & 255] + (y & 255)] + (z & 255)]];
  return (x, y, z) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const xf = fade(x - xi);
    const yf = fade(y - yi);
    const zf = fade(z - zi);
    const x00 = lerp(h(xi, yi, zi), h(xi + 1, yi, zi), xf);
    const x10 = lerp(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), xf);
    const x01 = lerp(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), xf);
    const x11 = lerp(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), xf);
    return lerp(lerp(x00, x10, yf), lerp(x01, x11, yf), zf);
  };
}

function fbm(n, x, y, z, oct) {
  let v = 0;
  let a = 0.5;
  let f = 1;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    v += a * n(x * f, y * f, z * f);
    norm += a;
    a *= 0.5;
    f *= 2.03;
  }
  return v / norm;
}

const ramp = [
  [0.0, [8, 22, 58]],
  [0.44, [16, 52, 110]],
  [0.5, [30, 110, 150]],
  [0.515, [170, 160, 120]],
  [0.54, [62, 120, 74]],
  [0.62, [40, 92, 58]],
  [0.7, [120, 104, 74]],
  [0.78, [176, 168, 150]],
  [1.0, [240, 240, 245]],
];

function sampleRamp(h) {
  for (let i = 1; i < ramp.length; i++) {
    if (h <= ramp[i][0]) {
      const [h0, c0] = ramp[i - 1];
      const [h1, c1] = ramp[i];
      const t = (h - h0) / (h1 - h0);
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return ramp[ramp.length - 1][1];
}

export function makePlanetTextures(W = 640, H = 320) {
  const land = makeNoise3(7);
  const cloud = makeNoise3(91);
  const c1 = document.createElement('canvas');
  const c2 = document.createElement('canvas');
  c1.width = c2.width = W;
  c1.height = c2.height = H;
  const g1 = c1.getContext('2d');
  const g2 = c2.getContext('2d');
  const d1 = g1.createImageData(W, H);
  const d2 = g2.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const lat = (y / (H - 1) - 0.5) * Math.PI;
    const cl = Math.cos(lat);
    const sl = Math.sin(lat);
    for (let x = 0; x < W; x++) {
      const lon = (x / W) * Math.PI * 2;
      const px = cl * Math.cos(lon);
      const py = sl;
      const pz = cl * Math.sin(lon);
      let h = fbm(land, px * 2.2 + 10, py * 2.2 + 10, pz * 2.2 + 10, 6);
      h = (h - 0.5) * 1.9 + 0.5;
      const ice = Math.abs(sl) > 0.86 ? (Math.abs(sl) - 0.86) * 7 : 0;
      let [r, g, b] = sampleRamp(Math.min(1, Math.max(0, h)));
      if (ice > 0) {
        const k = Math.min(1, ice);
        r += (235 - r) * k;
        g += (240 - g) * k;
        b += (250 - b) * k;
      }
      const i = (y * W + x) * 4;
      d1.data[i] = r;
      d1.data[i + 1] = g;
      d1.data[i + 2] = b;
      d1.data[i + 3] = 255;
      // clouds: banded, swirly
      const w = fbm(cloud, px * 1.5, py * 4 + 3, pz * 1.5, 3);
      let c = fbm(cloud, px * 3 + w * 2, py * 6, pz * 3 + w * 2, 5);
      c = Math.max(0, (c - 0.5) * 2.6);
      d2.data[i] = 255;
      d2.data[i + 1] = 255;
      d2.data[i + 2] = 255;
      d2.data[i + 3] = Math.min(255, c * 255);
    }
  }
  g1.putImageData(d1, 0, 0);
  g2.putImageData(d2, 0, 0);
  const map = new THREE.CanvasTexture(c1);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const clouds = new THREE.CanvasTexture(c2);
  clouds.colorSpace = THREE.SRGBColorSpace;
  return { map, clouds };
}
