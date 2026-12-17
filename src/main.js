import { ACTIONS, ACTION_LABELS, TEAM, ROUND_OVER_DELAY } from './config.js';
import { SHIPS, SHIP_IDS, statBars } from './ships.js';
import { Sim } from './sim.js';
import { AI, aiPickShip } from './ai.js';
import { View, makeThumbnails } from './view.js';
import { Input, keyName } from './input.js';
import { Audio } from './audio.js';
import { shuffle, pick, rand } from './util.js';
import { TouchControls, detectTouch, loadSettings, saveSettings } from './touch.js';
import { STORE } from './storage.js';

const $ = (s) => document.querySelector(s);
const audio = new Audio();
const input = new Input();
let view = null; // created in boot() so a WebGL failure can be reported
// Phones and tablets: touch controls, and 1 player vs CPU only (2P stays on keyboard for now).
const TOUCH = detectTouch();
document.body.classList.toggle('touch', TOUCH);
const settings = loadSettings();
let touch = null;
const portraitPhone = window.matchMedia('(orientation: portrait) and (max-width: 600px)');
let THUMB = {};
const thumb = (id, side) => THUMB[`${id}:${side}`] || '';

// ---------------------------------------------------------------------------
// Match bookkeeping

class Match {
  constructor(fleets, players, level) {
    this.fleetIds = fleets.map((f) => f.slice());
    this.fleets = fleets.map((f) => f.map((id) => ({ id, alive: true })));
    this.players = players;
    this.level = level;
    this.active = [-1, -1];
    this.round = 0;
    this.kills = [0, 0];
    this.damage = [0, 0];
  }
  alive(side) {
    return this.fleets[side].filter((s) => s.alive).length;
  }
  needsPick(side) {
    return this.active[side] < 0 && this.alive(side) > 0;
  }
  shipDestroyed(side) {
    const i = this.active[side];
    if (i >= 0) this.fleets[side][i].alive = false;
    this.active[side] = -1;
    this.kills[1 - side]++;
  }
  result() {
    const a = this.alive(0);
    const b = this.alive(1);
    if (a === 0 && b === 0) return 'draw';
    if (a === 0) return 1;
    if (b === 0) return 0;
    return null;
  }
}

// ---------------------------------------------------------------------------
// Global game state

const G = {
  state: 'title', // title | setup | controls | help | pick | battle | roundOver | over
  paused: false,
  sim: null,
  match: null,
  ais: [null, null],
  demo: null,
  timeScale: 1,
  slow: 0,
  roundT: 0,
  setup: {
    players: ['human', 'cpu'],
    fleets: [[], []],
    size: 3,
    level: 'normal',
    info: 'kestrel',
  },
  pick: null,
  lastPlayers: null,
};
window.__game = G; // handy for debugging and tests

const screens = ['title', 'setup', 'pick', 'controls', 'help', 'pause', 'over'];
function show(name) {
  for (const s of screens) $(`#screen-${s}`).classList.toggle('hidden', s !== name);
}

// ---------------------------------------------------------------------------
// Demo battle that plays behind the menus

function newDemo() {
  const sim = new Sim();
  const ids = shuffle(SHIP_IDS);
  sim.spawnShip(0, ids[0]);
  sim.spawnShip(1, ids[1]);
  return { sim, ais: [new AI(0, 'hard'), new AI(1, 'hard')], respawn: [0, 0] };
}

function stepDemo(dt) {
  const d = G.demo;
  for (let side = 0; side < 2; side++) {
    if (!d.sim.ships[side]) {
      d.respawn[side] += dt;
      if (d.respawn[side] > 2.6) {
        d.respawn[side] = 0;
        const other = d.sim.ships[1 - side];
        const choices = SHIP_IDS.filter((id) => !other || id !== other.def.id);
        d.sim.spawnShip(side, pick(choices));
        d.ais[side] = new AI(side, 'hard');
      }
    }
  }
  stepSim(d.sim, d.ais, dt, false);
}

// ---------------------------------------------------------------------------
// Simulation stepping

const STEP = 1 / 120;
let acc = 0;
function stepSim(sim, ais, dt, humans) {
  acc += dt;
  let n = 0;
  while (acc >= STEP && n < 12) {
    for (let side = 0; side < 2; side++) {
      const s = sim.ships[side];
      if (!s) continue;
      if (humans && G.match.players[side] === 'human') {
        const k = input.state(side);
        if (side === 0 && touch && touch.visible) {
          const t = touch.state(s);
          for (const a of ACTIONS) k[a] = k[a] || t[a];
        }
        Object.assign(s.ctrl, k);
      }
      else if (ais[side]) ais[side].update(sim, STEP);
    }
    sim.step(STEP);
    acc -= STEP;
    n++;
  }
  if (n === 12) acc = 0;
}

// ---------------------------------------------------------------------------
// Title

// Full screen. Android and iPad browsers support the Fullscreen API. iPhone Safari only
// lets <video> go full screen, so there the button explains Add to Home Screen instead
// (the home-screen web app runs without Safari's toolbars).
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
function isStandalone() {
  return (
    navigator.standalone === true ||
    matchMedia('(display-mode: standalone)').matches ||
    matchMedia('(display-mode: fullscreen)').matches
  );
}
function fsApi() {
  const d = document;
  return !!(d.fullscreenEnabled || d.webkitFullscreenEnabled);
}
function isFullscreen() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement);
}
// Whether to offer a "Full screen" button at all.
function offerFullscreen() {
  return TOUCH && !isStandalone() && !isFullscreen();
}
function goFullscreen(onFallback) {
  const el = document.documentElement;
  const f = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!fsApi() || !f) {
    onFallback();
    return;
  }
  // Fall back to the Home Screen instructions if the request fails, throws, or (older
  // prefixed APIs return nothing) silently never happens.
  let settled = false;
  const fail = () => {
    if (settled || isFullscreen()) return;
    settled = true;
    onFallback();
  };
  setTimeout(fail, 1500);
  let req;
  try {
    req = f.call(el, { navigationUI: 'hide' });
  } catch {
    fail();
    return;
  }
  Promise.resolve(req)
    .then(() => {
      if (!isFullscreen()) return;
      settled = true;
      // phones play in landscape; Android allows locking it while full screen
      if (Math.min(screen.width, screen.height) < 600 && screen.orientation && screen.orientation.lock) {
        screen.orientation.lock('landscape').catch(() => {});
      }
    })
    .catch(fail);
}
function onFullscreenChange() {
  if (G.state === 'title') renderTitle();
  const inMatch = G.match && ['battle', 'roundOver', 'pick'].includes(G.state);
  if (G.paused && !$('#screen-pause').classList.contains('hidden')) setPaused(true); // refresh the button
  // leaving full screen mid-match (e.g. Android's back swipe) is usually an accident
  else if (!isFullscreen() && inMatch && !G.paused) setPaused(true);
}
document.addEventListener('fullscreenchange', onFullscreenChange);
document.addEventListener('webkitfullscreenchange', onFullscreenChange);

// The first time the game opens in a browser that can't go full screen (iPhone Safari),
// show the Home Screen steps without waiting for the player to find the button.
const TIP_KEY = STORE.fsTip;
function maybeShowInstallTip() {
  if (!offerFullscreen() || fsApi()) return;
  try {
    if (localStorage.getItem(TIP_KEY)) return;
    localStorage.setItem(TIP_KEY, '1');
  } catch {
    return;
  }
  G.state = 'help';
  openInstall(toTitle);
}

const SHARE_ICON = `<svg class="ios-share" viewBox="0 0 20 24" aria-label="Share"><path d="M10 15V2M5.5 6.5 10 2l4.5 4.5M6.5 10H4v12h12V10h-2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function openInstall(back) {
  const steps = IOS
    ? `<ol class="install-steps">
        <li>Tap <b>Share</b> ${SHARE_ICON} in Safari's toolbar. (If you only see <b>•••</b>, tap that first.)</li>
        <li>Choose <b>Add to Home Screen</b>. Scroll down the list if you don't see it. If there's an <b>Open as Web App</b> switch, leave it on.</li>
        <li>Start Space Out of Control from the new icon on your Home Screen.</li>
      </ol>`
    : `<ol class="install-steps">
        <li>Open your browser's menu.</li>
        <li>Choose <b>Add to Home Screen</b> or <b>Install app</b>.</li>
        <li>Start Space Out of Control from the new icon.</li>
      </ol>`;
  $('#screen-help').innerHTML = `
    <div class="panel doc-box install-box">
      <h2>Play full screen</h2>
      <p class="muted">${
        IOS ? "Safari on iPhone can't hide its toolbars for a web game." : "This browser can't switch a web page to full screen."
      } Add Space Out of Control to your Home Screen instead and it opens like an app, using the whole screen.</p>
      ${steps}
      <div class="btn-row"><button class="btn primary" data-back>OK</button></div>
    </div>`;
  $('#screen-help').querySelector('[data-back]').addEventListener('click', () => {
    audio.play('ui');
    back();
  });
  show('help');
}

// Title logo: "SPACE" big, and "OUT OF CONTROL" with every letter knocked a little askew
// and slowly drifting (see .logo .l2 in index.html).
const LOGO = (() => {
  const tilt = [-9, 5, -4, 0, 7, -6, 0, 4, -10, 3, 7, -5, 9, -3];
  const letters = [...'OUT OF CONTROL']
    .map((c, i) =>
      c === ' '
        ? '<i></i>'
        : `<b style="--r:${tilt[i]}deg;--y:${((i * 7) % 5) / 2 - 1};--t:${(4 + (i % 4) * 0.7).toFixed(1)}s;--d:-${((i * 0.83) % 4).toFixed(2)}s">${c}</b>`,
    )
    .join('');
  return `<span class="l1">SPACE</span><span class="l2" aria-hidden="true">${letters}</span>`;
})();

function renderTitle() {
  const menu = TOUCH
    ? `<button class="btn primary" data-go="1p">Play <small>you vs the computer</small></button>
      <button class="btn" data-go="cpu">Watch <small>CPU vs CPU</small></button>
      <div class="menu-row">
        <button class="btn small" data-go="controls">Settings</button>
        <button class="btn small" data-go="help">How to play</button>
      </div>
      ${offerFullscreen() ? '<button class="btn small" data-go="fs">Full screen</button>' : ''}`
    : `<button class="btn primary" data-go="1p">1 Player <small>you vs the computer</small></button>
      <button class="btn" data-go="2p">2 Players <small>same keyboard</small></button>
      <button class="btn" data-go="cpu">Watch <small>CPU vs CPU</small></button>
      <div class="menu-row">
        <button class="btn small" data-go="controls">Controls</button>
        <button class="btn small" data-go="help">How to play</button>
      </div>`;
  $('#screen-title').innerHTML = `
    <div class="logo" role="img" aria-label="Space Out of Control">${LOGO}</div>
    <div class="tag">Fleet vs fleet starship duels</div>
    <div class="menu">${menu}</div>
    <div class="footer kbd-only">ESC pause · M mute sound</div>`;
  $('#screen-title').querySelectorAll('[data-go]').forEach((b) =>
    b.addEventListener('click', () => {
      audio.init();
      audio.play('select');
      const go = b.dataset.go;
      if (go === '1p') openSetup(['human', 'cpu']);
      else if (go === '2p') openSetup(['human', 'human']);
      else if (go === 'cpu') openSetup(['cpu', 'cpu']);
      else if (go === 'controls') openControls();
      else if (go === 'help') openHelp();
      else if (go === 'fs') {
        goFullscreen(() => {
          if (G.state !== 'title') return; // player already moved on
          G.state = 'help';
          openInstall(toTitle);
        });
      }
    }),
  );
}

function toTitle() {
  G.state = 'title';
  G.paused = false;
  G.match = null;
  if (!G.demo) G.demo = newDemo();
  $('#hud').classList.add('hidden');
  $('#banner').innerHTML = '';
  view.clearTransient();
  renderTitle();
  show('title');
  $('#hint').textContent = '';
}

// ---------------------------------------------------------------------------
// Fleet setup

function randomFleet(n) {
  const ids = shuffle(SHIP_IDS);
  const out = [];
  for (let i = 0; i < n; i++) out.push(ids[i % ids.length]);
  return out;
}

// Against the computer its fleet is a secret: it picks its own (without looking at yours)
// when you launch, and you first see it on the ship-select screen. Not in CPU-vs-CPU games
// (you're watching) or 2-player games.
function secretSide(players, side) {
  return players[side] === 'cpu' && players[1 - side] === 'human';
}

function openSetup(players) {
  const S = G.setup;
  if (players) S.players = players.slice();
  if (TOUCH && S.players[1] !== 'cpu') S.players = ['human', 'cpu'];
  for (let s = 0; s < 2; s++) {
    if (S.fleets[s].length === 0) S.fleets[s] = randomFleet(S.size);
    S.fleets[s] = S.fleets[s].slice(0, S.size);
  }
  G.state = 'setup';
  renderSetup();
  show('setup');
}

function shipInfoHTML(id, side = 0) {
  const d = SHIPS[id];
  const bars = statBars(d);
  const names = (arr) => arr.map((x) => SHIPS[x].name).join(', ');
  return `
    <div class="info-top">
      <img src="${thumb(id, side)}" alt="">
      <div>
        <div class="nm">${d.name}</div>
        <div class="cl">${d.cls}</div>
      </div>
    </div>
    <p>${d.blurb}</p>
    <div class="stats">
      ${Object.entries(bars)
        .map(([k, v]) => `<span>${k}</span><div class="stat"><i style="width:${Math.round(Math.min(1, v) * 100)}%"></i></div>`)
        .join('')}
    </div>
    <div class="weap"><span class="k">Main</span><b>${d.primary.name}</b><div>${d.primary.desc}</div></div>
    <div class="weap"><span class="k">Special</span><b>${d.special.name}</b><div>${d.special.desc}</div></div>
    <div class="chips"><span class="label">Strong vs</span>${d.strong.map((x) => `<span class="chip good">${SHIPS[x].name}</span>`).join('')}</div>
    <div class="chips"><span class="label">Weak vs</span>${d.weak.map((x) => `<span class="chip bad">${SHIPS[x].name}</span>`).join('')}</div>
    <div class="muted" style="font-size:11px">Hull ${d.hull} · Energy ${d.energy} · Speed ${d.maxSpeed}</div>`;
}

function renderSetup() {
  const S = G.setup;
  const secretCol = (side) => `
      <div class="panel side-col s${side} secret">
        <div class="side-head">
          <div class="who ${side ? 'p2c' : 'p1c'}">${TOUCH ? 'Computer' : `Player ${side + 1}`}</div>
          <div class="seg kbd-only" data-side="${side}">
            <button data-type="human">Human</button>
            <button data-type="cpu" class="on">CPU</button>
          </div>
        </div>
        <div class="label">Fleet · ${S.size} ${S.size === 1 ? 'ship' : 'ships'}</div>
        <div class="slots">${'<div class="slot secret"><b>?</b><span>Hidden</span></div>'.repeat(S.size)}</div>
        <div class="secret-note">
          <b>The computer's fleet is secret</b>
          <span>It picks its own ships when you launch. You'll see them on the ship-select screen.</span>
        </div>
      </div>`;
  const col = (side) => {
    if (secretSide(S.players, side)) return secretCol(side);
    const fleet = S.fleets[side];
    const slots = [];
    for (let i = 0; i < S.size; i++) {
      const id = fleet[i];
      slots.push(
        id
          ? `<div class="slot filled" data-side="${side}" data-slot="${i}" title="Remove"><img src="${thumb(id, side)}"><span>${SHIPS[id].name}</span></div>`
          : `<div class="slot" data-side="${side}" data-slot="${i}">empty</div>`,
      );
    }
    return `
      <div class="panel side-col s${side}">
        <div class="side-head">
          <div class="who ${side ? 'p2c' : 'p1c'}">${TOUCH ? (S.players[side] === 'cpu' ? 'Computer' : 'You') : `Player ${side + 1}`}</div>
          <div class="seg kbd-only" data-side="${side}">
            <button data-type="human" class="${S.players[side] === 'human' ? 'on' : ''}">Human</button>
            <button data-type="cpu" class="${S.players[side] === 'cpu' ? 'on' : ''}">CPU</button>
          </div>
        </div>
        <div class="label">Fleet · ${fleet.length}/${S.size}</div>
        <div class="slots">${slots.join('')}</div>
        <div class="label">Add a ship</div>
        <div class="roster">
          ${SHIP_IDS.map(
            (id) => `<div class="card" data-side="${side}" data-add="${id}">
              <img src="${thumb(id, side)}"><div class="nm">${SHIPS[id].name}</div><div class="cl">${SHIPS[id].cls}</div></div>`,
          ).join('')}
        </div>
        <div class="row-btns">
          <button class="btn small" data-rand="${side}">Random</button>
          <button class="btn small" data-clear="${side}">Clear</button>
        </div>
      </div>`;
  };
  const ready = [0, 1].every((side) => secretSide(S.players, side) || S.fleets[side].length > 0);
  $('#screen-setup').innerHTML = `
    <div class="setup">
      ${col(0)}
      <div class="panel info">
        <div id="info-body">${shipInfoHTML(S.info)}</div>
        <div class="opts">
          <div class="opt-row"><span class="label">Fleet size</span>
            <span class="stepper"><button data-size="-1">−</button><b>${S.size}</b><button data-size="1">+</button></span></div>
          <div class="opt-row"><span class="label">CPU skill</span>
            <span class="seg" id="lvl">
              ${['easy', 'normal', 'hard'].map((l) => `<button data-lvl="${l}" class="${S.level === l ? 'on' : ''}">${l}</button>`).join('')}
            </span></div>
          <div class="btn-row">
            <button class="btn" data-back>Back</button>
            <button class="btn primary" data-launch ${ready ? '' : 'disabled'}>Launch battle ▸</button>
          </div>
        </div>
      </div>
      ${col(1)}
    </div>`;
  const root = $('#screen-setup');
  root.querySelectorAll('[data-add]').forEach((el) => {
    el.addEventListener('mouseenter', () => {
      S.info = el.dataset.add;
      $('#info-body').innerHTML = shipInfoHTML(S.info, +el.dataset.side);
    });
    el.addEventListener('click', () => {
      const side = +el.dataset.side;
      S.info = el.dataset.add;
      if (S.fleets[side].length < S.size) {
        S.fleets[side].push(el.dataset.add);
        audio.play('ui');
        renderSetup();
      } else {
        $('#info-body').innerHTML = shipInfoHTML(S.info, side);
      }
    });
  });
  root.querySelectorAll('.slot.filled').forEach((el) =>
    el.addEventListener('click', () => {
      S.fleets[+el.dataset.side].splice(+el.dataset.slot, 1);
      audio.play('ui');
      renderSetup();
    }),
  );
  root.querySelectorAll('.seg[data-side] button').forEach((b) =>
    b.addEventListener('click', () => {
      S.players[+b.parentElement.dataset.side] = b.dataset.type;
      audio.play('ui');
      renderSetup();
    }),
  );
  root.querySelectorAll('[data-lvl]').forEach((b) =>
    b.addEventListener('click', () => {
      S.level = b.dataset.lvl;
      audio.play('ui');
      renderSetup();
    }),
  );
  root.querySelectorAll('[data-size]').forEach((b) =>
    b.addEventListener('click', () => {
      const n = Math.max(1, Math.min(10, S.size + +b.dataset.size));
      if (n !== S.size) {
        const grow = n > S.size;
        S.size = n;
        for (let s = 0; s < 2; s++) {
          if (grow && S.fleets[s].length === n - 1) S.fleets[s].push(pick(SHIP_IDS));
          S.fleets[s] = S.fleets[s].slice(0, n);
        }
        audio.play('ui');
        renderSetup();
      }
    }),
  );
  root.querySelectorAll('[data-rand]').forEach((b) =>
    b.addEventListener('click', () => {
      S.fleets[+b.dataset.rand] = randomFleet(S.size);
      audio.play('ui');
      renderSetup();
    }),
  );
  root.querySelectorAll('[data-clear]').forEach((b) =>
    b.addEventListener('click', () => {
      S.fleets[+b.dataset.clear] = [];
      audio.play('ui');
      renderSetup();
    }),
  );
  root.querySelector('[data-back]').addEventListener('click', () => {
    audio.play('ui');
    toTitle();
  });
  root.querySelector('[data-launch]').addEventListener('click', () => {
    audio.play('select');
    const fleets = S.fleets.map((f, side) => (secretSide(S.players, side) ? randomFleet(S.size) : f));
    startMatch(fleets, S.players, S.level);
  });
}

// ---------------------------------------------------------------------------
// Match flow

function startMatch(fleets, players, level) {
  G.match = new Match(fleets, players.slice(), level);
  G.lastPlayers = players.slice();
  G.sim = new Sim();
  G.ais = [null, null];
  G.paused = false;
  view.clearTransient();
  acc = 0;
  enterPick();
}

function enterPick() {
  const M = G.match;
  G.state = 'pick';
  const need = [M.needsPick(0), M.needsPick(1)];
  G.pick = {
    need,
    locked: [!need[0], !need[1]],
    cursor: [0, 0],
    cpuT: [rand(0.7, 1.3), rand(0.9, 1.5)],
    startT: 0.4,
    // first pick of the match: the computer's secret fleet flips over, card by card
    reveal: [0, 1].map((side) => M.round === 0 && secretSide(M.players, side)),
  };
  for (let s = 0; s < 2; s++) {
    if (G.pick.reveal[s]) G.pick.cpuT[s] += REVEAL.delay + REVEAL.step * M.fleets[s].length + 0.2;
  }
  // start the cursor on the first ship still alive
  for (let s = 0; s < 2; s++) {
    const i = M.fleets[s].findIndex((f) => f.alive);
    G.pick.cursor[s] = Math.max(0, i);
  }
  $('#hud').classList.add('hidden');
  renderPick();
  show('pick');
  $('#hint').textContent = 'ESC pause · M mute';
}

const REVEAL = { delay: 0.25, step: 0.09 }; // seconds; matches .pcard.reveal in index.html

function moveCursor(side, dir) {
  const M = G.match;
  const n = M.fleets[side].length;
  let c = G.pick.cursor[side];
  for (let k = 0; k < n; k++) {
    c = (c + dir + n) % n;
    if (M.fleets[side][c].alive) break;
  }
  G.pick.cursor[side] = c;
  audio.play('ui');
  renderPick();
}

function lockPick(side, idx) {
  const M = G.match;
  if (G.pick.locked[side] || !M.fleets[side][idx] || !M.fleets[side][idx].alive) return;
  G.pick.cursor[side] = idx;
  G.pick.locked[side] = true;
  M.active[side] = idx;
  audio.play('select');
  renderPick();
}

// On touch devices it's always you vs the computer, so name the sides that way.
function sideName(side) {
  if (!TOUCH || !G.match) return `Player ${side + 1}`;
  return G.match.players[side] === 'cpu' ? (G.match.players[0] === 'cpu' ? `CPU ${side + 1}` : 'Computer') : 'You';
}

function heldShip(side) {
  const s = G.sim && G.sim.ships[side];
  return s && !s.dead ? s : null;
}

function renderPick() {
  const M = G.match;
  const P = G.pick;
  const keys = (side, a) => input.bindings[side][a].map((c) => `<kbd>${keyName(c)}</kbd>`)[0];
  const sideHTML = (side) => {
    const team = side ? 'p2c' : 'p1c';
    const isCpu = M.players[side] === 'cpu';
    const held = heldShip(side);
    if (!P.need[side]) {
      return `<div class="panel pick-side s${side}">
        <div class="pick-head"><span class="who ${team}">${sideName(side)}</span><span class="st">Holding the field</span></div>
        <div class="holding">
          <img src="${thumb(held.def.id, side)}">
          <div><div class="big">${held.def.name}</div>
          <div class="muted">Hull ${held.hull} / ${held.def.hull} · ${M.alive(side) - 1} in reserve</div></div>
        </div></div>`;
    }
    const enemy = heldShip(1 - side);
    const enemyId = enemy ? enemy.def.id : null;
    // while you're still choosing, don't show which ship the computer has picked
    const hideChoice = isCpu && secretSide(M.players, side) && P.need[1 - side] && !P.locked[1 - side];
    const reveal = P.reveal[side];
    const cards = M.fleets[side]
      .map((f, i) => {
        const d = SHIPS[f.id];
        let tag = '';
        if (enemyId && f.alive) {
          if (d.strong.includes(enemyId)) tag = `<span class="tag good">COUNTER</span>`;
          else if (d.weak.includes(enemyId)) tag = `<span class="tag bad">RISKY</span>`;
        }
        const mark = !hideChoice && i === P.cursor[side];
        const cls = ['pcard', f.alive ? '' : 'dead', mark && f.alive ? 'cur' : '', mark && P.locked[side] ? 'locked' : '', reveal ? 'reveal' : ''];
        return `<div class="${cls.join(' ')}" data-side="${side}" data-i="${i}"${reveal ? ` style="--i:${i}"` : ''}>${tag}
          <img src="${thumb(f.id, side)}"><div class="nm">${d.name}</div><div class="cl">${d.cls}</div></div>`;
      })
      .join('');
    let status;
    if (P.locked[side]) status = `<span class="ready">READY</span>`;
    else if (isCpu) status = `<span class="st">CPU choosing…</span>`;
    else status = `<span class="st">Choose your ship</span>`;
    const help = isCpu
      ? hideChoice
        ? `<div class="pick-help">Its pick stays hidden until you choose yours</div>`
        : ''
      : TOUCH
        ? `<div class="pick-help">Tap a ship to launch it</div>`
        : `<div class="pick-help">${keys(side, 'left')} ${keys(side, 'right')} choose · ${keys(side, 'fire')} launch · ${keys(side, 'special')} random · or click</div>`;
    return `<div class="panel pick-side s${side}">
      <div class="pick-head"><span class="who ${team}">${sideName(side)}</span>${status}</div>
      <div class="pick-cards">${cards}</div>${help}</div>`;
  };
  const roundNo = M.round + 1;
  $('#screen-pick').innerHTML = `
    <div class="pick-title">Round ${roundNo} · Select ships</div>
    <div class="pick-wrap">${sideHTML(0)}${sideHTML(1)}</div>`;
  P.reveal = [false, false]; // animate once; later re-renders show the cards as they are
  $('#screen-pick')
    .querySelectorAll('.pcard')
    .forEach((el) =>
      el.addEventListener('click', () => {
        audio.init();
        const side = +el.dataset.side;
        if (M.players[side] === 'human') lockPick(side, +el.dataset.i);
      }),
    );
}

function updatePick(dt) {
  const M = G.match;
  const P = G.pick;
  for (let side = 0; side < 2; side++) {
    if (P.locked[side]) continue;
    if (M.players[side] === 'cpu') {
      P.cpuT[side] -= dt;
      if (P.cpuT[side] <= 0) {
        const choices = M.fleets[side].map((f, i) => ({ ...f, idx: i })).filter((f) => f.alive);
        const enemy = heldShip(1 - side);
        const c = aiPickShip(choices, enemy ? enemy.def.id : null, M.level);
        lockPick(side, c.idx);
      }
    } else {
      if (input.pressed(side, 'left')) moveCursor(side, -1);
      if (input.pressed(side, 'right')) moveCursor(side, 1);
      if (input.pressed(side, 'fire') || input.pressed(side, 'thrust')) lockPick(side, P.cursor[side]);
      else if (input.pressed(side, 'special')) {
        const alive = M.fleets[side].map((f, i) => (f.alive ? i : -1)).filter((i) => i >= 0);
        lockPick(side, pick(alive));
      }
    }
  }
  if (P.locked[0] && P.locked[1]) {
    P.startT -= dt;
    if (P.startT <= 0) startRound();
  }
}

function startRound() {
  const M = G.match;
  const sim = G.sim;
  M.round++;
  sim.resetRound();
  for (let side = 0; side < 2; side++) {
    if (G.pick.need[side]) {
      sim.spawnShip(side, M.fleets[side][M.active[side]].id);
    }
    G.ais[side] = M.players[side] === 'cpu' ? new AI(side, M.level) : null;
  }
  view.clearTransient();
  G.state = 'battle';
  show(null);
  buildHud();
  $('#hud').classList.remove('hidden');
  layoutT = 0; // re-measure the HUD for the camera next frame
  sendDiag('battle');
  const [a, b] = sim.ships;
  banner(`Round ${M.round}`, `${a.def.name}  vs  ${b.def.name}`, '#e6ecff');
  acc = 0;
}

function onShipDestroyed(e) {
  if (!G.match) return;
  const M = G.match;
  M.shipDestroyed(e.side);
  const other = G.sim.ships[1 - e.side];
  if (G.state === 'battle') {
    G.state = 'roundOver';
    G.roundT = ROUND_OVER_DELAY;
  } else if (G.state === 'roundOver') {
    G.roundT = Math.max(G.roundT, 1.6);
  }
  G.slow = 1.1;
  const dead = SHIPS[e.defId].name;
  const holder = sideName(1 - e.side);
  if (other) banner(`${dead} destroyed`, `${holder} ${holder === 'You' ? 'hold' : 'holds'} the field`, TEAM[1 - e.side].css);
  else banner(`${dead} destroyed`, 'Mutual destruction!', '#ffd28a');
  buildHud();
}

function endRound() {
  const M = G.match;
  const r = M.result();
  if (r !== null) gameOver(r);
  else enterPick();
}

function gameOver(result) {
  G.state = 'over';
  const M = G.match;
  $('#hud').classList.add('hidden');
  const title =
    result === 'draw'
      ? `<div class="win" style="color:#ffd28a">DRAW</div>`
      : `<div class="win" style="color:${TEAM[result].css}">${
          sideName(result) === 'You' ? 'YOU WIN' : `${sideName(result).toUpperCase()} WINS`
        }</div>`;
  const who = (s) => (M.players[s] === 'cpu' ? 'CPU' : 'Human');
  $('#screen-over').innerHTML = `
    <div class="panel over-box">
      <div class="label">Melee complete · ${M.round} round${M.round === 1 ? '' : 's'}</div>
      ${title}
      <div class="over-stats">
        <span class="h"></span><span class="h p1c">${TOUCH ? sideName(0) : `P1 · ${who(0)}`}</span><span class="h p2c">${TOUCH ? sideName(1) : `P2 · ${who(1)}`}</span>
        <span>Ships remaining</span><span class="v">${M.alive(0)} / ${M.fleets[0].length}</span><span class="v">${M.alive(1)} / ${M.fleets[1].length}</span>
        <span>Kills</span><span class="v">${M.kills[0]}</span><span class="v">${M.kills[1]}</span>
        <span>Damage dealt</span><span class="v">${Math.round(M.damage[0])}</span><span class="v">${Math.round(M.damage[1])}</span>
      </div>
      <div class="btn-row">
        <button class="btn primary" data-a="again">Rematch <kbd class="kbd-only">Enter</kbd></button>
        <button class="btn" data-a="setup">Change fleets</button>
        <button class="btn" data-a="menu">Main menu</button>
      </div>
    </div>`;
  $('#screen-over')
    .querySelectorAll('[data-a]')
    .forEach((b) => b.addEventListener('click', () => overAction(b.dataset.a)));
  show('over');
  audio.play('fanfare');
}

function overAction(a) {
  audio.play('select');
  const M = G.match;
  if (a === 'again') startMatch(M.fleetIds, M.players, M.level);
  else if (a === 'setup') {
    G.sim = null;
    openSetup();
  } else {
    G.sim = null;
    toTitle();
  }
}

// ---------------------------------------------------------------------------
// HUD

let hudEls = null;
function buildHud() {
  const M = G.match;
  const sim = G.sim;
  let html = '';
  for (let side = 0; side < 2; side++) {
    const s = sim.ships[side];
    const fleet = M.fleets[side]
      .map(
        (f, i) =>
          `<span class="${f.alive ? '' : 'dead'} ${i === M.active[side] ? 'cur' : ''}" style="background-image:url(${thumb(f.id, side)})" title="${SHIPS[f.id].name}"></span>`,
      )
      .join('');
    const d = s ? s.def : null;
    html += `<div class="hud-panel s${side}">
      <div class="hud-top">
        <img src="${d ? thumb(d.id, side) : ''}">
        <div>
          <div class="hud-who ${side ? 'p2c' : 'p1c'}">${TOUCH ? sideName(side) : `Player ${side + 1}${M.players[side] === 'cpu' ? ' · CPU' : ''}`}</div>
          <div class="hud-name">${d ? d.name : '—'}</div>
          <div class="hud-cls">${d ? d.cls : 'destroyed'}</div>
        </div>
      </div>
      <div class="bar-row"><span>HULL</span><div class="bar hull" style="--segs:${d ? d.hull : 10}"><i></i></div><b class="hv">0</b></div>
      <div class="bar-row"><span>ENERGY</span><div class="bar energy" style="--segs:${d ? d.energy : 10}"><i></i></div><b class="ev">0</b></div>
      <div class="hud-status"></div>
      <div class="hud-fleet">${fleet}</div>
    </div>`;
  }
  html += `<button class="hud-pause" aria-label="Pause">❚❚</button>`;
  $('#hud').innerHTML = html;
  $('#hud .hud-pause').addEventListener('click', () => {
    audio.init();
    if (G.state === 'battle' || G.state === 'roundOver') setPaused(true);
  });
  hudEls = [0, 1].map((side) => {
    const p = $(`#hud .hud-panel.s${side}`);
    return {
      hull: p.querySelector('.bar.hull'),
      hullI: p.querySelector('.bar.hull i'),
      energyI: p.querySelector('.bar.energy i'),
      hv: p.querySelector('.hv'),
      ev: p.querySelector('.ev'),
      status: p.querySelector('.hud-status'),
      last: {},
    };
  });
}

function updateHud() {
  if (!hudEls || !G.sim) return;
  for (let side = 0; side < 2; side++) {
    const s = G.sim.ships[side];
    const el = hudEls[side];
    const hull = s ? s.hull : 0;
    const max = s ? s.def.hull : 1;
    const en = s ? Math.floor(s.energy) : 0;
    const emax = s ? s.def.energy : 1;
    let status = '';
    if (s) {
      if (s.disabled > 0) status = '⚡ SYSTEMS DISABLED';
      else if (s.phased) status = '◈ PHASED';
      else if (s.energy < Math.min(s.def.primary.cost, s.def.special.cost)) status = 'LOW ENERGY';
    }
    const L = el.last;
    if (L.hull !== hull || L.max !== max) {
      el.hullI.style.width = `${(hull / max) * 100}%`;
      el.hv.textContent = hull;
      el.hull.classList.toggle('low', hull / max <= 0.3);
      L.hull = hull;
      L.max = max;
    }
    if (L.en !== en) {
      el.energyI.style.width = `${(en / emax) * 100}%`;
      el.ev.textContent = en;
      L.en = en;
    }
    if (L.status !== status) {
      el.status.textContent = status;
      L.status = status;
    }
  }
}

function banner(text, sub, color) {
  const b = $('#banner');
  b.innerHTML = `<div class="b" style="color:${color}">${text}<span class="sub">${sub || ''}</span></div>`;
}

// ---------------------------------------------------------------------------
// Pause, controls, help

function setPaused(p) {
  G.paused = p;
  if (p) {
    $('#screen-pause').innerHTML = `
      <div class="panel pause-box">
        <h2>Paused</h2>
        <div class="btn-row">
          <button class="btn primary" data-p="resume">Resume <kbd class="kbd-only">Esc</kbd></button>
          <button class="btn" data-p="controls">${TOUCH ? 'Settings' : 'Controls'}</button>
          ${offerFullscreen() && fsApi() ? '<button class="btn" data-p="fs">Full screen</button>' : ''}
          <button class="btn" data-p="quit">Quit match</button>
        </div>
      </div>`;
    $('#screen-pause')
      .querySelectorAll('[data-p]')
      .forEach((b) =>
        b.addEventListener('click', () => {
          const a = b.dataset.p;
          if (a === 'resume') setPaused(false);
          else if (a === 'controls') openControls(true);
          else if (a === 'fs') goFullscreen(() => {});
          else {
            G.paused = false;
            G.sim = null;
            toTitle();
          }
        }),
      );
    show('pause');
  } else {
    show(G.state === 'pick' ? 'pick' : null);
  }
}

let controlsFromPause = false;
function openControls(fromPause = false) {
  controlsFromPause = fromPause;
  if (!fromPause) G.state = 'controls';
  renderControls();
  show('controls');
}

function renderTouchSettings() {
  const seg = (key, opts) =>
    `<span class="seg">${opts
      .map(([v, label]) => `<button data-set="${key}" data-v="${v}" class="${String(settings[key]) === String(v) ? 'on' : ''}">${label}</button>`)
      .join('')}</span>`;
  $('#screen-controls').innerHTML = `
    <div class="panel doc-box" style="max-width:640px">
      <h2>Settings</h2>
      <div class="set-row"><div><b>Control style</b><div class="set-desc">${
        settings.scheme === 'stick'
          ? 'Stick: drag anywhere on the left half. Your ship turns to face your thumb and thrusts when you push past halfway.'
          : 'Buttons: ◀ ▶ rotate, ▲ thrust. Rock your thumb between them to turn while thrusting.'
      }</div></div>${seg('scheme', [['stick', 'Stick'], ['pad', 'Buttons']])}</div>
      <div class="set-row"><div><b>Layout</b><div class="set-desc">Which thumb gets Fire and Special.</div></div>${seg('lefty', [[false, 'Fire on right'], [true, 'Fire on left']])}</div>
      <div class="set-row"><div><b>Sound</b><div class="set-desc">On iPhone, the ring/silent switch can also mute game sound.</div></div>${seg('sound', [[true, 'On'], [false, 'Off']])}</div>
      <div class="btn-row" style="margin-top:16px"><button class="btn primary" data-back>Done</button></div>
    </div>`;
  const root = $('#screen-controls');
  root.querySelectorAll('[data-set]').forEach((b) =>
    b.addEventListener('click', () => {
      const key = b.dataset.set;
      const v = b.dataset.v;
      if (key === 'sound') {
        if ((v === 'true') === audio.muted) audio.toggleMute();
        settings.sound = !audio.muted;
      } else {
        settings[key] = key === 'lefty' ? v === 'true' : v;
        saveSettings(settings);
        touch.apply();
      }
      audio.play('ui');
      renderTouchSettings();
    }),
  );
  root.querySelector('[data-back]').addEventListener('click', closeControls);
}

function renderControls(listening = null) {
  if (TOUCH) {
    settings.sound = !audio.muted;
    renderTouchSettings();
    return;
  }
  const table = (side) => `
    <div class="ctl-table">
      <div class="who ${side ? 'p2c' : 'p1c'}">Player ${side + 1}</div>
      ${ACTIONS.map(
        (a) => `<div class="ctl-row"><span>${ACTION_LABELS[a]}</span>
          <button data-side="${side}" data-act="${a}" class="${listening && listening.side === side && listening.act === a ? 'listening' : ''}">
            ${listening && listening.side === side && listening.act === a ? 'press a key…' : input.bindings[side][a].map(keyName).join(' / ')}
          </button></div>`,
      ).join('')}
    </div>`;
  $('#screen-controls').innerHTML = `
    <div class="panel doc-box">
      <h2>Controls</h2>
      <p class="muted">Each player has five controls: thrust, rotate left, rotate right, main weapon and special ability.
      Click a key to rebind it. Hold the weapon keys to keep firing.</p>
      <div class="ctl-grid">${table(0)}${table(1)}</div>
      <p class="muted">Global: <kbd>Esc</kbd> pause · <kbd>M</kbd> mute. In the ship picker use your rotate keys to choose and your weapon key to launch.<br>
      Tip: some keyboards can't register many keys at once ("ghosting"). If a combination doesn't respond, try rebinding to other keys.</p>
      <div class="btn-row">
        <button class="btn" data-reset>Reset to defaults</button>
        <button class="btn primary" data-back>Done</button>
      </div>
    </div>`;
  const root = $('#screen-controls');
  root.querySelectorAll('[data-act]').forEach((b) =>
    b.addEventListener('click', () => {
      const side = +b.dataset.side;
      const act = b.dataset.act;
      renderControls({ side, act });
      input.capture = (code) => {
        if (code !== 'Escape') input.bind(side, act, code);
        audio.play('ui');
        renderControls();
      };
    }),
  );
  root.querySelector('[data-reset]').addEventListener('click', () => {
    input.reset();
    audio.play('ui');
    renderControls();
  });
  root.querySelector('[data-back]').addEventListener('click', closeControls);
}

function closeControls() {
  input.capture = null;
  audio.play('ui');
  if (controlsFromPause) setPaused(true);
  else toTitle();
}

function openHelp() {
  G.state = 'help';
  const k = (side, a) => input.bindings[side][a].map((c) => `<kbd>${keyName(c)}</kbd>`)[0];
  $('#screen-help').innerHTML = `
    <div class="panel doc-box">
      <h2>How to play</h2>
      <p>Each side brings a <b>fleet</b> of ships. Every round, each player picks a ship and they fight one-on-one in a
      wrap-around arena with a planet in the middle. The <b>winner stays on the field</b> with whatever damage it took; the loser
      picks the next ship from their fleet. When a side has no ships left, the other side wins the melee.</p>
      <ul>
        <li><b>Hull</b> is your health. <b>Energy</b> powers weapons and specials and recharges over time.</li>
        <li>Space has inertia: thrust to accelerate, then turn and thrust the other way to slow down.</li>
        <li>The planet's gravity pulls you in. Slingshot around it, but crashing into it hurts.</li>
        <li>Asteroids block shots. The arena wraps around at the edges.</li>
        <li>Ships counter each other like rock-paper-scissors, but good flying beats a bad matchup. After a loss, pick a
        ship marked <span class="chip good">counter</span> against the enemy that holds the field.</li>
      </ul>
      ${
        TOUCH
          ? `<p><b>Touch controls.</b> Right thumb: hold <b>FIRE</b> to shoot, tap or hold <b>SPECIAL</b>. Left thumb:
            <b>Stick</b> style: drag on the left half and your ship turns to face your thumb, then thrusts when you push past halfway.
            <b>Buttons</b> style: ◀ ▶ rotate, ▲ thrust. Change the style or swap sides in Settings. Tap ❚❚ to pause.</p>`
          : `<p>Player 1: ${k(0, 'thrust')} thrust · ${k(0, 'left')} / ${k(0, 'right')} rotate · ${k(0, 'fire')} weapon · ${k(0, 'special')} special<br>
      Player 2: ${k(1, 'thrust')} thrust · ${k(1, 'left')} / ${k(1, 'right')} rotate · ${k(1, 'fire')} weapon · ${k(1, 'special')} special</p>`
      }
      <div class="help-ships">
        ${SHIP_IDS.map((id) => {
          const d = SHIPS[id];
          return `<div class="help-ship"><img src="${thumb(id, 0)}"><div><b>${d.name}</b> · ${d.cls}<br>
            ${d.primary.name} / ${d.special.name}<br>
            <span style="color:#7df0b0">Beats ${d.strong.map((x) => SHIPS[x].name).join(', ')}</span><br>
            <span style="color:#ff9d9d">Fears ${d.weak.map((x) => SHIPS[x].name).join(', ')}</span></div></div>`;
        }).join('')}
      </div>
      <div class="btn-row"><button class="btn primary" data-back>Back</button></div>
    </div>`;
  $('#screen-help').querySelector('[data-back]').addEventListener('click', () => {
    audio.play('ui');
    toTitle();
  });
  show('help');
}

// ---------------------------------------------------------------------------
// Global keys

input.onKey((e) => {
  audio.init();
  if (e.code === 'KeyM' && !input.isBound('KeyM')) {
    const m = audio.toggleMute();
    banner(m ? 'Sound off' : 'Sound on', '', '#c8d4f8');
    return;
  }
  if (e.code === 'Escape') {
    if (G.state === 'battle' || G.state === 'roundOver' || G.state === 'pick') {
      if ($('#screen-controls').classList.contains('hidden')) setPaused(!G.paused);
      else closeControls();
    } else if (G.state === 'setup' || G.state === 'help') toTitle();
    else if (G.state === 'controls') closeControls();
    return;
  }
  if (G.state === 'over' && (e.code === 'Enter' || e.code === 'NumpadEnter')) overAction('again');
});
for (const ev of ['pointerdown', 'touchend', 'click']) window.addEventListener(ev, () => audio.init(), { passive: true });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('visibilitychange', () => {
  if (document.hidden && G.match && ['battle', 'roundOver', 'pick'].includes(G.state) && !G.paused) setPaused(true);
});

// ---------------------------------------------------------------------------
// Screen layout: tell the camera where the HUD panels, touch buttons and notch are, so it
// keeps ships out from under them.

let safeProbe = null;
function measureLayout() {
  if (!safeProbe) {
    safeProbe = document.createElement('div');
    safeProbe.style.cssText =
      'position:fixed;inset:0;visibility:hidden;pointer-events:none;' +
      'padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.appendChild(safeProbe);
  }
  const cs = getComputedStyle(safeProbe);
  const safe = {
    t: parseFloat(cs.paddingTop) || 0,
    r: parseFloat(cs.paddingRight) || 0,
    b: parseFloat(cs.paddingBottom) || 0,
    l: parseFloat(cs.paddingLeft) || 0,
  };
  const rects = (sel) =>
    [...document.querySelectorAll(sel)]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => [r.left, r.top, r.right, r.bottom]);
  const hudPanels = rects('#hud:not(.hidden) .hud-panel');
  const buttons = TOUCH ? rects('#touch:not(.hidden) .tc-btn, #touch:not(.hidden)[data-scheme="pad"] .tc-pad') : [];
  view.setLayout({ safe, hudPanels, panels: hudPanels.concat(buttons) });
}
let layoutT = 0;
window.addEventListener('resize', () => (layoutT = 0));

// Debug aid: report the screen sizes the game sees to the hosting server's log (only when
// served over http from its own host; nothing is sent for the single-file build). Helps
// diagnose layout problems on real phones. At most a few reports per session.
let diagLeft = 6;
let diagTimer = 0;
let diagLast = '';
function sendDiag(reason) {
  if (!/^https?:$/.test(location.protocol) || diagLeft <= 0 || !view) return;
  clearTimeout(diagTimer);
  diagTimer = setTimeout(() => {
    const vv = window.visualViewport;
    const c = $('#game');
    const s = view.safe;
    const ua = navigator.userAgent;
    const q = {
      dev: /iPhone/.test(ua) ? 'iphone' : IOS ? 'ipad' : /Android/.test(ua) ? 'android' : 'other',
      os: (ua.match(/OS (\d+[_\d]*)/) || ua.match(/Android [\d.]+/) || [''])[0],
      st: G.state,
      win: `${innerWidth}x${innerHeight}`,
      game: `${c.clientWidth}x${c.clientHeight}`,
      vv: vv ? `${Math.round(vv.width)}x${Math.round(vv.height)}@${vv.scale.toFixed(2)}+${Math.round(vv.offsetLeft)},${Math.round(vv.offsetTop)}` : '-',
      scr: `${screen.width}x${screen.height}`,
      dpr: devicePixelRatio,
      safe: [s.t, s.r, s.b, s.l].join(','),
      hud: Math.round(view.hudBottom),
      app: isStandalone() ? 1 : 0,
      fs: isFullscreen() ? 1 : 0,
    };
    const key = JSON.stringify(q);
    if (key === diagLast) return;
    diagLast = key;
    diagLeft--;
    fetch(`./diag?r=${reason}&${new URLSearchParams(q)}`, { cache: 'no-store' }).catch(() => {});
  }, 1500);
}
window.addEventListener('resize', () => sendDiag('resize'));

// If the page ever ends up zoomed in on iOS (pinch, or after a rotation), reset it:
// rewriting the viewport tag makes Safari re-apply initial-scale=1.
let zoomFixT = 0;
function fixZoom() {
  const vv = window.visualViewport;
  if (!vv || Math.abs(vv.scale - 1) < 0.02 || performance.now() < zoomFixT) return;
  zoomFixT = performance.now() + 1000;
  const meta = document.querySelector('meta[name="viewport"]');
  const c = meta.getAttribute('content');
  meta.setAttribute('content', c.replace('initial-scale=1,', 'initial-scale=1.0,'));
  setTimeout(() => meta.setAttribute('content', c), 50);
  window.scrollTo(0, 0);
  sendDiag('zoom');
}
if (window.visualViewport) window.visualViewport.addEventListener('resize', fixZoom);

// ---------------------------------------------------------------------------
// Main loop

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000) * (G.speed || 1);
  last = now;
  if (document.hidden) dt = 0;

  let sim = null;
  let simDt = dt;
  const inMatch = G.match && G.sim;
  // phone held upright: the rotate overlay is showing, so hold the game
  const blocked = TOUCH && portraitPhone.matches;

  if (!inMatch) {
    sim = G.demo.sim;
    stepDemo(dt);
    view.handleEvents(sim.takeEvents(), true); // menus run silent
  } else {
    sim = G.sim;
    if (G.paused || blocked) {
      simDt = 0;
    } else if (G.state === 'pick') {
      updatePick(dt);
      simDt = 0;
    } else if (G.state === 'battle' || G.state === 'roundOver') {
      if (G.slow > 0) {
        G.slow -= dt;
        G.timeScale = 0.3 + 0.7 * Math.max(0, 1 - G.slow / 1.1) ** 2;
      } else G.timeScale = 1;
      simDt = dt * G.timeScale;
      stepSim(sim, G.ais, simDt, true);
      const events = sim.takeEvents();
      for (const e of events) {
        if (e.type === 'shipDestroyed') onShipDestroyed(e);
        if (e.type === 'hit' && e.ship) G.match.damage[1 - e.side] += e.amount;
      }
      view.handleEvents(events);
      if (G.state === 'roundOver') {
        G.roundT -= dt;
        if (G.roundT <= 0) endRound();
      }
      updateHud();
    } else {
      simDt = 0;
    }
  }
  input.clearEdges();
  if (touch) {
    const fighting = inMatch && !G.paused && (G.state === 'battle' || G.state === 'roundOver');
    touch.show(TOUCH && fighting && G.match.players[0] === 'human');
    if (touch.visible) touch.updateShip(G.sim.ships[0]);
  }
  const fighting = inMatch && (G.state === 'battle' || G.state === 'roundOver');
  if ((layoutT -= dt) <= 0) {
    layoutT = 0.5;
    measureLayout();
  }
  const humans = inMatch ? G.match.players.filter((p) => p === 'human').length : 0;
  view.focusSide = humans === 1 ? G.match.players.indexOf('human') : null;
  view.showIndicators = fighting;
  view.quiet = fighting; // mute the backdrop while ships fight
  view.render(dt, sim, { simDt });
}

// ---------------------------------------------------------------------------
// Boot

function boot() {
  view = new View($('#game'), audio, { touch: TOUCH });
  touch = new TouchControls($('#touch'), settings);
  try {
    THUMB = makeThumbnails(SHIP_IDS);
  } catch (err) {
    console.warn('thumbnail render failed', err);
  }
  G.demo = newDemo();
  G.debug = { startMatch, view, input, thumbs: THUMB, audio, touch, TOUCH, makeThumbnails };
  view.render(0, G.demo.sim, { snap: true });
  toTitle();
  maybeShowInstallTip();
  sendDiag('boot');
  $('#loading').remove();
  requestAnimationFrame((t) => {
    last = t;
    frame(t);
  });
}
try {
  boot();
} catch (err) {
  console.error(err);
  const l = document.getElementById('loading');
  if (l) l.textContent = 'Could not start: this browser needs WebGL 2 (try an up-to-date Chrome, Edge or Firefox).';
}
