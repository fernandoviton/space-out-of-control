// Global tuning constants shared by the simulation, the view and the UI.

export const ARENA_W = 4800; // the arena wraps around (toroidal space)
export const ARENA_H = 3200;

export const PLANET = {
  x: 0,
  y: 0,
  radius: 150,
  gm: 1.35e7, // gravity strength: accel = gm / d^2
  maxAccel: 300,
  range: 1500,
};

export const TEAM = [
  { name: 'Player 1', color: 0x3ad7ff, css: '#3ad7ff' },
  { name: 'Player 2', color: 0xff8a3a, css: '#ff8a3a' },
];

export const ACTIONS = ['thrust', 'left', 'right', 'fire', 'special'];
export const ACTION_LABELS = {
  thrust: 'Thrust',
  left: 'Rotate left',
  right: 'Rotate right',
  fire: 'Main weapon',
  special: 'Special ability',
};

// KeyboardEvent.code values. Every action can have several keys.
export const DEFAULT_KEYS = [
  {
    thrust: ['Digit1'],
    left: ['Digit2'],
    right: ['Digit3'],
    fire: ['Digit4'],
    special: ['Digit5'],
  },
  {
    thrust: ['ArrowUp'],
    left: ['ArrowLeft'],
    right: ['ArrowRight'],
    fire: ['Slash', 'ControlRight', 'Numpad0'],
    special: ['Period', 'ShiftRight', 'NumpadDecimal'],
  },
];

export const VIEW = {
  minH: 720, // most zoomed-in visible height (world units)
  maxH: 1900, // most zoomed-out visible height
  margin: 430, // padding around the two ships
  fov: 40,
};

export const ROUND_OVER_DELAY = 3.2; // seconds the field stays live after a kill
