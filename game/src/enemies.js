// zombies.js — the 17 zombie types and 6 phased bosses of DEADLINE.
// A zombie type is { name, hp, speed, radius, color, dmg, bounty, score,
// hint, shape }. hint is the counter-play tip shown in the incoming-enemy
// panel. Bosses are zombies with a `boss` field and a second phase that
// enrages them at half HP. updateZombie() steers one zombie for a frame:
// walk left, stop to chew a soldier or barricade, spit, scream, explode,
// leap, regenerate, rage, or break through to the base. `game` is the
// live Game object.
// Difficulty climbs every stage: wave size grows +50% per stage from
// 14 zombies on stage 1 (capped at 600 from stage 11 on), horde HP
// grows per stage and gets a per-map multiplier (x1.0 / x1.25 / x1.5 /
// x1.8 / x2.1), bosses on a map's stage 5 carry 4x HP and on stage 10
// carry 6x HP, zombies walk a little faster every stage, and the spawn
// gap shrinks as the waves grow — stage 10 is far heavier than stage
// 1, with no sudden jump. The x2/x3/x4/x5 kill bounty on later maps
// pays for the extra muscle.

import { mapOf } from './maps.js';

export const ZOMBIE_TYPES = {
  shambler: {
    name: 'Shambler', hp: 30, speed: 26, radius: 15, color: '#7ee787',
    dmg: 8, bounty: 6, score: 60,
    hint: 'Slow and dumb — range wins, keep your line far back.',
  },
  runner: {
    name: 'Runner', hp: 18, speed: 78, radius: 11, color: '#ffd23e',
    dmg: 6, bounty: 7, score: 70,
    hint: 'Fast but fragile — lead your shots, riflemen eat them.',
  },
  crawler: {
    name: 'Crawler', hp: 45, speed: 20, radius: 10, color: '#b7f26d',
    dmg: 7, bounty: 8, score: 80, dodge: 0.15,
    hint: 'Low and tough — flamethrower flushes it out.',
  },
  armored: {
    name: 'Armored', hp: 110, speed: 20, radius: 17, color: '#9aa5b1',
    dmg: 12, bounty: 12, score: 120, armor: 0.3,
    hint: 'Plating shrugs bullets — sniper or flame, not rifles.',
  },
  spitter: {
    name: 'Spitter', hp: 40, speed: 22, radius: 13, color: '#c77dff',
    dmg: 9, bounty: 12, score: 120, ranged: true, range: 210,
    hint: 'Shoots acid back — snipe it before it gets in range.',
  },
  exploder: {
    name: 'Exploder', hp: 22, speed: 55, radius: 13, color: '#ff6b35',
    dmg: 10, bounty: 10, score: 100, explodes: true,
    hint: 'Blows up on death — kill it far from your squad.',
  },
  screamer: {
    name: 'Screamer', hp: 50, speed: 24, radius: 14, color: '#ff5d8f',
    dmg: 8, bounty: 14, score: 140,
    hint: 'Its scream speeds the horde — focus it first.',
  },
  tank: {
    name: 'Tank', hp: 260, speed: 14, radius: 24, color: '#5da9ff',
    dmg: 20, bounty: 20, score: 200,
    hint: 'A bullet sponge — focus fire, and save an airstrike.',
  },
  // --- Map 1 additions: night field ---
  leaper: {
    name: 'Leaper', hp: 26, speed: 34, radius: 12, color: '#ff8c42',
    dmg: 8, bounty: 9, score: 90, leap: true,
    hint: 'Leaps forward without warning — kill it before it jumps; snipers work well.',
  },
  splitter: {
    name: 'Splitter', hp: 55, speed: 22, radius: 16, color: '#a3e635',
    dmg: 10, bounty: 14, score: 140, splits: 'mite',
    hint: 'Splits into 2 small mites on death — keep shooting.',
  },
  mite: {
    name: 'Mite', hp: 10, speed: 72, radius: 8, color: '#d9f99d',
    dmg: 4, bounty: 2, score: 20,
    hint: 'Small and fast — shotguns and LMGs clear them.',
  },
  // --- Map 2 additions: ruined city ---
  juggernaut: {
    name: 'Juggernaut', hp: 320, speed: 11, radius: 22, color: '#64748b',
    dmg: 24, bounty: 30, score: 300, armor: 0.6,
    hint: 'Super-thick plating, bullets only deal 40% damage — sniper or flamethrower.',
  },
  mortar: {
    name: 'Mortar', hp: 46, speed: 18, radius: 13, color: '#e879f9',
    dmg: 12, bounty: 16, score: 160, ranged: true, range: 340, attackRate: 2.6, shotDmg: 14,
    hint: 'Lobs acid from far away — snipe it before it arrives.',
  },
  rager: {
    name: 'Rager', hp: 60, speed: 30, radius: 14, color: '#ef4444',
    dmg: 12, bounty: 16, score: 160, rage: true,
    hint: 'The more hurt it is, the faster it gets — finish it before it rages.',
  },
  // --- Map 3 additions: toxic swamp ---
  regenerator: {
    name: 'Regenerator', hp: 60, speed: 22, radius: 15, color: '#34d399',
    dmg: 10, bounty: 18, score: 180, regen: 10,
    hint: 'Keeps healing itself — burst it down fast, do not chip away.',
  },
  swarmer: {
    name: 'Swarmer', hp: 14, speed: 66, radius: 9, color: '#facc15',
    dmg: 5, bounty: 4, score: 40, pack: true,
    hint: 'Comes in packs and speeds up when close together — flamethrower and airstrike.',
  },
  bloater: {
    name: 'Bloater', hp: 40, speed: 30, radius: 18, color: '#84cc16',
    dmg: 12, bounty: 16, score: 160, explodes: true, blastRadius: 110, blastSoldierDmg: 40, blastZombieDmg: 60,
    hint: 'Explodes BIG on death — kill it from far away, never near your squad.',
  },
  // --- Map 4 additions: frozen city ---
  blinker: {
    name: 'Blinker', hp: 40, speed: 26, radius: 12, color: '#a5f3fc',
    dmg: 10, bounty: 14, score: 140, blink: true,
    hint: 'Blinks forward without warning — do not be surprised when it appears ahead.',
  },
  shieldbearer: {
    name: 'Shieldbearer', hp: 180, speed: 16, radius: 18, color: '#94a3b8',
    dmg: 14, bounty: 24, score: 240, armor: 0.4, shield: true,
    hint: 'Its shield protects nearby zombies — kill it first.',
  },
  freezer: {
    name: 'Freezer', hp: 50, speed: 20, radius: 13, color: '#7dd3fc',
    dmg: 10, bounty: 16, score: 160, ranged: true, range: 240, attackRate: 2.4, shotDmg: 6, chillShot: true,
    hint: 'Its ice shots slow your soldiers’ fire — snipe it first.',
  },
  // --- Map 5 additions: heart of darkness ---
  voidwalker: {
    name: 'Voidwalker', hp: 70, speed: 32, radius: 14, color: '#c084fc',
    dmg: 14, bounty: 20, score: 200, phase: true,
    hint: 'Sometimes phases out — bullets pass through while it phases. Use bombs and molotovs.',
  },
  summoner: {
    name: 'Summoner', hp: 55, speed: 20, radius: 14, color: '#6d28d9',
    dmg: 10, bounty: 20, score: 200, summon: true,
    hint: 'Keeps summoning shamblers — kill it before the horde swells.',
  },
  reaper: {
    name: 'Reaper', hp: 90, speed: 55, radius: 13, color: '#a855f7',
    dmg: 30, bounty: 22, score: 220, firstStrike: true,
    hint: 'Its first slash is deadly — never let it reach your squad.',
  },
};

export const BOSS_TYPES = {
  abomination: {
    name: 'ABOMINATION', hp: 1500, speed: 12, radius: 34, color: '#b366ff',
    dmg: 28, bounty: 200, score: 2000,
    hint: 'Stage 5 boss. Spawns crawlers, then spits acid in phase 2.',
  },
  doombringer: {
    name: 'DOOMBRINGER', hp: 2600, speed: 10, radius: 40, color: '#ff2e63',
    dmg: 34, bounty: 400, score: 4000,
    hint: 'Stage 10 boss, end of Map 1. Summons runners, shockwave in phase 2.',
  },
  plagueborn: {
    name: 'PLAGUEBORN', hp: 1800, speed: 14, radius: 34, color: '#2ec4b6',
    dmg: 30, bounty: 300, score: 3000,
    hint: 'Stage 15 boss. Spawns spitters, then spits acid in phase 2.',
  },
  dreadnought: {
    name: 'DREADNOUGHT', hp: 2800, speed: 9, radius: 44, color: '#ff9f1c',
    dmg: 36, bounty: 500, score: 5000,
    hint: 'Stage 20 boss, end of Map 2. Summons tanks, shockwave in phase 2.',
  },
  gravekeeper: {
    name: 'GRAVEKEEPER', hp: 3400, speed: 11, radius: 38, color: '#d8d8d8',
    dmg: 38, bounty: 600, score: 6000,
    hint: 'Stage 25 boss. Summons screamers, then spits acid in phase 2.',
  },
  paleking: {
    name: 'THE PALE KING', hp: 3800, speed: 10, radius: 46, color: '#eef2ff',
    dmg: 42, bounty: 800, score: 8000,
    hint: 'Stage 30 final boss, end of Map 3. Summons runners and tanks, shockwave and acid in phase 2.',
  },
  frostmaw: {
    name: 'FROSTMAW', hp: 4200, speed: 11, radius: 36, color: '#7dd3fc',
    dmg: 40, bounty: 700, score: 7000,
    hint: 'Stage 35 boss. Summons freezers, frost nova in phase 2.',
  },
  glacierking: {
    name: 'GLACIER KING', hp: 5000, speed: 9, radius: 46, color: '#bfdbfe',
    dmg: 44, bounty: 900, score: 9000,
    hint: 'Stage 40 boss, end of Map 4. Summons juggernauts, shockwave in phase 2.',
  },
  voidlord: {
    name: 'VOIDLORD', hp: 6000, speed: 11, radius: 40, color: '#c084fc',
    dmg: 46, bounty: 1000, score: 10000,
    hint: 'Stage 45 boss. Summons voidwalkers, then spits acid in phase 2.',
  },
  darkone: {
    name: 'THE DARK ONE', hp: 7000, speed: 10, radius: 48, color: '#f43f5e',
    dmg: 50, bounty: 1500, score: 15000,
    hint: 'Stage 50 FINAL boss, end of Map 5. Summons reapers and tanks, shockwave and acid in phase 2.',
  },
};

// ---- smooth difficulty curve, stage 1 -> 50 ----
// Horde HP gets a per-map multiplier on top of the per-stage growth:
// map 1 x1.0, map 2 x1.25, map 3 x1.5, map 4 x1.8, map 5 x2.1. Bosses do
// NOT get the map multiplier — their base pools are already scaled.
// The curve is deliberately flatter than it looks: with 500 zombies on
// stage 50, a steeper curve would make the final stages unkillable even
// for a full tier-3 squad (verified by the playability sims).
const HP_MAP_MULT = [1, 1.25, 1.5, 1.8, 2.1];
export function hpMultFor(stage) {
  return HP_MAP_MULT[mapOf(stage) - 1];
}

// Walk speed rises a little every stage (+1.2% per stage): stage 50 is
// ~59% faster than stage 1, with no sudden jump between maps.
export function speedMultFor(stage) {
  return 1 + (stage - 1) * 0.012;
}

// Wave size climbs +50% per stage from stage 1's 14 zombies, capped at
// 600: a pure 1.5^49 compounding would queue ~6 billion zombies on
// stage 50, so the cap keeps every stage finishable while stages 1-10
// still grow by half each time. Stage 11 onward runs at the 600 cap
// and gets harder through HP, speed and tougher mixes instead.
export const ZOMBIE_COUNT_CAP = 600;
export function stageTargetTotal(stage) {
  return Math.min(Math.round(14 * Math.pow(1.5, stage - 1)), ZOMBIE_COUNT_CAP);
}

// Spawn gap shrinks a little every stage: ~1.46s on stage 1 down to
// ~0.33s on stage 50, so waves arrive denser as the run goes on — no
// plateau, the rate keeps rising all the way to the final stage. With
// up to 500 zombies per stage the old gap would stretch the spawn
// phase to ~9 minutes, so the gap is also capped by a ~170s spawn
// budget: the last zombie of a full wave is scheduled ~170s in.
export function spawnGapFor(stage) {
  const base = Math.max(0.3, 1.5 * Math.pow(0.97, stage));
  return Math.min(base, 170 / stageTargetTotal(stage));
}

// Difficulty label shown in the incoming panel and stage list, so the
// player sees the climb — one tier per map: EASY, NORMAL, TOUGH,
// HARD, EXTREME.
const DIFFICULTY_TIERS = ['EASY', 'NORMAL', 'TOUGH', 'HARD', 'EXTREME'];
export function difficultyFor(stage) {
  return DIFFICULTY_TIERS[mapOf(stage) - 1];
}

// The base mix of each stage: which types it fields and their relative
// shares. stageComposition scales these counts to the +50%-per-stage
// target total (14 on stage 1, capped at 600 from stage 11 on), so the
// table below is a recipe, not the final count. Bosses close
// 5/10/15/20/25/30/35/40/45/50. New types only appear from their own
// map onward: leaper/splitter from map 1, juggernaut/mortar/rager from
// map 2, regenerator/swarmer/bloater from map 3,
// blinker/shieldbearer/freezer from map 4, voidwalker/summoner/reaper
// from map 5. Mites never spawn directly — they only hatch from a
// splitter. The coin bounty per map (x1/x2/x3/x4/x5) pays for the
// extra muscle.
const STAGE_MIX = {
  1: { shambler: 11, runner: 3 },
  2: { shambler: 13, runner: 6, crawler: 3 },
  3: { shambler: 14, runner: 7, crawler: 4, leaper: 3 },
  4: { shambler: 15, runner: 9, crawler: 5, armored: 3, spitter: 3, exploder: 2, leaper: 4 },
  5: { shambler: 14, runner: 10, crawler: 5, armored: 5, spitter: 4, exploder: 3, screamer: 2, leaper: 4, splitter: 2, boss: 'abomination' },
  6: { shambler: 16, runner: 11, crawler: 7, armored: 6, spitter: 5, exploder: 5, screamer: 4, tank: 2, leaper: 5, splitter: 2 },
  7: { shambler: 18, runner: 13, crawler: 8, armored: 7, spitter: 6, exploder: 6, screamer: 5, tank: 3, leaper: 6, splitter: 3 },
  8: { shambler: 20, runner: 14, crawler: 9, armored: 9, spitter: 7, exploder: 7, screamer: 6, tank: 5, leaper: 7, splitter: 3 },
  9: { shambler: 22, runner: 15, crawler: 10, armored: 10, spitter: 8, exploder: 8, screamer: 7, tank: 6, leaper: 8, splitter: 4 },
  10: { shambler: 25, runner: 18, crawler: 11, armored: 11, spitter: 10, exploder: 9, screamer: 8, tank: 8, leaper: 9, splitter: 5, boss: 'doombringer' },
  11: { shambler: 17, runner: 13, crawler: 8, armored: 8, spitter: 6, exploder: 6, screamer: 5, tank: 4, leaper: 5, splitter: 2, juggernaut: 2 },
  12: { shambler: 18, runner: 14, crawler: 9, armored: 9, spitter: 7, exploder: 7, screamer: 6, tank: 5, leaper: 6, splitter: 3, juggernaut: 3 },
  13: { shambler: 19, runner: 15, crawler: 10, armored: 10, spitter: 8, exploder: 8, screamer: 7, tank: 6, leaper: 6, splitter: 3, juggernaut: 3, mortar: 2 },
  14: { shambler: 21, runner: 16, crawler: 10, armored: 11, spitter: 9, exploder: 9, screamer: 8, tank: 7, leaper: 7, splitter: 3, juggernaut: 4, mortar: 3, rager: 3 },
  15: { shambler: 21, runner: 16, crawler: 11, armored: 11, spitter: 9, exploder: 9, screamer: 8, tank: 7, leaper: 7, splitter: 4, juggernaut: 4, mortar: 3, rager: 4, boss: 'plagueborn' },
  16: { shambler: 22, runner: 17, crawler: 11, armored: 12, spitter: 10, exploder: 10, screamer: 9, tank: 8, leaper: 8, splitter: 4, juggernaut: 5, mortar: 4, rager: 5 },
  17: { shambler: 25, runner: 20, crawler: 12, armored: 13, spitter: 11, exploder: 11, screamer: 10, tank: 9, leaper: 8, splitter: 4, juggernaut: 5, mortar: 4, rager: 6 },
  18: { shambler: 25, runner: 19, crawler: 13, armored: 14, spitter: 12, exploder: 12, screamer: 11, tank: 10, leaper: 9, splitter: 5, juggernaut: 6, mortar: 5, rager: 7 },
  19: { shambler: 28, runner: 22, crawler: 15, armored: 15, spitter: 13, exploder: 13, screamer: 12, tank: 11, leaper: 10, splitter: 5, juggernaut: 6, mortar: 5, rager: 8 },
  20: { shambler: 30, runner: 24, crawler: 14, armored: 16, spitter: 14, exploder: 14, screamer: 13, tank: 13, leaper: 10, splitter: 6, juggernaut: 7, mortar: 6, rager: 9, boss: 'dreadnought' },
  21: { shambler: 27, runner: 22, crawler: 15, armored: 15, spitter: 14, exploder: 14, screamer: 13, tank: 12, leaper: 9, splitter: 5, juggernaut: 5, mortar: 4, rager: 6, regenerator: 3, swarmer: 10 },
  22: { shambler: 28, runner: 23, crawler: 16, armored: 16, spitter: 15, exploder: 15, screamer: 14, tank: 13, leaper: 10, splitter: 5, juggernaut: 6, mortar: 5, rager: 7, regenerator: 4, swarmer: 12 },
  23: { shambler: 29, runner: 24, crawler: 17, armored: 17, spitter: 16, exploder: 16, screamer: 15, tank: 14, leaper: 10, splitter: 6, juggernaut: 6, mortar: 5, rager: 8, regenerator: 5, swarmer: 14, bloater: 3 },
  24: { shambler: 30, runner: 25, crawler: 18, armored: 18, spitter: 17, exploder: 17, screamer: 16, tank: 15, leaper: 11, splitter: 6, juggernaut: 7, mortar: 6, rager: 9, regenerator: 5, swarmer: 16, bloater: 4 },
  25: { shambler: 30, runner: 25, crawler: 18, armored: 18, spitter: 17, exploder: 17, screamer: 16, tank: 15, leaper: 11, splitter: 6, juggernaut: 7, mortar: 6, rager: 9, regenerator: 6, swarmer: 15, bloater: 4, boss: 'gravekeeper' },
  26: { shambler: 31, runner: 26, crawler: 19, armored: 19, spitter: 18, exploder: 18, screamer: 17, tank: 16, leaper: 12, splitter: 7, juggernaut: 8, mortar: 7, rager: 10, regenerator: 6, swarmer: 18, bloater: 5 },
  27: { shambler: 32, runner: 27, crawler: 20, armored: 20, spitter: 19, exploder: 19, screamer: 18, tank: 17, leaper: 12, splitter: 7, juggernaut: 8, mortar: 7, rager: 11, regenerator: 7, swarmer: 20, bloater: 5 },
  28: { shambler: 33, runner: 28, crawler: 21, armored: 21, spitter: 20, exploder: 20, screamer: 19, tank: 18, leaper: 13, splitter: 8, juggernaut: 9, mortar: 8, rager: 12, regenerator: 7, swarmer: 22, bloater: 6 },
  29: { shambler: 30, runner: 25, crawler: 22, armored: 20, spitter: 21, exploder: 21, screamer: 20, tank: 17, leaper: 13, splitter: 8, juggernaut: 9, mortar: 8, rager: 13, regenerator: 8, swarmer: 20, bloater: 6 },
  30: { shambler: 31, runner: 26, crawler: 22, armored: 22, spitter: 21, exploder: 21, screamer: 20, tank: 19, leaper: 14, splitter: 8, juggernaut: 10, mortar: 8, rager: 13, regenerator: 8, swarmer: 22, bloater: 6, boss: 'paleking' },
  31: { shambler: 32, runner: 27, crawler: 22, armored: 22, spitter: 21, exploder: 21, screamer: 20, tank: 19, leaper: 13, splitter: 8, juggernaut: 10, mortar: 8, rager: 12, regenerator: 8, swarmer: 22, bloater: 6 },
  32: { shambler: 33, runner: 28, crawler: 23, armored: 23, spitter: 22, exploder: 22, screamer: 21, tank: 20, leaper: 14, splitter: 8, juggernaut: 10, mortar: 8, rager: 13, regenerator: 8, swarmer: 23, bloater: 6, blinker: 4 },
  33: { shambler: 34, runner: 29, crawler: 24, armored: 24, spitter: 23, exploder: 23, screamer: 22, tank: 21, leaper: 14, splitter: 9, juggernaut: 11, mortar: 9, rager: 14, regenerator: 9, swarmer: 24, bloater: 7, blinker: 5, shieldbearer: 3 },
  34: { shambler: 35, runner: 30, crawler: 25, armored: 25, spitter: 24, exploder: 24, screamer: 23, tank: 22, leaper: 15, splitter: 9, juggernaut: 11, mortar: 9, rager: 15, regenerator: 9, swarmer: 25, bloater: 7, blinker: 5, shieldbearer: 4, freezer: 4 },
  35: { shambler: 35, runner: 30, crawler: 25, armored: 25, spitter: 24, exploder: 24, screamer: 23, tank: 22, leaper: 15, splitter: 9, juggernaut: 11, mortar: 9, rager: 15, regenerator: 9, swarmer: 25, bloater: 7, blinker: 6, shieldbearer: 4, freezer: 4, boss: 'frostmaw' },
  36: { shambler: 36, runner: 31, crawler: 26, armored: 26, spitter: 25, exploder: 25, screamer: 24, tank: 23, leaper: 16, splitter: 10, juggernaut: 12, mortar: 10, rager: 16, regenerator: 10, swarmer: 26, bloater: 8, blinker: 6, shieldbearer: 5, freezer: 5 },
  37: { shambler: 37, runner: 32, crawler: 27, armored: 27, spitter: 26, exploder: 26, screamer: 25, tank: 24, leaper: 16, splitter: 10, juggernaut: 12, mortar: 10, rager: 17, regenerator: 10, swarmer: 27, bloater: 8, blinker: 7, shieldbearer: 5, freezer: 5 },
  38: { shambler: 38, runner: 33, crawler: 28, armored: 28, spitter: 27, exploder: 27, screamer: 26, tank: 25, leaper: 17, splitter: 11, juggernaut: 13, mortar: 11, rager: 18, regenerator: 11, swarmer: 28, bloater: 9, blinker: 7, shieldbearer: 6, freezer: 6 },
  39: { shambler: 39, runner: 34, crawler: 29, armored: 29, spitter: 28, exploder: 28, screamer: 27, tank: 26, leaper: 17, splitter: 11, juggernaut: 13, mortar: 11, rager: 19, regenerator: 11, swarmer: 29, bloater: 9, blinker: 8, shieldbearer: 6, freezer: 6 },
  40: { shambler: 39, runner: 34, crawler: 29, armored: 29, spitter: 28, exploder: 28, screamer: 27, tank: 26, leaper: 18, splitter: 11, juggernaut: 14, mortar: 11, rager: 19, regenerator: 11, swarmer: 29, bloater: 9, blinker: 8, shieldbearer: 6, freezer: 6, boss: 'glacierking' },
  41: { shambler: 38, runner: 33, crawler: 28, armored: 28, spitter: 27, exploder: 27, screamer: 26, tank: 25, leaper: 17, splitter: 11, juggernaut: 13, mortar: 11, rager: 18, regenerator: 11, swarmer: 28, bloater: 9, blinker: 7, shieldbearer: 6, freezer: 6 },
  42: { shambler: 39, runner: 34, crawler: 29, armored: 29, spitter: 28, exploder: 28, screamer: 27, tank: 26, leaper: 18, splitter: 11, juggernaut: 14, mortar: 11, rager: 19, regenerator: 11, swarmer: 29, bloater: 9, blinker: 8, shieldbearer: 6, freezer: 6, voidwalker: 5 },
  43: { shambler: 40, runner: 35, crawler: 30, armored: 30, spitter: 29, exploder: 29, screamer: 28, tank: 27, leaper: 18, splitter: 12, juggernaut: 14, mortar: 12, rager: 20, regenerator: 12, swarmer: 30, bloater: 10, blinker: 8, shieldbearer: 7, freezer: 7, voidwalker: 6, summoner: 4 },
  44: { shambler: 41, runner: 36, crawler: 31, armored: 31, spitter: 30, exploder: 30, screamer: 29, tank: 28, leaper: 19, splitter: 12, juggernaut: 15, mortar: 12, rager: 21, regenerator: 12, swarmer: 31, bloater: 10, blinker: 9, shieldbearer: 7, freezer: 7, voidwalker: 6, summoner: 4, reaper: 5 },
  45: { shambler: 41, runner: 36, crawler: 31, armored: 31, spitter: 30, exploder: 30, screamer: 29, tank: 28, leaper: 19, splitter: 12, juggernaut: 15, mortar: 12, rager: 21, regenerator: 12, swarmer: 31, bloater: 10, blinker: 9, shieldbearer: 7, freezer: 7, voidwalker: 7, summoner: 5, reaper: 5, boss: 'voidlord' },
  46: { shambler: 42, runner: 37, crawler: 32, armored: 32, spitter: 31, exploder: 31, screamer: 30, tank: 29, leaper: 20, splitter: 13, juggernaut: 16, mortar: 13, rager: 22, regenerator: 13, swarmer: 32, bloater: 11, blinker: 9, shieldbearer: 8, freezer: 8, voidwalker: 7, summoner: 5, reaper: 6 },
  47: { shambler: 43, runner: 38, crawler: 33, armored: 33, spitter: 32, exploder: 32, screamer: 31, tank: 30, leaper: 20, splitter: 13, juggernaut: 16, mortar: 13, rager: 23, regenerator: 13, swarmer: 33, bloater: 11, blinker: 10, shieldbearer: 8, freezer: 8, voidwalker: 8, summoner: 5, reaper: 6 },
  48: { shambler: 44, runner: 39, crawler: 34, armored: 34, spitter: 33, exploder: 33, screamer: 32, tank: 31, leaper: 21, splitter: 14, juggernaut: 17, mortar: 14, rager: 24, regenerator: 14, swarmer: 34, bloater: 12, blinker: 10, shieldbearer: 9, freezer: 9, voidwalker: 8, summoner: 6, reaper: 7 },
  49: { shambler: 45, runner: 40, crawler: 35, armored: 35, spitter: 34, exploder: 34, screamer: 33, tank: 32, leaper: 21, splitter: 14, juggernaut: 17, mortar: 14, rager: 25, regenerator: 14, swarmer: 35, bloater: 12, blinker: 11, shieldbearer: 9, freezer: 9, voidwalker: 9, summoner: 6, reaper: 7 },
  50: { shambler: 45, runner: 40, crawler: 35, armored: 35, spitter: 34, exploder: 34, screamer: 33, tank: 32, leaper: 22, splitter: 14, juggernaut: 18, mortar: 14, rager: 25, regenerator: 14, swarmer: 35, bloater: 12, blinker: 11, shieldbearer: 9, freezer: 9, voidwalker: 9, summoner: 6, reaper: 7, boss: 'darkone' },
};

// Build one stage's spawn queue: {type, at} in seconds, boss last.
// The spawn gap shrinks with the stage, so later waves arrive denser.
export function stageComposition(stage) {
  const mix = STAGE_MIX[stage] || STAGE_MIX[50];
  const queue = [];
  let t = 1.5;
  const gap = spawnGapFor(stage);
  // Scale the stage's mix to the +50%-per-stage target total, keeping
  // every type the stage already fields (min 1 each) and the boss
  // entry untouched — only the counts grow.
  const oldTotal = Object.entries(mix).filter(([k]) => k !== 'boss').reduce((a, [, c]) => a + c, 0);
  const target = stageTargetTotal(stage);
  const scaled = {};
  let sum = 0;
  for (const [type, count] of Object.entries(mix)) {
    if (type === 'boss') continue;
    scaled[type] = Math.max(1, Math.round(count * (target / oldTotal)));
    sum += scaled[type];
  }
  // Fix rounding drift so the horde is exactly the target total.
  const types = Object.keys(scaled).sort((a, b) => scaled[b] - scaled[a]);
  let i = 0;
  while (sum < target) { scaled[types[i % types.length]]++; sum++; i++; }
  while (sum > target && i < 10000) {
    const type = types[i % types.length];
    if (scaled[type] > 1) { scaled[type]--; sum--; }
    i++;
  }
  for (const [type, count] of Object.entries(scaled)) {
    for (let k = 0; k < count; k++) {
      queue.push({ type, at: t });
      t += gap * (0.7 + Math.random() * 0.6);
    }
  }
  const boss = mix.boss || null;
  if (boss) queue.push({ type: boss, at: t + 2.5, boss: true });
  return { queue, boss };
}

// Boss HP multiplier by stage: stage 5 of each map x4, stage 10 of
// each map x6. Bosses only spawn on those stages.
export function bossHpMultFor(stage) {
  if (stage % 10 === 5) return 4;
  if (stage % 10 === 0) return 6;
  return 1;
}

export function makeZombie(type, lane, x, stage) {
  const bossDef = BOSS_TYPES[type];
  const def = bossDef || ZOMBIE_TYPES[type];
  // Bosses scale gentler than the horde, or the stage-50 final boss
  // would carry ~5x HP on top of its already-big base pool. The horde
  // gets the per-stage growth times the per-map multiplier (x1.0 / x1.25
  // / x1.5 / x1.8 / x2.1), so a map-5 zombie is far tougher to kill.
  // Bosses on a map's stage 5 carry 4x HP and on a map's stage 10
  // carry 6x HP, on top of the per-stage growth — a boss is a wall
  // the squad has to grind through, not a speed bump.
  const hpScale = bossDef ? (1 + (stage - 1) * 0.08) * bossHpMultFor(stage) : (1 + (stage - 1) * 0.08) * hpMultFor(stage);
  // Speed climbs a little every stage (+1.2% per stage).
  const speedScale = speedMultFor(stage);
  return {
    type, boss: bossDef ? type : null,
    name: def.name, lane, x, y: 0,
    hp: Math.round(def.hp * hpScale), maxHp: Math.round(def.hp * hpScale),
    speed: def.speed * speedScale, radius: def.radius, color: def.color,
    dmg: def.dmg, bounty: def.bounty, score: def.score,
    armor: def.armor || 0, dodge: def.dodge || 0,
    ranged: !!def.ranged, range: def.range || 0,
    attackRate: def.attackRate || 0, shotDmg: def.shotDmg || 0, chillShot: !!def.chillShot,
    explodes: !!def.explodes,
    blastRadius: def.blastRadius || 0, blastSoldierDmg: def.blastSoldierDmg || 0,
    blastZombieDmg: def.blastZombieDmg || 0,
    regen: def.regen || 0, rage: !!def.rage, raging: false,
    leap: !!def.leap, leapCd: 2 + Math.random() * 2, leapUntil: 0,
    pack: !!def.pack, packBoost: false,
    splits: def.splits || null,
    blink: !!def.blink, blinkCd: 3 + Math.random() * 2,
    shield: !!def.shield,
    phases: !!def.phase, phased: false, phaseCd: 4 + Math.random() * 2, phaseUntil: 0,
    summon: !!def.summon, summonCd: 6 + Math.random() * 2,
    firstStrike: !!def.firstStrike,
    phase: 1, enraged: false,
    attackCd: 0, specialCd: 3 + Math.random() * 2,
    screamCd: 4, slowUntil: 0, boostUntil: 0,
    walkPhase: Math.random() * 6.28, hitFlash: 0, dead: false,
  };
}

function effectiveSpeed(z, now) {
  let s = z.speed;
  if (now < z.slowUntil) s *= 0.3;
  if (now < z.boostUntil) s *= 1.4;
  if (now < z.leapUntil) s *= 3;
  if (z.packBoost) s *= 1.3;
  if (z.raging) s *= 1.8;
  if (z.enraged) s *= 1.6;
  return s;
}

// One zombie, one frame. Returns nothing; mutates the zombie and the game
// (base damage, soldier damage, spawns, particles) through game helpers.
export function updateZombie(z, game, dt) {
  const now = game.time;
  if (z.hitFlash > 0) z.hitFlash -= dt;
  // Bosses enrage at half HP: faster, and their special gets meaner.
  if (z.boss && !z.enraged && z.hp <= z.maxHp / 2) {
    z.enraged = true;
    z.phase = 2;
    game.addFloatText(z.x, z.y - 34, 'ENRAGED!', '#ff3b30');
    game.sound.roar();
  }
  // Regen zombies heal a little every second — burst them down.
  if (z.regen && z.hp < z.maxHp) z.hp = Math.min(z.maxHp, z.hp + z.regen * dt);
  // Ragers speed up once hurt below half HP.
  if (z.rage && !z.raging && z.hp <= z.maxHp / 2) {
    z.raging = true;
    game.addFloatText(z.x, z.y - 26, 'RAGE!', '#ef4444');
  }
  // Leapers dash forward in bursts.
  if (z.leap) {
    z.leapCd -= dt;
    if (z.leapCd <= 0) {
      z.leapCd = 2.2 + Math.random() * 1.2;
      z.leapUntil = now + 0.6;
      game.addParticles(z.x, z.y, 3, '#ff8c42');
    }
  }
  // Swarmers run faster when another swarmer is close by.
  if (z.pack) {
    let near = false;
    for (const o of game.zombies) {
      if (o !== z && !o.dead && o.type === 'swarmer' && Math.abs(o.x - z.x) < 70 && Math.abs(o.y - z.y) < 70) { near = true; break; }
    }
    z.packBoost = near;
  }
  // Blinkers teleport forward through the cold.
  if (z.blink) {
    z.blinkCd -= dt;
    if (z.blinkCd <= 0) {
      z.blinkCd = 4 + Math.random() * 2;
      z.x = Math.max(game.baseX + 20, z.x - 110);
      game.addParticles(z.x, z.y, 6, '#a5f3fc');
    }
  }
  // Voidwalkers phase out for 1.5s at a time — bullets pass through.
  if (z.phases) {
    z.phaseCd -= dt;
    if (z.phaseCd <= 0) {
      z.phaseCd = 5 + Math.random() * 2;
      z.phaseUntil = now + 1.5;
      z.phased = true;
      game.addFloatText(z.x, z.y - 26, 'PHASE!', '#c084fc');
    }
    if (z.phased && now >= z.phaseUntil) z.phased = false;
  }
  // Summoners keep calling shamblers.
  if (z.summon) {
    z.summonCd -= dt;
    if (z.summonCd <= 0) {
      z.summonCd = 8;
      game.spawnMinion(z, 'shambler');
    }
  }
  z.attackCd -= dt;
  z.specialCd -= dt;
  z.screamCd -= dt;

  const laneY = game.laneY(z.lane);
  z.y = laneY + Math.sin(z.walkPhase + now * 3) * 3;

  // Spitters (and mortars / freezers) stop at range and shoot at the
  // nearest soldier — but only while that soldier can shoot back. If
  // the target is out of the soldier's weapon range (a mortar at 340
  // vs an LMG at 300), the zombie walks closer instead of sitting out
  // of reach forever while the stage can never end.
  if (z.ranged) {
    const target = game.nearestSoldierInLane(z.lane, z.x - z.range, z.x);
    const duellable = target && (z.x - target.x) <= game.weaponRange(target.type) + z.radius;
    if (target && duellable) {
      if (z.attackCd <= 0) {
        z.attackCd = z.attackRate || 1.8;
        game.addEnemyShot(z.x - 10, z.y, target, z.shotDmg || 9, !!z.chillShot);
        game.sound.shoot('spitter');
      }
      return; // holds position while duelling a soldier in range
    }
  }

  // Chew whatever stands in front: a soldier, then a barricade.
  // Reapers deal double damage on their first bite.
  const blocker = game.blockerAhead(z.lane, z.x);
  if (blocker && z.x - blocker.x < z.radius + blocker.radius + 6) {
    if (z.attackCd <= 0) {
      z.attackCd = 0.9;
      let dmg = z.dmg;
      if (z.firstStrike) {
        dmg *= 2;
        z.firstStrike = false;
        game.addFloatText(z.x, z.y - 26, 'AMBUSH!', '#a855f7');
      }
      blocker.hp -= dmg;
      game.sound.zombieHit();
      game.addParticles(blocker.x, blocker.y, 4, '#ff5d5d');
      if (blocker.hp <= 0) game.removeBlocker(blocker);
    }
    return;
  }

  // Reached the base wall: deal damage and die on the wire. A boss
  // that gets through clears the boss bar too — same as when it is
  // killed — so no stale bar survives into the next stage.
  if (z.x <= game.baseX + 6) {
    game.damageBase(z.dmg, z);
    z.dead = true;
    if (z.boss && game.bossRef === z) {
      game.bossRef = null;
      game.addFloatText(480, 200, `${z.name} REACHED THE BASE!`, '#ff3b30');
    }
    game.addParticles(z.x, z.y, 10, '#ff3b30');
    return;
  }

  // Boss specials.
  if (z.boss === 'abomination') {
    if (z.specialCd <= 0) {
      z.specialCd = z.enraged ? 4 : 6;
      game.spawnMinion(z, 'crawler');
      if (z.enraged) game.bossSpit(z);
    }
  } else if (z.boss === 'doombringer') {
    if (z.specialCd <= 0) {
      z.specialCd = z.enraged ? 5 : 8;
      game.spawnMinion(z, 'runner');
      game.spawnMinion(z, 'runner');
      if (z.enraged) game.bossShockwave(z);
    }
  } else if (z.boss === 'plagueborn') {
    if (z.specialCd <= 0) {
      z.specialCd = z.enraged ? 4 : 6;
      game.spawnMinion(z, 'spitter');
      if (z.enraged) { game.bossSpit(z); game.screamBoost(z); }
    }
  } else if (z.boss === 'dreadnought') {
    if (z.specialCd <= 0) {
      z.specialCd = z.enraged ? 5 : 8;
      game.spawnMinion(z, 'tank');
      if (z.enraged) game.bossShockwave(z);
    }
  } else if (z.boss === 'gravekeeper') {
    if (z.specialCd <= 0) {
      z.specialCd = z.enraged ? 4 : 6;
      game.spawnMinion(z, 'screamer');
      if (z.enraged) { game.bossSpit(z); game.screamBoost(z); }
    }
  } else if (z.boss === 'paleking') {
    if (z.specialCd <= 0) {
      z.specialCd = z.enraged ? 5 : 8;
      game.spawnMinion(z, 'runner');
      game.spawnMinion(z, 'tank');
      if (z.enraged) { game.bossShockwave(z); game.bossSpit(z); }
    }
  } else if (z.boss === 'frostmaw') {
    if (z.specialCd <= 0) {
      z.specialCd = z.enraged ? 4 : 6;
      game.spawnMinion(z, 'freezer');
      if (z.enraged) { game.bossSpit(z); game.screamBoost(z); }
    }
  } else if (z.boss === 'glacierking') {
    if (z.specialCd <= 0) {
      z.specialCd = z.enraged ? 5 : 8;
      game.spawnMinion(z, 'juggernaut');
      if (z.enraged) game.bossShockwave(z);
    }
  } else if (z.boss === 'voidlord') {
    if (z.specialCd <= 0) {
      z.specialCd = z.enraged ? 4 : 6;
      game.spawnMinion(z, 'voidwalker');
      if (z.enraged) { game.bossSpit(z); game.screamBoost(z); }
    }
  } else if (z.boss === 'darkone') {
    if (z.specialCd <= 0) {
      z.specialCd = z.enraged ? 5 : 8;
      game.spawnMinion(z, 'reaper');
      game.spawnMinion(z, 'tank');
      if (z.enraged) { game.bossShockwave(z); game.bossSpit(z); }
    }
  }

  // Screamers speed up the horde around them.
  if (z.type === 'screamer' && z.screamCd <= 0) {
    z.screamCd = 5;
    game.screamBoost(z);
    game.addFloatText(z.x, z.y - 26, 'SCREECH!', '#ff5d8f');
  }

  z.x -= effectiveSpeed(z, now) * dt;
  z.walkPhase += dt * 6;
}
