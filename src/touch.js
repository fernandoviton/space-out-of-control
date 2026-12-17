// Touch controls for phones and tablets.
//  - "stick": a floating virtual stick on the left half. The ship turns to face the
//    stick direction and thrusts when the stick is pushed past ~55%.
//  - "pad":   classic buttons. A ◀ ▲ ▶ pad (rotate left / thrust / rotate right) under
//    the left thumb; the thumb can rock between them.
// Both schemes put FIRE and SPECIAL under the right thumb (mirrored when left-handed).
import { angNorm } from './util.js';
import { STORE as SAVED } from './storage.js';

const STORE = SAVED.touch;

export function detectTouch() {
  const q = new URLSearchParams(location.search).get('touch');
  if (q === '1') return true;
  if (q === '0') return false;
  const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  // iPadOS with a trackpad reports itself as a Mac with touch points
  const ipad = navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent);
  return coarse || ipad;
}

export function loadSettings() {
  const def = { scheme: 'stick', lefty: false };
  try {
    return { ...def, ...JSON.parse(localStorage.getItem(STORE) || '{}') };
  } catch {
    return def;
  }
}

export function saveSettings(s) {
  localStorage.setItem(STORE, JSON.stringify(s));
}

export class TouchControls {
  constructor(root, settings) {
    this.root = root;
    this.settings = settings;
    this.pointers = new Map(); // pointerId -> role
    this.stick = { id: null, ox: 0, oy: 0, dx: 0, dy: 0, mag: 0 };
    this.pad = { left: false, right: false, up: false };
    this.fire = false;
    this.special = false;
    this.visible = null;
    this.lastLabels = '';
    this.build();
    this.apply();
    root.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.move(e), { passive: false });
    window.addEventListener('pointerup', (e) => this.up(e));
    window.addEventListener('pointercancel', (e) => this.up(e));
    window.addEventListener('blur', () => this.reset());
  }

  build() {
    this.root.innerHTML = `
      <div class="tc-zone"></div>
      <div class="tc-stick idle"><div class="tc-base"></div><div class="tc-knob"></div></div>
      <div class="tc-pad">
        <div class="tc-pb up"><span>▲</span></div>
        <div class="tc-pb left"><span>◀</span></div>
        <div class="tc-pb right"><span>▶</span></div>
      </div>
      <div class="tc-btn tc-special" data-role="special"><span class="ic">✦</span><span class="lb">Special</span></div>
      <div class="tc-btn tc-fire" data-role="fire"><span class="ic">◉</span><span class="lb">Fire</span></div>`;
    const q = (s) => this.root.querySelector(s);
    this.el = {
      zone: q('.tc-zone'),
      stick: q('.tc-stick'),
      knob: q('.tc-knob'),
      pad: q('.tc-pad'),
      up: q('.tc-pb.up'),
      left: q('.tc-pb.left'),
      right: q('.tc-pb.right'),
      fire: q('.tc-fire'),
      special: q('.tc-special'),
      fireLb: q('.tc-fire .lb'),
      specialLb: q('.tc-special .lb'),
    };
  }

  apply() {
    this.root.dataset.scheme = this.settings.scheme;
    this.root.classList.toggle('lefty', !!this.settings.lefty);
    this.reset();
  }

  show(on) {
    if (on === this.visible) return;
    this.visible = on;
    this.root.classList.toggle('hidden', !on);
    if (!on) this.reset();
  }

  reset() {
    this.pointers.clear();
    this.stick.id = null;
    this.stick.mag = 0;
    this.pad.left = this.pad.right = this.pad.up = false;
    this.fire = this.special = false;
    this.render();
  }

  // ---- pointer handling ------------------------------------------------------
  down(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const t = e.target;
    let role = null;
    const btn = t.closest && t.closest('[data-role]');
    if (btn) role = btn.dataset.role;
    else if (t.closest && t.closest('.tc-pad')) role = 'pad';
    else if (t === this.el.zone && this.settings.scheme === 'stick' && this.stick.id === null) role = 'stick';
    if (!role) return;
    e.preventDefault();
    this.pointers.set(e.pointerId, role);
    if (role === 'stick') {
      this.stick.id = e.pointerId;
      this.stick.ox = e.clientX;
      this.stick.oy = e.clientY;
      this.stick.dx = this.stick.dy = this.stick.mag = 0;
      this.el.stick.style.left = `${e.clientX}px`;
      this.el.stick.style.top = `${e.clientY}px`;
    }
    this.update(e);
  }

  move(e) {
    if (!this.pointers.has(e.pointerId)) return;
    e.preventDefault();
    this.update(e);
  }

  up(e) {
    const role = this.pointers.get(e.pointerId);
    if (!role) return;
    this.pointers.delete(e.pointerId);
    if (role === 'stick') {
      this.stick.id = null;
      this.stick.mag = 0;
      this.stick.dx = this.stick.dy = 0;
    }
    if (role === 'pad') this.pad.left = this.pad.right = this.pad.up = false;
    this.recount();
    this.render();
  }

  update(e) {
    const role = this.pointers.get(e.pointerId);
    if (role === 'stick') {
      const R = this.el.stick.querySelector('.tc-base').offsetWidth / 2 || 60;
      let dx = e.clientX - this.stick.ox;
      let dy = e.clientY - this.stick.oy;
      let len = Math.hypot(dx, dy);
      if (len > R) {
        // drag the base along so the stick never gets "stuck" at the rim
        const k = (len - R) / len;
        this.stick.ox += dx * k;
        this.stick.oy += dy * k;
        dx = e.clientX - this.stick.ox;
        dy = e.clientY - this.stick.oy;
        len = R;
        this.el.stick.style.left = `${this.stick.ox}px`;
        this.el.stick.style.top = `${this.stick.oy}px`;
      }
      this.stick.dx = dx;
      this.stick.dy = dy;
      this.stick.mag = Math.min(1, len / R);
    } else if (role === 'pad') {
      const r = this.el.pad.getBoundingClientRect();
      const rx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
      const ry = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      this.pad.left = rx < -0.22;
      this.pad.right = rx > 0.22;
      this.pad.up = ry < -0.12;
    }
    this.recount();
    this.render();
  }

  recount() {
    let fire = false;
    let special = false;
    for (const role of this.pointers.values()) {
      if (role === 'fire') fire = true;
      if (role === 'special') special = true;
    }
    this.fire = fire;
    this.special = special;
  }

  render() {
    const el = this.el;
    if (!el) return;
    const active = this.stick.id !== null;
    el.stick.classList.toggle('idle', !active);
    if (!active) {
      el.stick.style.left = '';
      el.stick.style.top = '';
    }
    const R = el.stick.querySelector('.tc-base').offsetWidth / 2 || 60;
    const k = active ? this.stick.mag * R : 0;
    const len = Math.hypot(this.stick.dx, this.stick.dy) || 1;
    el.knob.style.transform = `translate(${(this.stick.dx / len) * k}px, ${(this.stick.dy / len) * k}px)`;
    el.stick.classList.toggle('thrust', active && this.stick.mag > 0.55);
    el.up.classList.toggle('on', this.pad.up);
    el.left.classList.toggle('on', this.pad.left);
    el.right.classList.toggle('on', this.pad.right);
    el.fire.classList.toggle('on', this.fire);
    el.special.classList.toggle('on', this.special);
  }

  // ---- output ---------------------------------------------------------------
  // Converts the current touch state into the ship's five control flags.
  state(ship) {
    const out = { thrust: false, left: false, right: false, fire: this.fire, special: this.special };
    if (this.settings.scheme === 'pad') {
      out.left = this.pad.left;
      out.right = this.pad.right;
      out.thrust = this.pad.up;
    } else if (this.stick.id !== null && this.stick.mag > 0.22 && ship) {
      // screen up is world +y, and the camera never rotates
      const target = Math.atan2(-this.stick.dy, this.stick.dx);
      const diff = angNorm(target - ship.angle);
      out.left = diff > 0.05;
      out.right = diff < -0.05;
      out.thrust = this.stick.mag > 0.55 && Math.abs(diff) < 0.75;
    }
    return out;
  }

  // Label the buttons with the current ship's weapons and dim them when not ready.
  updateShip(ship) {
    if (!ship) return;
    const d = ship.def;
    const labels = `${d.primary.short}|${d.special.short}`;
    if (labels !== this.lastLabels) {
      this.lastLabels = labels;
      this.el.fireLb.textContent = d.primary.short;
      this.el.specialLb.textContent = d.special.short;
    }
    const fireReady = ship.energy >= d.primary.cost && !ship.phased;
    const specReady = ship.phased || (ship.energy >= d.special.cost && ship.specialCd <= 0);
    this.el.fire.classList.toggle('notready', !fireReady);
    this.el.special.classList.toggle('notready', !specReady);
  }
}
