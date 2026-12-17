// Keyboard input with per-player rebindable controls (stored in localStorage).
import { ACTIONS, DEFAULT_KEYS } from './config.js';
import { STORE as SAVED } from './storage.js';

const STORE = SAVED.keys;

export class Input {
  constructor() {
    this.down = new Set();
    this.pressedQ = new Set(); // codes pressed since last poll (edge)
    this.listeners = [];
    this.capture = null; // callback for "press a key to bind"
    this.bindings = this.load();
    window.addEventListener('keydown', (e) => {
      if (this.capture) {
        e.preventDefault();
        const cb = this.capture;
        this.capture = null;
        cb(e.code);
        return;
      }
      if (this.isBound(e.code) || e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      if (!e.repeat) this.pressedQ.add(e.code);
      this.down.add(e.code);
      for (const l of this.listeners) l(e);
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
    });
    window.addEventListener('blur', () => this.down.clear());
  }

  load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE));
      if (Array.isArray(s) && s.length === 2) {
        return s.map((b, i) => {
          const out = {};
          for (const a of ACTIONS) out[a] = Array.isArray(b[a]) && b[a].length ? b[a] : DEFAULT_KEYS[i][a];
          return out;
        });
      }
    } catch {
      /* ignore */
    }
    return structuredClone(DEFAULT_KEYS);
  }

  save() {
    localStorage.setItem(STORE, JSON.stringify(this.bindings));
  }

  reset() {
    this.bindings = structuredClone(DEFAULT_KEYS);
    this.save();
  }

  // Bind a key to one action; removes it from anything else that used it.
  bind(side, action, code) {
    for (const b of this.bindings) for (const a of ACTIONS) b[a] = b[a].filter((c) => c !== code);
    this.bindings[side][action] = [code];
    this.save();
  }

  isBound(code) {
    return this.bindings.some((b) => ACTIONS.some((a) => b[a].includes(code)));
  }

  onKey(fn) {
    this.listeners.push(fn);
  }

  state(side) {
    const b = this.bindings[side];
    const out = {};
    for (const a of ACTIONS) out[a] = b[a].some((c) => this.down.has(c));
    return out;
  }

  // Edge-triggered: was an action pressed since the last call to clearEdges()?
  pressed(side, action) {
    return this.bindings[side][action].some((c) => this.pressedQ.has(c));
  }

  pressedCode(code) {
    return this.pressedQ.has(code);
  }

  clearEdges() {
    this.pressedQ.clear();
  }
}

const NAMES = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Slash: '/',
  Period: '.',
  Comma: ',',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
  Space: 'Space',
  ShiftRight: 'R-Shift',
  ShiftLeft: 'L-Shift',
  ControlRight: 'R-Ctrl',
  ControlLeft: 'L-Ctrl',
  AltLeft: 'L-Alt',
  AltRight: 'R-Alt',
  Enter: 'Enter',
  NumpadEnter: 'Num Enter',
  NumpadDecimal: 'Num .',
  Tab: 'Tab',
};

export function keyName(code) {
  if (NAMES[code]) return NAMES[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  return code;
}
