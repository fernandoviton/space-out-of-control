// Names of the settings saved in localStorage (controls, touch settings, mute, the
// one-time full-screen tip), all under one prefix.
//
// The game was called "Nova Melee" until 2026-12-16. Settings saved under the old names
// are copied over once, so nobody loses them; the old entries are left in place.
const PREFIX = 'space-out-of-control-';
const OLD_PREFIX = 'nova-melee-';

export const STORE = {
  keys: PREFIX + 'keys-v1',
  touch: PREFIX + 'settings-v1',
  muted: PREFIX + 'muted',
  fsTip: PREFIX + 'fs-tip-v1',
};

try {
  for (const key of Object.values(STORE)) {
    const old = localStorage.getItem(OLD_PREFIX + key.slice(PREFIX.length));
    if (old !== null && localStorage.getItem(key) === null) localStorage.setItem(key, old);
  }
} catch (err) {
  // storage blocked (private mode etc.): nothing to carry over
}
