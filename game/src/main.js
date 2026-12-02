// main.js — DEADLINE: Soldiers vs Zombies. Bootstrap, game loop, input,
// stage flow, economy, chain, deploy/move/sell, relic draft and shop, HUD
// and overlays, plus the headless self-test (?selftest=1) and the fixed
// screenshot scenes (?shot=title|play|boss|shop|gameover|stages).
// The game is a lane defense roguelite: 5 maps x 10 stages = 50 stages,
// a boss on stages 5/10/15/20/25/30/35/40/45/50 (each with a second
// enraged phase), 12 relics, 23 zombie types, 9 soldier types with tiered
// weapon upgrades, 3 active skills with cooldowns, 3 throwables, coins, a
// chain multiplier that pays for risk, and a stage-intro briefing with the
// incoming-enemy list and counter hints (peekable mid-stage from the HUD).
// Each map is harder than the last and pays a bigger kill
// bounty (x1/x2/x3/x4/x5).
// Score is at the top, base HP in a corner, map + stage number beside
// them, and game over shows the final score.
import { SoundBank } from './audio.js';
import { MAPS, mapOf, mapDef, coinMultFor, clearedInMap, mapUnlocked } from './maps.js';
import { RELICS, draftRelics, applyRelic } from './relics.js';
import { ZOMBIE_TYPES, BOSS_TYPES, stageComposition, makeZombie, updateZombie, hpMultFor, speedMultFor, spawnGapFor, difficultyFor } from './enemies.js';
import { SOLDIER_TYPES, WEAPON_TIER_COST, MAX_WEAPON_TIER, weaponStats, makeSoldier, updateSoldier, soldiersForMap } from './soldiers.js';
import { SKILLS, useSkill, updateSkills } from './skills.js';
import { THROWABLES, buyThrowable, throwThrowable, throwableById, updateThrowables } from './throwables.js';
import { updateBullets, updateEnemyShots, updateBombs, updateParticles } from './shots.js';
import { drawWorld, drawBackground } from './render.js';

// ---- stage layout: 5 maps x 10 stages ----

export const TOTAL_STAGES = 50;

const STAGE_NAMES = [
  // Map 1 — MEDAN MALAM (1-10)
  'FIRST LIGHT', 'THE FENCE', 'DEAD FIELDS', "NO MAN'S LAND", 'THE ABOMINATION',
  'THE LONG NIGHT', 'LAST BULLETS', 'THE SWARM', "DOOM'S GATE", 'DOOMBRINGER',
  // Map 2 — KOTA RERUNTUHAN (11-20)
  'THE RUINS', 'DUST AND ASH', 'BROKEN BOULEVARD', 'THE MARKET', 'PLAGUEBORN',
  'EMBER STREET', 'THE OVERPASS', 'DEAD SIGNAL', 'THE FOUNDRY', 'DREADNOUGHT',
  // Map 3 — RAWA BERACUN (21-30)
  'BLACK WATER', 'ROOT AND ROT', 'THE MARSH', 'HUNGER FIELDS', 'GRAVEKEEPER',
  'THE HOLLOW', 'LAST LIGHT', 'THE PALE COURT', 'THE THRONE', 'THE PALE KING',
  // Map 4 — KOTA BEKU (31-40)
  'FROZEN GATES', 'WHITEOUT', 'THE ICE ROAD', 'DEAD WINTER', 'FROSTMAW',
  'THE THAW', 'CRACKED ICE', 'THE BLIZZARD', 'COLD HARBOR', 'GLACIER KING',
  // Map 5 — JANTUNG KEGELAPAN (41-50)
  'THE THRESHOLD', 'DARK WATER', 'THE HOLLOW DARK', 'WHISPERS', 'VOIDLORD',
  'THE LONG DARK', 'LAST BREATH', 'THE ABYSS', 'DARK THRONE', 'THE DARK ONE',
];

// Starting coins when jumping straight into a later stage from PILIH STAGE.
const START_COINS = (stage) => 140 + (stage - 1) * 120;

// localStorage, guarded: file:// and sandboxed frames can throw.
function lsGet(key) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function lsSet(key, value) {
  try { window.localStorage.setItem(key, value); } catch { /* storage unavailable */ }
}

// Guided hints: shown once per moment (remembered in localStorage),
// only in real play — never in self-test or frozen shot scenes.
const HINTS = [
  { id: 's1-deploy', stage: 1, timeout: 25, text: 'Goal: hold the base for 50 stages across 5 maps. Deploy soldiers — press Q or tap an empty lane.',
    show: (g) => g.state === 'playing' && g.stage === 1 && g.soldiers.length === 0,
    done: (g) => g.soldiers.length > 0 },
  { id: 's1-shoot', stage: 1, timeout: 15, text: 'Zombies come from the right. Soldiers shoot on their own — you handle positioning.',
    show: (g) => g.state === 'playing' && g.stage === 1 && g.soldiers.length > 0 && g.kills === 0,
    done: (g) => g.kills > 0 },
  { id: 's1-skill', stage: 1, timeout: 15, text: 'Skills: press 1 = Airstrike (100 coins), bombs on a zombie cluster.',
    show: (g) => g.state === 'playing' && g.stage === 1 && g.kills > 0 && g.skillsUsed === 0,
    done: (g) => g.skillsUsed > 0 },
  { id: 's1-coins', stage: 1, timeout: 15, text: 'Dead zombies = coins. Coins buy weapon upgrades & relics in the between-stage shop.',
    show: (g) => g.state === 'playing' && g.stage === 1 && g.kills >= 3,
    done: (g) => g.state !== 'playing' },
  { id: 's1-draft', stage: 1, timeout: 30, text: 'Pick 1 relic first, then upgrade weapons in the shop before moving on.',
    show: (g) => g.state === 'draft' && g.stage === 1 && g.relics.length === 0,
    done: (g) => g.relics.length > 0 || g.state !== 'draft' },
  { id: 's2-new', stage: 2, timeout: 12, text: 'Stage 2: new zombies! The zombie list + how to beat them is at the start of each stage — or tap the ZOMBIE button in the HUD to peek.',
    show: (g) => g.state === 'playing' && g.stage === 2,
    done: () => false },
  { id: 's4-upgrade', stage: 4, timeout: 12, text: 'Stage 4: upgrade weapons in the between-stage shop — tier 3 deals 2x damage.',
    show: (g) => g.state === 'playing' && g.stage === 4,
    done: () => false },
  { id: 's5-boss', stage: 5, timeout: 16, text: 'BOSS: ABOMINATION! At 50% HP it enrages — save an Airstrike for phase 2.',
    show: (g) => g.state === 'playing' && g.bossRef && g.bossRef.type === 'abomination',
    done: (g) => !g.bossRef },
  { id: 's8-swarm', stage: 8, timeout: 12, text: 'Stage 8: the packs get denser — guard your chain & save skills for the tight moments.',
    show: (g) => g.state === 'playing' && g.stage === 8,
    done: () => false },
  { id: 's9-elite', stage: 9, timeout: 12, text: 'Stage 9: more elite zombies — focus fire on the ones closest to the base.',
    show: (g) => g.state === 'playing' && g.stage === 9,
    done: () => false },
  { id: 's10-boss', stage: 10, timeout: 16, text: 'BOSS: DOOMBRINGER, the end of Map 1! Stronger than ABOMINATION — at 50% HP it enrages. Use every skill!',
    show: (g) => g.state === 'playing' && g.bossRef && g.bossRef.type === 'doombringer',
    done: (g) => !g.bossRef },
  { id: 's11-map2', stage: 11, timeout: 16, text: 'MAP 2 — RUINED CITY! Zombies are stronger & faster, but kill coins are now ×2. New weapon: GRENADIER (Y) — area grenades, 210◉. Great for crowds.',
    show: (g) => g.state === 'playing' && g.stage === 11,
    done: () => false },
  { id: 's15-boss', stage: 15, timeout: 16, text: 'BOSS: PLAGUEBORN! It spawns spitters — at 50% HP it spits acid & speeds up the horde.',
    show: (g) => g.state === 'playing' && g.bossRef && g.bossRef.type === 'plagueborn',
    done: (g) => !g.bossRef },
  { id: 's20-boss', stage: 20, timeout: 16, text: 'BOSS: DREADNOUGHT, the end of Map 2! The thickest so far — at 50% HP it shockwaves. Save Airstrike & BOMB.',
    show: (g) => g.state === 'playing' && g.bossRef && g.bossRef.type === 'dreadnought',
    done: (g) => !g.bossRef },
  { id: 's21-map3', stage: 21, timeout: 16, text: 'MAP 3 — POISON SWAMP! The fiercest horde yet, but kill coins are ×3. New weapon: RAILGUNNER (U) — one rail slug through a whole lane, 240◉.',
    show: (g) => g.state === 'playing' && g.stage === 21,
    done: () => false },
  { id: 's31-map4', stage: 31, timeout: 16, text: 'MAP 4 — FROZEN CITY! Zombies get thicker (HP ×1.8) & faster, but kill coins are ×4. New weapon: CRYOGUNNER (I) — ice shots make zombies 70% slower for 2s, 270◉.',
    show: (g) => g.state === 'playing' && g.stage === 31,
    done: () => false },
  { id: 's41-map5', stage: 41, timeout: 16, text: 'MAP 5 — HEART OF DARKNESS, the final map! The thickest horde (HP ×2.1), kill coins ×5. New weapon: RPG (O) — big explosive rockets, 300◉. The strongest weapon in the game!',
    show: (g) => g.state === 'playing' && g.stage === 41,
    done: () => false },
  { id: 's3-leaper', stage: 3, timeout: 12, text: 'New zombie: Leaper — it leaps forward without warning! Counter with a Shotgunner up close.',
    show: (g) => g.state === 'playing' && g.stage === 3,
    done: () => false },
  { id: 's5-splitter', stage: 5, timeout: 12, text: 'New zombie: Splitter — on death it splits into 2 small Mites! Do not let the Mites through.',
    show: (g) => g.state === 'playing' && g.stage === 5,
    done: () => false },
  { id: 's12-juggernaut', stage: 12, timeout: 12, text: 'New zombie: Juggernaut — thick armor, rifle bullets bounce off. Counter with a Sniper.',
    show: (g) => g.state === 'playing' && g.stage === 12,
    done: () => false },
  { id: 's13-mortar', stage: 13, timeout: 12, text: 'New zombie: Mortar — it lobs acid from far away! Snipe it before it fires.',
    show: (g) => g.state === 'playing' && g.stage === 13,
    done: () => false },
  { id: 's14-rager', stage: 14, timeout: 12, text: 'New zombie: Rager — faster when its HP drops below half. Kill it fast before it rages.',
    show: (g) => g.state === 'playing' && g.stage === 14,
    done: () => false },
  { id: 's22-regenerator', stage: 22, timeout: 12, text: 'New zombie: Regenerator — it heals itself! Finish it with burst damage, do not chip away.',
    show: (g) => g.state === 'playing' && g.stage === 22,
    done: () => false },
  { id: 's22-swarmer', stage: 22, timeout: 12, text: 'New zombie: Swarmer — faster when close together. Split them up with a Barricade.',
    show: (g) => g.state === 'playing' && g.stage === 22,
    done: () => false },
  { id: 's23-bloater', stage: 23, timeout: 12, text: 'New zombie: Bloater — explodes BIG on death, hurting soldiers & other zombies. Kill it from far away!',
    show: (g) => g.state === 'playing' && g.stage === 23,
    done: () => false },
  { id: 's32-blinker', stage: 32, timeout: 12, text: 'New zombie: Blinker — it blinks forward without warning! Do not be surprised when it shows up ahead.',
    show: (g) => g.state === 'playing' && g.stage === 32,
    done: () => false },
  { id: 's33-shieldbearer', stage: 33, timeout: 12, text: 'New zombie: Shieldbearer — its shield protects nearby zombies. Kill it first.',
    show: (g) => g.state === 'playing' && g.stage === 33,
    done: () => false },
  { id: 's34-freezer', stage: 34, timeout: 12, text: 'New zombie: Freezer — its ice shots slow your soldiers’ fire. Snipe it first.',
    show: (g) => g.state === 'playing' && g.stage === 34,
    done: () => false },
  { id: 's42-voidwalker', stage: 42, timeout: 12, text: 'New zombie: Voidwalker — sometimes phases out, bullets pass through. Use bombs & molotovs while it phases.',
    show: (g) => g.state === 'playing' && g.stage === 42,
    done: () => false },
  { id: 's43-summoner', stage: 43, timeout: 12, text: 'New zombie: Summoner — it keeps summoning shamblers. Kill it before the horde swells.',
    show: (g) => g.state === 'playing' && g.stage === 43,
    done: () => false },
  { id: 's44-reaper', stage: 44, timeout: 12, text: 'New zombie: Reaper — its first slash is deadly. Never let it reach your squad.',
    show: (g) => g.state === 'playing' && g.stage === 44,
    done: () => false },
  { id: 's35-boss', stage: 35, timeout: 16, text: 'BOSS: FROSTMAW! It summons freezers — at 50% HP it frost-novas & spits acid.',
    show: (g) => g.state === 'playing' && g.bossRef && g.bossRef.type === 'frostmaw',
    done: (g) => !g.bossRef },
  { id: 's40-boss', stage: 40, timeout: 16, text: 'BOSS: GLACIER KING, the end of Map 4! It summons juggernauts — at 50% HP it shockwaves.',
    show: (g) => g.state === 'playing' && g.bossRef && g.bossRef.type === 'glacierking',
    done: (g) => !g.bossRef },
  { id: 's45-boss', stage: 45, timeout: 16, text: 'BOSS: VOIDLORD! It summons voidwalkers — at 50% HP it spits acid & speeds up the horde.',
    show: (g) => g.state === 'playing' && g.bossRef && g.bossRef.type === 'voidlord',
    done: (g) => !g.bossRef },
  { id: 's50-boss', stage: 50, timeout: 16, text: 'FINAL BOSS: THE DARK ONE! The strongest boss in the game — at 50% HP it shockwaves + spits acid. Use EVERYTHING you have!',
    show: (g) => g.state === 'playing' && g.bossRef && g.bossRef.type === 'darkone',
    done: (g) => !g.bossRef },
  { id: 's25-boss', stage: 25, timeout: 16, text: 'BOSS: GRAVEKEEPER! It summons screamers — at 50% HP it spits acid & speeds up the horde.',
    show: (g) => g.state === 'playing' && g.bossRef && g.bossRef.type === 'gravekeeper',
    done: (g) => !g.bossRef },
  { id: 's30-boss', stage: 30, timeout: 16, text: 'BOSS: THE PALE KING, the end of Map 3! At 50% HP it shockwaves + spits acid. Use every skill!',
    show: (g) => g.state === 'playing' && g.bossRef && g.bossRef.type === 'paleking',
    done: (g) => !g.bossRef },
  { id: 'shop-throw', stage: null, timeout: 20, text: 'The shop sells throwables: BOMB, MOLOTOV, ATOM BOMB — buy them with coins, for emergencies in a stage.',
    show: (g) => g.state === 'draft' && g.draftChoices.length === 0 && !g.ownsAnyThrowable() && g.coins >= 40,
    done: (g) => g.ownsAnyThrowable() || g.state !== 'draft' },
  { id: 'throw-first', stage: null, timeout: 15, text: 'You have throwables! Press 4/5/6 or tap the button, then tap the field to throw.',
    show: (g) => g.state === 'playing' && g.ownsAnyThrowable() && (g.throwablesThrown || 0) === 0,
    done: (g) => (g.throwablesThrown || 0) > 0 },
];

export const W = 960;
export const H = 640;
const LANES = 5;
const COLS = 5;

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Game {
  constructor() {
    this.canvas = $('game');
    this.ctx = this.canvas.getContext('2d');
    this.sound = new SoundBank();
    this.rng = seeded(20261202);
    this.reset();
    this.state = 'title';
    this.selectedType = 'rifleman';
    this.selectedSoldier = null;
    this.frozen = false;
    this.skipIntro = false;
    this.selfTestMode = false;
    this.muted = false;
    this.bestScore = 0;
    this.clearedStage = 0;
    this.stageFilter = null; // stage list filtered to one map, or null = all maps
    this.hintsSeen = new Set();
    try {
      const best = Number(lsGet('deadline_best') || 0);
      if (Number.isFinite(best) && best > 0) this.bestScore = best;
      // Progress key v2: the test build is hosted on the same origin
      // (same muse.ai host) so it shares this localStorage, and its
      // forced clearedStage=50 once leaked into the old progress key
      // and unlocked every map/stage in the real game too. v2 starts a
      // fresh, locked save; the best-score key is untouched.
      const cleared = Number(lsGet('deadline_cleared_v2') || 0);
      if (Number.isFinite(cleared) && cleared > 0) this.clearedStage = Math.min(TOTAL_STAGES, Math.floor(cleared));
      if (lsGet('deadline_muted') === '1') {
        this.muted = true;
        this.sound.setMuted(true);
      }
      const seen = JSON.parse(lsGet('deadline_hints_seen') || '[]');
      if (Array.isArray(seen)) this.hintsSeen = new Set(seen.filter((x) => typeof x === 'string'));
    } catch { /* storage unavailable — keep defaults */ }
    this.buildDeployBar();
    this.buildSkillBar();
    this.buildThrowBar();
    this.bindInput();
    this.syncHUD();
    this.syncMenu();
  }

  reset() {
    this.time = 0;
    this.stage = 1;
    this.score = 0;
    this.coins = 140;
    this.kills = 0;
    this.stageKills = 0;
    this.chain = 1;
    this.chainMax = 12;
    this.chainPerKill = 1;
    this.bestChain = 1;
    this.baseHp = 100;
    this.baseMaxHp = 100;
    this.baseX = 100;
    this.zombies = [];
    this.soldiers = [];
    this.bullets = [];
    this.enemyShots = [];
    this.particles = [];
    this.floatTexts = [];
    this.pendingBombs = [];
    this.barricades = [];
    this.weaponTiers = { rifleman: 1, shotgunner: 1, sniper: 1, lmg: 1, flamethrower: 1, grenadier: 1, railgunner: 1, cryogunner: 1, rpg: 1 };
    this.relics = [];
    this.skillTimers = { airstrike: 0, freeze: 0, barricade: 0 };
    this.skillsUsed = 0;
    this.throwables = { bomb: 0, molotov: 0, atombomb: 0 };
    this.fireZones = [];
    this.selectedThrowable = null;
    this.aimDef = null;
    this.aimX = null;
    this.aimY = null;
    this.throwablesThrown = 0;
    this.dmgMult = 1;
    this.rateMult = 1;
    this.rangeMult = 1;
    this.coinMult = 1;
    this.skillCdMult = 1;
    this.critChance = 0;
    this.globalSlow = 0;
    this.soldierRegen = 0;
    this.extraBombs = 0;
    this.freezeBonus = 0;
    this.spawnQueue = [];
    this.spawnIndex = 0;
    this.spawnClock = 0;
    this.maxAlive = 0;
    this.runStartStage = 1;
    this.bossRef = null;
    this.hintCurrent = null;
    this.hintShownAt = 0;
    this.peekOpen = false;
    this.draftChoices = [];
    this.shopBoughtCd = false;
  }

  laneY(lane) { return 120 + lane * 104; }
  colX(col) { return 170 + col * 100; }

  // The current map's render palette (sky, lane tints).
  mapTheme() {
    return mapDef(this.stage).palette;
  }
  soldierDef(type) { return SOLDIER_TYPES[type]; }

  weaponRange(type) {
    const def = SOLDIER_TYPES[type];
    return def.range * (this.rangeMult || 1);
  }

  // ---- economy, chain, kills ----

  addParticles(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      this.particles.push({
        x, y,
        vx: (Math.random() - 0.5) * 160, vy: (Math.random() - 0.7) * 140,
        life: 0.4 + Math.random() * 0.4, maxLife: 0.8, color,
      });
    }
  }

  addFloatText(x, y, text, color) {
    this.floatTexts.push({ x, y, text, color, life: 1.1, maxLife: 1.1 });
  }

  addBullet(b) { this.bullets.push(b); }

  addEnemyShot(x, y, target, dmg = 9, chill = false) {
    this.enemyShots.push({ x, y, vx: 190, dmg, chill, lane: target.lane, dead: false });
  }

  addBarricade(lane) {
    // One barricade per lane at most: refresh the old one instead of stacking.
    const old = this.barricades.find((b) => b.lane === lane);
    if (old) { old.hp = old.maxHp; return; }
    this.barricades.push({ lane, x: 132, y: this.laneY(lane), hp: 350, maxHp: 350, radius: 12 });
    this.addFloatText(132, this.laneY(lane) - 34, 'BARRICADE UP', '#ffb703');
  }

  removeBlocker(blocker) {
    if (blocker.kind === 'barricade') {
      this.barricades = this.barricades.filter((b) => b !== blocker);
      this.addParticles(blocker.x, blocker.y, 12, '#8a6a3b');
    } else if (this.soldiers.includes(blocker)) {
      // Chewed to death: the bite already took the HP to <= 0, so the
      // soldier is removed here with the full death effects — routing
      // through damageSoldier() would do nothing, its guard refuses a
      // soldier whose HP is already <= 0 (that was the immortal-soldier
      // bug). Membership in the array is the guard against a double
      // death: the chain is cut exactly once.
      this.soldiers = this.soldiers.filter((o) => o !== blocker);
      if (this.selectedSoldier === blocker) this.selectedSoldier = null;
      this.chain = Math.max(1, Math.floor(this.chain / 2));
      this.addFloatText(blocker.x, blocker.y - 30, 'SOLDIER DOWN', '#ff5d5d');
      this.addParticles(blocker.x, blocker.y, 14, '#ff5d5d');
      this.sound.hurt();
    }
  }

  // The nearest soldier or barricade in `lane` in front of x (smaller x).
  blockerAhead(lane, x) {
    let best = null;
    let bestX = -Infinity;
    for (const s of this.soldiers) {
      if (s.lane === lane && s.x < x && s.x > bestX) { best = s; bestX = s.x; }
    }
    for (const b of this.barricades) {
      if (b.lane === lane && b.x < x && b.x > bestX) { best = b; bestX = b.x; }
    }
    if (!best) return null;
    if (best.hp === undefined) return null;
    best.kind = this.barricades.includes(best) ? 'barricade' : 'soldier';
    best.radius = best.kind === 'barricade' ? 12 : 14;
    return best;
  }

  nearestSoldierInLane(lane, xMin, xMax) {
    let best = null;
    let bestX = -Infinity;
    for (const s of this.soldiers) {
      if (s.lane === lane && s.x >= xMin && s.x <= xMax && s.x > bestX) { best = s; bestX = s.x; }
    }
    return best;
  }

  damageZombie(z, amount, isBullet) {
    if (z.dead) return;
    let dmg = amount * (this.dmgMult || 1);
    if (isBullet && z.armor) dmg *= (1 - z.armor);
    // A shieldbearer's aura protects zombies near it in the same lane:
    // bullets deal 30% less. Area damage (bombs, molotov, flame) is
    // unaffected — that's the counter.
    if (isBullet) {
      for (const o of this.zombies) {
        if (!o.dead && o.shield && o !== z && o.lane === z.lane && Math.abs(o.x - z.x) < 120) { dmg *= 0.7; break; }
      }
    }
    if (this.critChance > 0 && Math.random() < this.critChance) {
      dmg *= 2;
      this.addFloatText(z.x, z.y - 24, 'CRIT', '#ffd23e');
    }
    z.hp -= dmg;
    z.hitFlash = 0.09;
    if (z.hp <= 0) this.killZombie(z);
  }

  killZombie(z) {
    if (z.dead) return;
    z.dead = true;
    this.kills++;
    this.stageKills++;
    // Kill bounty scales with the map: x1 on map 1, x2 on map 2, x3 on
    // map 3, x4 on map 4, x5 on map 5 (times the relic coin bonus).
    const coins = Math.round(z.bounty * (this.coinMult || 1) * coinMultFor(this.stage));
    this.coins += coins;
    this.score += z.score * this.chain;
    this.addFloatText(z.x, z.y - 22, `+${z.score * this.chain}`, '#ffe66d');
    this.addParticles(z.x, z.y, z.boss ? 26 : 8, z.color);
    this.sound.zombieDie();
    // Splitters hatch 2 mites where they died. Exploders (and the
    // bloater's bigger blast) hurt soldiers and zombies nearby — the
    // bloater's blast is bigger and nastier than a plain exploder's.
    if (z.splits) {
      for (let i = 0; i < 2; i++) {
        const m = makeZombie(z.splits, z.lane, z.x + (i === 0 ? -14 : 14), this.stage);
        this.zombies.push(m);
        this.addParticles(m.x, m.y, 6, '#ffb703');
      }
    }
    if (z.type === 'exploder' || z.explodes) {
      this.sound.explode();
      this.addParticles(z.x, z.y, 16, '#ff6b35');
      const radius = z.blastRadius || 70;
      const soldierDmg = z.blastSoldierDmg || 25;
      const zombieDmg = z.blastZombieDmg || 40;
      for (const s of [...this.soldiers]) {
        if (Math.abs(s.x - z.x) < radius && Math.abs(s.y - z.y) < radius) this.damageSoldier(s, soldierDmg);
      }
      for (const o of [...this.zombies]) {
        if (o !== z && !o.dead && Math.abs(o.x - z.x) < radius && Math.abs(o.y - z.y) < radius) {
          this.damageZombie(o, zombieDmg, false);
        }
      }
    }
    if (z.boss) {
      this.bossRef = null;
      this.addFloatText(480, 200, `${z.name} DOWN! +${z.score * this.chain}`, '#ff9f1c');
      this.sound.roar();
    }
    this.chain = Math.min(this.chainMax, this.chain + (this.chainPerKill || 1));
    this.bestChain = Math.max(this.bestChain, this.chain);
  }

  damageSoldier(s, dmg) {
    // Membership is the death guard, not HP alone: a soldier already
    // removed (chewed, blasted, slammed) must never be killed twice
    // and cut the chain twice, whatever its HP reads now.
    if (s.hp <= 0 || !this.soldiers.includes(s)) return;
    s.hp -= dmg;
    if (s.hp <= 0) {
      this.soldiers = this.soldiers.filter((o) => o !== s);
      if (this.selectedSoldier === s) this.selectedSoldier = null;
      this.chain = Math.max(1, Math.floor(this.chain / 2));
      this.addFloatText(s.x, s.y - 30, 'SOLDIER DOWN', '#ff5d5d');
      this.addParticles(s.x, s.y, 14, '#ff5d5d');
      this.sound.hurt();
    }
  }

  damageBase(dmg, z) {
    this.baseHp -= dmg;
    this.sound.hurt();
    this.addFloatText(this.baseX + 10, 130, `-${dmg} BASE`, '#ff3b30');
    if (this.baseHp <= 0) {
      this.baseHp = 0;
      this.gameOver();
    }
  }

  // ---- boss specials ----

  bossSlam(z) {
    for (const s of [...this.soldiers]) {
      if (s.lane === z.lane && Math.abs(s.x - z.x) < 140) this.damageSoldier(s, 30);
    }
    this.addParticles(z.x - 60, z.y, 18, '#ff3b30');
    this.addFloatText(z.x - 60, z.y - 40, 'SLAM!', '#ff3b30');
    this.sound.explode();
  }

  bossSpit(z) {
    const targets = [...this.soldiers].sort((a, b) => Math.abs(a.x - z.x) - Math.abs(b.x - z.x)).slice(0, 3);
    for (const t of targets) this.addEnemyShot(z.x - 20, z.y, t);
  }

  bossShockwave(z) {
    for (const s of [...this.soldiers]) {
      if (s.lane === z.lane) this.damageSoldier(s, 25);
    }
    this.addFloatText(z.x - 80, z.y - 44, 'SHOCKWAVE!', '#ff9f1c');
    this.sound.explode();
  }

  spawnMinion(z, type) {
    // Minion summons respect the same concurrency cap as the spawn
    // queue, so a summoning boss can't flood the field past it.
    if (this.zombies.filter((o) => !o.dead).length >= 60) return;
    const m = makeZombie(type, z.lane, z.x + 40, this.stage);
    this.zombies.push(m);
    this.addParticles(m.x, m.y, 8, '#b366ff');
  }

  screamBoost(z) {
    for (const o of this.zombies) {
      if (!o.dead && Math.abs(o.x - z.x) < 160 && Math.abs(o.y - z.y) < 110) {
        o.boostUntil = Math.max(o.boostUntil, this.time + 3);
      }
    }
  }

  // ---- deploy / move / sell ----

  cellAt(px, py) {
    for (let lane = 0; lane < LANES; lane++) {
      if (Math.abs(py - this.laneY(lane)) > 44) continue;
      for (let col = 0; col < COLS; col++) {
        if (Math.abs(px - this.colX(col)) < 36) return { lane, col };
      }
    }
    return null;
  }

  soldierAt(lane, col) {
    return this.soldiers.find((s) => s.lane === lane && s.col === col) || null;
  }

  deploySoldier(type, lane, col) {
    const def = SOLDIER_TYPES[type];
    if (!def) return false;
    // A weapon only deploys from its map onward — no RPG on map 1,
    // no grenadier before map 2. The deploy bar hides locked weapons,
    // but the keyboard path goes through here too.
    if ((def.minMap || 1) > mapOf(this.stage)) return false;
    if (this.soldierAt(lane, col)) return false;
    if (this.coins < def.cost) {
      this.setStatus(`Not enough coins for ${def.name} (${def.cost}).`);
      return false;
    }
    this.coins -= def.cost;
    const s = makeSoldier(type, lane, col, this.colX(col), this.laneY(lane));
    this.soldiers.push(s);
    this.sound.deploy();
    this.addParticles(s.x, s.y, 6, def.color);
    return true;
  }

  moveSoldier(s, lane, col) {
    if (s.moveCd > 0) return false;
    if (this.soldierAt(lane, col)) return false;
    s.lane = lane;
    s.col = col;
    s.x = this.colX(col);
    s.y = this.laneY(lane);
    s.moveCd = 1;
    this.sound.deploy();
    return true;
  }

  sellSoldier(s) {
    const refund = Math.floor(SOLDIER_TYPES[s.type].cost / 2);
    this.coins += refund;
    this.soldiers = this.soldiers.filter((o) => o !== s);
    if (this.selectedSoldier === s) this.selectedSoldier = null;
    this.setStatus(`Sold ${SOLDIER_TYPES[s.type].name} for ${refund} coins.`);
    this.syncHUD();
  }

  // ---- stage flow ----

  startRun(fromStage = 1) {
    this.reset();
    this.runStartStage = fromStage;
    this.coins = START_COINS(fromStage);
    this.selectedType = 'rifleman';
    this.selectedSoldier = null;
    this.state = 'playing';
    this.hideOverlays();
    this.startStage(fromStage);
  }

  startStage(n) {
    this.hideHint(false);
    this.stage = n;
    const comp = stageComposition(n);
    this.spawnQueue = comp.queue;
    this.spawnIndex = 0;
    this.spawnClock = 0;
    this.stageKills = 0;
    this.state = 'playing';
    this.hideOverlays();
    // The deploy bar follows the map: new weapons appear as their map
    // unlocks, and locked ones disappear when jumping back to stage 1.
    this.buildDeployBar();
    this.syncIncoming();
    this.closeIncomingPeek();
    // The stage briefing shows first: the incoming list lives in the
    // stage-intro overlay, never on the field while zombies walk. The
    // player reads it, then taps MULAI STAGE. Self-test and frozen
    // screenshot scenes skip the intro and start playing at once.
    if (this.skipIntro || this.frozen) {
      this.state = 'playing';
      this.hideOverlays();
    } else {
      this.showStageIntro();
    }
    this.setStatus(`Stage ${n} — hold the line!`);
  }

  // Stage-intro briefing: zombie types, counts, counter hints and the
  // difficulty label for the stage about to start.
  showStageIntro() {
    this.state = 'intro';
    this.syncIncoming();
    this.showOverlay('overlay-intro');
  }

  // The player read the briefing and starts the stage.
  beginStage() {
    if (this.state !== 'intro') return;
    this.state = 'playing';
    this.hideOverlays();
  }

  // Peek at the incoming list mid-stage from the HUD button: a compact
  // centered panel; the game freezes while it is open, so the player
  // can read it without zombies eating the base.
  toggleIncomingPeek() {
    if (this.state !== 'playing') return;
    this.peekOpen = !this.peekOpen;
    $('incoming').classList.toggle('open', this.peekOpen);
  }

  closeIncomingPeek() {
    this.peekOpen = false;
    const panel = $('incoming');
    if (panel) panel.classList.remove('open');
  }

  stageClear() {
    this.closeIncomingPeek();
    this.sound.stageClear();
    if (!this.selfTestMode) {
      this.clearedStage = Math.max(this.clearedStage || 0, this.stage);
      lsSet('deadline_cleared_v2', String(this.clearedStage));
    }
    // Stage-clear bonus scales with the map: 40 / 80 / 120 / 160 / 200 coins.
    const clearBonus = 40 * coinMultFor(this.stage);
    this.coins += clearBonus;
    this.addFloatText(480, 120, `STAGE CLEAR +${clearBonus}◉`, '#ffb703');
    if (this.stage >= TOTAL_STAGES) {
      this.victory();
      return;
    }
    this.state = 'draft';
    this.draftChoices = draftRelics(this.relics);
    this.shopBoughtCd = false;
    this.buildDraft();
    this.showOverlay('overlay-draft');
    $('draft-stage').textContent = `${this.stage + 1} · MAP ${mapOf(this.stage + 1)} · ${difficultyFor(this.stage + 1)}`;
    $('draft-coins').textContent = String(this.coins);
  }

  nextStage() {
    this.startStage(this.stage + 1);
  }

  // ---- pause menu ----
  // The game truly stops while paused (update() returns early), and the
  // pause screen is a full menu: resume, restart the run from its
  // starting stage, sound on/off, and quit back to the main menu.
  // Quitting abandons the run but keeps cleared-stage progress — that
  // was already saved in localStorage when each stage cleared.
  pauseGame() {
    if (this.state !== 'playing') return;
    this.closeIncomingPeek();
    this.state = 'paused';
    this.hideHint(false);
    this.syncPauseMenu();
    this.showOverlay('overlay-pause');
  }

  resumeGame() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.hideOverlays();
  }

  restartRun() {
    this.startRun(this.runStartStage || 1);
  }

  // Retry the stage that was just lost: a fresh run starting at
  // this.stage — exactly like starting that stage from PILIH STAGE:
  // clean relics, weapon tiers and throwables, base HP 100, and the
  // stage's normal starting coins. The pause menu's MULAI ULANG stays
  // on restartRun() (back to the run's starting stage) and is untouched.
  retryStage() {
    this.startRun(this.stage);
  }

  quitToMenu() {
    this.closeIncomingPeek();
    this.state = 'title';
    this.hideOverlays();
    this.showOverlay('overlay-title');
    this.syncMenu();
    this.syncHUD();
  }

  syncPauseMenu() {
    const soundBtn = $('btn-pause-sound');
    if (soundBtn) soundBtn.textContent = this.muted ? '♪ SOUND: OFF' : '♪ SOUND: ON';
  }

  victory() {
    this.state = 'victory';
    this.saveBest();
    $('victory-score').textContent = String(this.score);
    const killsEl = $('victory-kills');
    if (killsEl) killsEl.textContent = String(this.kills);
    const stats = $('victory-stats');
    if (stats) stats.textContent = `${this.kills} kills · all 50 stages cleared · all 10 bosses down · 5 maps cleared`;
    this.showOverlay('overlay-victory');
    this.sound.victory();
  }

  gameOver() {
    this.closeIncomingPeek();
    this.state = 'gameover';
    this.saveBest();
    $('final-score').textContent = String(this.score);
    $('final-stage').textContent = String(this.stage);
    $('final-kills').textContent = String(this.kills);
    $('final-chain').textContent = `x${this.bestChain}`;
    // The retry says which stage it goes back to — the one just lost.
    $('btn-restart').textContent = `↻ RETRY — STAGE ${this.stage} (R)`;
    this.showOverlay('overlay-gameover');
    this.sound.gameOver();
  }

  // Best score, kept in localStorage and shown on the menu.
  saveBest() {
    if (this.selfTestMode) return;
    if (this.score > (this.bestScore || 0)) {
      this.bestScore = this.score;
      lsSet('deadline_best', String(this.bestScore));
    }
  }

  // ---- shop ----

  buyWeaponTier(type) {
    const tier = this.weaponTiers[type] || 1;
    if (tier >= MAX_WEAPON_TIER) return false;
    const cost = WEAPON_TIER_COST[tier + 1];
    if (this.coins < cost) return false;
    this.coins -= cost;
    this.weaponTiers[type] = tier + 1;
    this.sound.coin();
    this.buildDraft();
    this.syncHUD();
    return true;
  }

  buyRepair() {
    if (this.coins < 40 || this.baseHp >= this.baseMaxHp) return false;
    this.coins -= 40;
    this.baseHp = Math.min(this.baseMaxHp, this.baseHp + 25);
    this.sound.coin();
    this.buildDraft();
    this.syncHUD();
    return true;
  }

  buyCooldown() {
    if (this.shopBoughtCd || this.coins < 80) return false;
    this.coins -= 80;
    this.shopBoughtCd = true;
    this.skillCdMult = (this.skillCdMult || 1) * 0.85;
    this.sound.coin();
    this.buildDraft();
    this.syncHUD();
    return true;
  }

  ownsAnyThrowable() {
    return Object.values(this.throwables || {}).some((n) => n > 0);
  }

  buyThrowableItem(id) {
    if (!buyThrowable(this, id)) return false;
    this.buildShop();
    this.syncHUD();
    return true;
  }

  // ---- update ----

  update(dt) {
    // The game truly stops while paused: zombies, timers and skills
    // freeze (the frame loop still renders, but nothing advances).
    // Same while the incoming peek panel is open.
    if (this.state === 'paused' || this.peekOpen) return;
    this.time += dt;
    updateSkills(this, dt);
    updateBombs(this);
    updateThrowables(this, dt);
    updateParticles(this, dt);
    this.updateHints();
    if (this.state !== 'playing') return;

    // Spawn the queue on its clock. At most MAX_ALIVE zombies walk the
    // field at once — extra spawns wait, so phones never lag even on the
    // biggest waves (stage 50 queues ~600).
    const MAX_ALIVE = 60;
    while (this.spawnIndex < this.spawnQueue.length && this.spawnClock >= this.spawnQueue[this.spawnIndex].at) {
      if (this.zombies.length >= MAX_ALIVE) break;
      const ev = this.spawnQueue[this.spawnIndex++];
      const lane = Math.floor(Math.random() * LANES);
      const z = makeZombie(ev.type, lane, 960, this.stage);
      this.zombies.push(z);
      if (z.boss) {
        this.bossRef = z;
        this.sound.roar();
        this.addFloatText(480, 150, `${z.name} APPROACHES`, '#ff3b30');
      }
    }
    this.spawnClock += dt;
    // Track the peak LIVE zombie count (dead-but-unfiltered entries
    // don't count) — the concurrency cap is 60, plus at most 2 mites
    // hatching from one splitter death.
    this.maxAlive = Math.max(this.maxAlive || 0, this.zombies.filter((z) => !z.dead).length);

    for (const z of this.zombies) {
      // Barbed Wire slows the whole horde: scale the frame for zombies.
      updateZombie(z, this, dt * (this.globalSlow ? (1 - this.globalSlow) : 1));
    }
    this.zombies = this.zombies.filter((z) => !z.dead);

    for (const s of this.soldiers) {
      if (this.soldierRegen) s.hp = Math.min(s.maxHp, s.hp + this.soldierRegen * dt);
      updateSoldier(s, this, dt);
    }
    updateBullets(this, dt);
    updateEnemyShots(this, dt);

    // Stage clear: queue spent and the field empty.
    if (this.spawnIndex >= this.spawnQueue.length && this.zombies.length === 0) {
      this.stageClear();
    }
  }

  render() {
    drawWorld(this.ctx, this);
    this.syncHUD();
  }

  // ---- HUD and overlays ----

  setStatus(msg) {
    const el = $('status');
    if (el) el.textContent = msg;
  }

  showOverlay(id) {
    for (const o of ['overlay-title', 'overlay-howto', 'overlay-maps', 'overlay-stages', 'overlay-draft', 'overlay-gameover', 'overlay-victory', 'overlay-pause', 'overlay-intro']) {
      $(o).classList.add('hidden');
    }
    if (id) $(id).classList.remove('hidden');
    if (id === 'overlay-title') this.syncMenu();
    if (id === 'overlay-maps') this.buildMapList();
    if (id === 'overlay-stages') this.buildStageList();
  }

  hideOverlays() {
    this.showOverlay(null);
  }

  syncIncoming() {
    const comp = stageComposition(this.stage);
    const counts = {};
    for (const ev of comp.queue) {
      if (ev.boss) continue;
      counts[ev.type] = (counts[ev.type] || 0) + 1;
    }
    $('incoming-stage').textContent = `MAP ${mapOf(this.stage)} · STAGE ${this.stage} · DIFFICULTY: ${difficultyFor(this.stage)}`;
    const list = $('incoming-list');
    list.innerHTML = '';
    for (const [type, count] of Object.entries(counts)) {
      const def = ZOMBIE_TYPES[type];
      const row = document.createElement('div');
      row.className = 'incoming-row';
      row.title = def.hint;
      row.innerHTML = `<span class="dot" style="background:${def.color}"></span><b>${count}× ${def.name}</b><i>${def.hint}</i>`;
      list.appendChild(row);
    }
    if (comp.boss) {
      const row = document.createElement('div');
      row.className = 'incoming-row boss-row';
      row.title = BOSS_TYPES[comp.boss].hint;
      row.innerHTML = `<span class="dot" style="background:#ff3b30"></span><b>BOSS: ${BOSS_TYPES[comp.boss].name}</b><i>${BOSS_TYPES[comp.boss].hint}</i>`;
      list.appendChild(row);
    }
    // The same list fills the stage-intro briefing — the player reads
    // it before the stage starts, never while zombies are walking.
    const introList = $('intro-list');
    if (introList) introList.innerHTML = list.innerHTML;
    const introTitle = $('intro-title');
    if (introTitle) introTitle.textContent = `STAGE ${this.stage} — ${STAGE_NAMES[this.stage - 1]}`;
    const introMeta = $('intro-meta');
    if (introMeta) introMeta.textContent = `MAP ${mapOf(this.stage)} · ${mapDef(this.stage).name} · DIFFICULTY: ${difficultyFor(this.stage)}`;
  }

  // Zombies still to kill this stage: not yet spawned + still alive on
  // the field. Splits and summons raise it honestly — they really are
  // more zombies to kill. Exactly 0 when the stage is clear.
  remainingZombies() {
    return Math.max(0, (this.spawnQueue.length - this.spawnIndex)
      + this.zombies.filter((z) => !z.dead).length);
  }

  syncHUD() {
    const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    set('hud-score', String(this.score));
    set('hud-chain', this.chain > 1 ? `CHAIN x${this.chain}` : '');
    set('hud-base', `BASE ${Math.max(0, Math.ceil(this.baseHp))}/${this.baseMaxHp}`);
    set('hud-stage', `MAP ${mapOf(this.stage)} · STAGE ${this.stage}/${TOTAL_STAGES}`);
    const mapMult = coinMultFor(this.stage);
    set('hud-coins', mapMult > 1 ? `◉ ${this.coins} ×${mapMult}` : `◉ ${this.coins}`);
    // Kill counter for this stage + zombies still to kill. Shown only
    // while a stage is running (playing / paused / intro) — never on
    // the menu, draft, victory or game-over screens.
    set('hud-kills-text', `☠ ${this.stageKills || 0} KILLED · ${this.remainingZombies()} LEFT`);
    const killsRow = $('hud-kills');
    if (killsRow) killsRow.classList.toggle('hidden', !['playing', 'paused', 'intro'].includes(this.state));
    // Owned relics are deliberately NOT displayed anywhere during play:
    // their effects apply (draft + applyRelic), but no glyph chips are
    // shown in the HUD — effects only, by the player's request.
    const bossBox = $('hud-boss');
    if (bossBox) {
      // The bar only shows for a boss that is alive and still on the
      // field — a stale bossRef (boss already dead, e.g. at the base)
      // can never leave a dead bar on screen.
      if (this.bossRef && !this.bossRef.dead && this.zombies.includes(this.bossRef)) {
        bossBox.classList.remove('hidden');
        set('boss-name', `${this.bossRef.name}${this.bossRef.phase === 2 ? ' — ENRAGED' : ''}`);
        const fill = $('boss-fill');
        if (fill) fill.style.width = `${Math.max(0, (this.bossRef.hp / this.bossRef.maxHp) * 100)}%`;
      } else {
        bossBox.classList.add('hidden');
      }
    }
    // Deploy buttons: cost + affordability.
    for (const [type, def] of Object.entries(SOLDIER_TYPES)) {
      const btn = document.querySelector(`#deploy-bar [data-type="${type}"]`);
      if (!btn) continue;
      btn.classList.toggle('selected', this.selectedType === type);
      btn.classList.toggle('cant', this.coins < def.cost);
      const costEl = btn.querySelector('.cost');
      if (costEl) costEl.textContent = `${def.cost}◉ · T${this.weaponTiers[type] || 1}`;
    }
    // Skill buttons: cooldown sweep + affordability. Three states at a
    // glance: ready + affordable (bright, shows the key), on cooldown
    // (dimmed, shows the countdown), too expensive (greyed, cost in red).
    for (const s of SKILLS) {
      const btn = document.querySelector(`#skill-bar [data-skill="${s.id}"]`);
      if (!btn) continue;
      const left = this.skillTimers[s.id] || 0;
      btn.classList.toggle('ready', left <= 0);
      btn.classList.toggle('cant', this.coins < (s.cost || 0));
      const cd = btn.querySelector('.cd');
      if (cd) cd.textContent = left > 0 ? `${Math.ceil(left)}s` : s.key;
    }
    // Throwable buttons: owned count + armed state.
    for (const t of THROWABLES) {
      const btn = document.querySelector(`#throw-bar [data-throw="${t.id}"]`);
      if (!btn) continue;
      const owned = this.throwables[t.id] || 0;
      btn.classList.toggle('armed', this.selectedThrowable === t.id);
      btn.classList.toggle('empty', owned <= 0);
      const count = btn.querySelector('.count');
      if (count) count.textContent = `×${owned}`;
    }
    // Control bars (left column: deploy + skills/throws, and the
    // bottom bar) only show while a stage is actually being played:
    // the menu, how-to and stage screens stay clean — and so does the
    // between-stage upgrade (draft/shop): during 'draft' only the
    // upgrade UI shows, no weapon bars at all. The bars come back on
    // their own when the next stage starts playing, because syncHUD
    // runs every frame and re-toggles this class by state.
    const wrap = $('wrap');
    if (wrap) {
      const inRun = this.state === 'playing' || this.state === 'paused';
      wrap.classList.toggle('menu-mode', !inRun);
    }
    // Selected soldier panel: rebuild only when the selection or its HP changes,
    // so the Sell button is never swapped out from under a click.
    const panel = $('selected-info');
    if (panel) {
      const s = this.selectedSoldier;
      const key = s ? `${s.type}:${s.lane}:${s.col}:${Math.ceil(s.hp)}:${s.kills}` : `none:${this.selectedType}`;
      if (key !== this._panelKey) {
        this._panelKey = key;
        if (s) {
          const def = SOLDIER_TYPES[s.type];
          panel.innerHTML = `<b>${def.name}</b> · HP ${Math.ceil(s.hp)}/${s.maxHp} · ${s.kills} kills ` +
            `<button id="btn-sell">Sell +${Math.floor(def.cost / 2)}◉</button> <i>click a cell to move</i>`;
          const sell = $('btn-sell');
          if (sell) sell.onclick = () => this.sellSoldier(s);
        } else {
          panel.innerHTML = `<i>Click a soldier to inspect it, or a cell to deploy the selected ${SOLDIER_TYPES[this.selectedType].name}.</i>`;
        }
      }
    }
  }

  buildDeployBar() {
    const bar = $('deploy-bar');
    bar.innerHTML = '';
    // Only the current map's weapons: the base 5 on map 1, one more
    // per map, 9 total on map 5. If the selected weapon is not on this
    // map (jumped back to an early stage), fall back to the rifleman.
    const visible = soldiersForMap(mapOf(this.stage));
    if (!visible.some(([t]) => t === this.selectedType)) this.selectedType = 'rifleman';
    for (const [type, def] of visible) {
      const b = document.createElement('button');
      b.className = 'deploy-btn';
      b.dataset.type = type;
      b.title = def.desc;
      b.innerHTML = `<b>${def.key} ${def.name}</b><span class="cost">${def.cost}◉</span><i>${def.desc}</i>`;
      b.onclick = () => {
        this.selectedType = type;
        this.selectedSoldier = null;
        this.sound.ensure();
        this.syncHUD();
      };
      bar.appendChild(b);
    }
  }

  buildSkillBar() {
    const bar = $('skill-bar');
    bar.innerHTML = '';
    for (const s of SKILLS) {
      const b = document.createElement('button');
      b.className = 'skill-btn';
      b.dataset.skill = s.id;
      b.title = s.desc;
      b.innerHTML = `<b>${s.name}</b><span class="cd">${s.key}</span><span class="cost">${s.cost}◉</span><i>${s.desc}</i>`;
      b.onclick = () => {
        this.sound.ensure();
        if (this.coins < (s.cost || 0)) this.setStatus(`${s.name} needs ${s.cost}◉ — you have ${this.coins} coins.`);
        useSkill(this, s.id);
        this.syncHUD();
      };
      bar.appendChild(b);
    }
  }

  buildThrowBar() {
    const bar = $('throw-bar');
    bar.innerHTML = '';
    for (const t of THROWABLES) {
      const b = document.createElement('button');
      b.className = 'throw-btn';
      b.dataset.throw = t.id;
      b.title = `${t.desc} Buy in the between-stage shop (${t.cost} coins).`;
      b.innerHTML = `<b>${t.key} ${t.name}</b><span class="count">×0</span><i>${t.desc}</i>`;
      b.onclick = () => {
        this.sound.ensure();
        if (this.state !== 'playing') return;
        this.armThrowable(this.selectedThrowable === t.id ? null : t.id);
        this.syncHUD();
      };
      bar.appendChild(b);
    }
  }

  // Arm a throwable for throwing (or disarm). Sets the aim preview def.
  armThrowable(id) {
    this.selectedThrowable = id;
    this.aimDef = id ? throwableById(id) : null;
    if (id) {
      this.selectedSoldier = null;
      this.setStatus(`Tap the field to throw ${throwableById(id).name} — tap its button again to cancel.`);
    } else {
      this.setStatus('');
    }
  }

  buildDraft() {
    const cards = $('draft-cards');
    cards.innerHTML = '';
    // The relic fights from the NEXT stage, so the card shows the
    // numbers scaled to that stage's map (see relics.js) — a player
    // drafting after stage 10 sees the map-2 values, not the map-1 base.
    const nextMap = mapOf(Math.min(this.stage + 1, TOTAL_STAGES));
    for (const r of this.draftChoices) {
      const card = document.createElement('button');
      card.className = 'draft-card';
      const desc = r.descFor ? r.descFor(nextMap) : r.desc;
      card.innerHTML = `<span class="glyph">${r.glyph}</span><b>${r.name}</b><i>${desc}</i>`;
      card.onclick = () => {
        applyRelic(this, r.id);
        this.sound.coin();
        this.draftChoices = [];
        cards.innerHTML = '';
        this.buildShop();
        this.syncHUD();
      };
      cards.appendChild(card);
    }
    this.buildShop();
  }

  buildShop() {
    const shop = $('shop');
    shop.innerHTML = '<h3>WEAPON UPGRADES</h3>';
    // Upgrades for the weapons of the NEXT stage's map — a player
    // clearing stage 10 can already buy the grenadier's tier 2, but
    // never an RPG tier on map 1. The buttons live in a 3-column grid
    // (not a vertical list) so the whole shop fits one screen.
    const weaponGrid = document.createElement('div');
    weaponGrid.id = 'weapon-grid';
    for (const [type, def] of soldiersForMap(mapOf(Math.min(this.stage + 1, TOTAL_STAGES)))) {
      const tier = this.weaponTiers[type] || 1;
      const maxed = tier >= MAX_WEAPON_TIER;
      const cost = maxed ? 0 : WEAPON_TIER_COST[tier + 1];
      const b = document.createElement('button');
      b.className = 'shop-btn';
      b.disabled = maxed || this.coins < cost;
      b.textContent = maxed
        ? `${def.name} — MAX TIER ${tier}`
        : `${def.name} → Tier ${tier + 1} — ${cost}◉ (+35% dmg)`;
      b.onclick = () => this.buyWeaponTier(type);
      weaponGrid.appendChild(b);
    }
    shop.appendChild(weaponGrid);
    // Repair + cooldown share one 2-column row.
    const utilGrid = document.createElement('div');
    utilGrid.id = 'util-grid';
    const repair = document.createElement('button');
    repair.className = 'shop-btn';
    repair.disabled = this.coins < 40 || this.baseHp >= this.baseMaxHp;
    repair.textContent = `Repair base +25 HP — 40◉ (now ${Math.ceil(this.baseHp)}/${this.baseMaxHp})`;
    repair.onclick = () => this.buyRepair();
    utilGrid.appendChild(repair);
    const cd = document.createElement('button');
    cd.className = 'shop-btn';
    cd.disabled = this.shopBoughtCd || this.coins < 80;
    cd.textContent = this.shopBoughtCd ? 'Skills recharged faster — bought' : 'Skills recharge 15% faster — 80◉';
    cd.onclick = () => this.buyCooldown();
    utilGrid.appendChild(cd);
    shop.appendChild(utilGrid);
    const throwTitle = document.createElement('h3');
    throwTitle.textContent = 'THROWABLES — BUY WITH COINS';
    shop.appendChild(throwTitle);
    // Throwables are relic-style cards, not list buttons: glyph + name
    // + price/stock + desc, in a flex row like the relic draft. Same
    // buy behaviour as before (buyThrowableItem re-renders the shop,
    // so the owned count and disabled state stay fresh).
    const throwCards = document.createElement('div');
    throwCards.id = 'throw-cards';
    for (const t of THROWABLES) {
      const owned = this.throwables[t.id] || 0;
      const card = document.createElement('button');
      card.className = 'shop-card';
      card.disabled = this.coins < t.cost;
      // Per-item accent: the border takes the throwable's own colour,
      // so the cards never read as green relic cards.
      card.style.borderColor = t.color;
      card.innerHTML = `<span class="glyph" style="color:${t.color}">${t.glyph}</span><b>${t.name}</b><span class="price">${t.cost}◉ · own ${owned}</span><i>${t.desc}</i>`;
      card.onclick = () => this.buyThrowableItem(t.id);
      throwCards.appendChild(card);
    }
    shop.appendChild(throwCards);
    const next = document.createElement('button');
    next.className = 'shop-btn next-stage-btn';
    next.textContent = `Next stage ${this.stage + 1} →`;
    next.onclick = () => this.nextStage();
    shop.appendChild(next);
  }

  // ---- main menu ----

  // The main menu is buttons only now: the 5 map cards live inside
  // the PILIH MAP picker, not on the title screen.
  syncMenu() {
    const soundBtn = $('btn-sound');
    if (soundBtn) soundBtn.textContent = this.muted ? '♪ SOUND: OFF' : '♪ SOUND: ON';
    const best = $('best-score');
    if (best) {
      best.classList.toggle('hidden', !(this.bestScore > 0));
      const val = $('best-score-value');
      if (val) val.textContent = String(this.bestScore || 0);
    }
  }

  // The 5 maps in the PILIH MAP picker: name, theme, stage range, coin
  // multiplier, boss stages, and progress. A locked map shows locked;
  // tapping an open map opens its stage list.
  buildMapList() {
    const list = $('map-list');
    if (!list) return;
    list.innerHTML = '';
    for (const m of MAPS) {
      const done = clearedInMap(m.id, this.clearedStage);
      const locked = !mapUnlocked(m.id, this.clearedStage);
      const b = document.createElement('button');
      b.className = 'map-card' + (locked ? ' locked' : '');
      b.disabled = locked;
      const bossNames = m.bosses
        .map((s) => BOSS_TYPES[stageComposition(s).boss].name)
        .join(' & ');
      b.innerHTML = `<b>MAP ${m.id} — ${m.name}</b><i>${m.theme}</i>` +
        `<span>Stage ${m.first}–${m.last} · Kill coins ×${m.coinMult}</span>` +
        `<span class="map-bosses">BOSS: ${bossNames}</span>` +
        `<span class="map-prog">${locked ? `🔒 Clear Map ${m.id - 1} first` : `${done}/10 done`}</span>`;
      if (!locked) {
        b.onclick = () => {
          this.sound.ensure();
          this.stageFilter = m.id;
          this.showOverlay('overlay-stages');
        };
      }
      list.appendChild(b);
    }
  }

  toggleSound() {
    this.muted = !this.muted;
    this.sound.setMuted(this.muted);
    lsSet('deadline_muted', this.muted ? '1' : '0');
    this.syncMenu();
    this.syncPauseMenu();
  }

  buildStageList() {
    const list = $('stage-list');
    if (!list) return;
    list.innerHTML = '';
    const maps = this.stageFilter ? MAPS.filter((m) => m.id === this.stageFilter) : MAPS;
    // The heading names the map whose stages these are.
    const title = $('stages-title');
    if (title) {
      title.textContent = this.stageFilter
        ? `MAP ${this.stageFilter} — ${MAPS.find((m) => m.id === this.stageFilter).name}`
        : 'SELECT STAGE';
    }
    for (const m of maps) {
      const header = document.createElement('div');
      header.className = 'stage-group';
      const done = clearedInMap(m.id, this.clearedStage);
      const locked = !mapUnlocked(m.id, this.clearedStage);
      header.innerHTML = `<b>MAP ${m.id} — ${m.name}</b><span>${m.theme}</span>` +
        `<span class="stage-group-prog">${locked ? '🔒 LOCKED' : `${done}/10 done · Kill coins ×${m.coinMult}`}</span>`;
      list.appendChild(header);
      for (let n = m.first; n <= m.last; n++) {
        const comp = stageComposition(n);
        const boss = comp.boss ? BOSS_TYPES[comp.boss] : null;
        const cleared = n <= (this.clearedStage || 0);
        const unlocked = n <= (this.clearedStage || 0) + 1;
        const b = document.createElement('button');
        b.className = 'stage-row' + (unlocked ? '' : ' locked');
        b.disabled = !unlocked;
        let tags = '';
        if (boss) tags += `<span class="stage-tag boss">${n === TOTAL_STAGES ? 'FINAL BOSS' : 'BOSS'}: ${boss.name}</span>`;
        tags += `<span class="stage-tag">DIFFICULTY: ${difficultyFor(n)}</span>`;
        if (cleared) tags += '<span class="stage-tag done">✓ DONE</span>';
        if (!unlocked) tags += '<span class="stage-tag">🔒 LOCKED</span>';
        b.innerHTML = `<span class="stage-num">${n}</span><span class="stage-name">${STAGE_NAMES[n - 1]}</span>${tags}`;
        if (unlocked) {
          b.onclick = () => { this.sound.ensure(); this.startRun(n); };
        }
        list.appendChild(b);
      }
    }
  }

  // ---- guided hints ----

  showHint(hint) {
    const el = $('hint');
    if (!el) return;
    this.hintCurrent = hint;
    this.hintShownAt = this.time;
    el.innerHTML = `<span class="hint-tag">TIP:</span> ${hint.text}`;
    el.classList.remove('hidden');
  }

  hideHint(markSeen) {
    if (markSeen && this.hintCurrent) {
      this.hintsSeen.add(this.hintCurrent.id);
      lsSet('deadline_hints_seen', JSON.stringify([...this.hintsSeen]));
    }
    this.hintCurrent = null;
    const el = $('hint');
    if (el) el.classList.add('hidden');
  }

  dismissHint() {
    if (this.hintCurrent) this.hideHint(true);
  }

  updateHints() {
    if (this.selfTestMode || this.frozen) { this.hideHint(false); return; }
    if (this.state !== 'playing' && this.state !== 'draft') { this.hideHint(true); return; }
    if (this.hintCurrent) {
      const h = this.hintCurrent;
      if ((h.stage != null && h.stage !== this.stage) || h.done(this) || (this.time - this.hintShownAt) > h.timeout) {
        this.hideHint(true);
      }
      return;
    }
    for (const h of HINTS) {
      if (this.hintsSeen.has(h.id)) continue;
      if (h.stage != null && h.stage !== this.stage) continue;
      if (h.show(this)) { this.showHint(h); return; }
    }
  }

  // ---- input ----

  bindInput() {
    const canvas = this.canvas;
    const pointFromEvent = (e) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / rect.width) * W,
        y: ((e.clientY - rect.top) / rect.height) * H,
      };
    };
    const cellFromEvent = (e) => {
      const pt = pointFromEvent(e);
      return this.cellAt(pt.x, pt.y);
    };
    canvas.addEventListener('pointermove', (e) => {
      const pt = pointFromEvent(e);
      this.aimX = pt.x;
      this.aimY = pt.y;
    });
    canvas.addEventListener('pointerleave', () => { this.aimX = null; this.aimY = null; });
    // Phones: a long press on the field must not pop the browser menu.
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      this.sound.ensure();
      if (this.state !== 'playing') return;
      if (this.selectedThrowable) {
        const pt = pointFromEvent(e);
        if (throwThrowable(this, this.selectedThrowable, pt.x, pt.y)) {
          this.setStatus('');
        } else {
          const def = throwableById(this.selectedThrowable);
          this.setStatus(`No ${def ? def.name : 'throwable'} left — buy more in the between-stage shop.`);
        }
        this.armThrowable(null);
        this.syncHUD();
        return;
      }
      const cell = cellFromEvent(e);
      if (!cell) return;
      const occupant = this.soldierAt(cell.lane, cell.col);
      if (this.selectedSoldier) {
        if (occupant === this.selectedSoldier) {
          this.selectedSoldier = null;
        } else if (!occupant) {
          this.moveSoldier(this.selectedSoldier, cell.lane, cell.col);
          this.selectedSoldier = null;
        } else {
          this.selectedSoldier = occupant;
        }
      } else if (occupant) {
        this.selectedSoldier = occupant;
      } else {
        this.deploySoldier(this.selectedType, cell.lane, cell.col);
      }
      this.syncHUD();
    });

    document.addEventListener('keydown', (e) => {
      this.sound.ensure();
      const k = e.key.toLowerCase();
      if (this.state === 'title' && (k === 'enter' || k === ' ')) { this.startRun(); return; }
      if (this.state === 'intro' && (k === 'enter' || k === ' ')) { this.beginStage(); return; }
      if (this.state === 'gameover' && k === 'r') { this.retryStage(); return; }
      if (this.state === 'victory' && k === 'r') { this.startRun(); return; }
      if (k === 'p' && (this.state === 'playing' || this.state === 'paused')) {
        if (this.state === 'playing') this.pauseGame();
        else this.resumeGame();
        return;
      }
      if (k === 'm') {
        this.toggleSound();
        return;
      }
      if (this.state !== 'playing') return;
      const typeByKey = Object.entries(SOLDIER_TYPES).find(([, d]) => d.key.toLowerCase() === k);
      if (typeByKey) {
        this.selectedType = typeByKey[0];
        this.selectedSoldier = null;
        this.syncHUD();
        return;
      }
      const skill = SKILLS.find((s) => s.key === k);
      if (skill) {
        useSkill(this, skill.id);
        this.syncHUD();
        return;
      }
      const throwable = THROWABLES.find((t) => t.key === k);
      if (throwable) {
        this.armThrowable(this.selectedThrowable === throwable.id ? null : throwable.id);
        this.syncHUD();
      }
    });

    $('btn-start').onclick = () => { this.sound.ensure(); this.startRun(); };
    $('btn-stages').onclick = () => { this.sound.ensure(); this.stageFilter = null; this.showOverlay('overlay-maps'); };
    $('btn-maps-back').onclick = () => { this.sound.ensure(); this.showOverlay('overlay-title'); };
    $('btn-howto').onclick = () => { this.sound.ensure(); this.showOverlay('overlay-howto'); };
    $('btn-howto-back').onclick = () => { this.sound.ensure(); this.showOverlay('overlay-title'); };
    $('btn-stages-back').onclick = () => { this.sound.ensure(); this.showOverlay('overlay-maps'); };
    $('btn-sound').onclick = () => { this.sound.ensure(); this.toggleSound(); };
    const rotateDismiss = $('btn-rotate-dismiss');
    if (rotateDismiss) rotateDismiss.onclick = () => $('rotate-hint').classList.add('dismissed');
    $('hint').onclick = () => this.dismissHint();
    $('btn-restart').onclick = () => this.retryStage();
    $('btn-restart-victory').onclick = () => this.startRun();
    $('btn-resume').onclick = () => this.resumeGame();
    $('btn-pause-restart').onclick = () => this.restartRun();
    $('btn-pause-sound').onclick = () => { this.sound.ensure(); this.toggleSound(); };
    $('btn-pause-quit').onclick = () => this.quitToMenu();
    const pauseHud = $('btn-pause-hud');
    if (pauseHud) pauseHud.onclick = () => { this.sound.ensure(); this.pauseGame(); };
    const incomingHud = $('btn-incoming-hud');
    if (incomingHud) incomingHud.onclick = () => { this.sound.ensure(); this.toggleIncomingPeek(); };
    const incomingClose = $('btn-incoming-close');
    if (incomingClose) incomingClose.onclick = () => this.closeIncomingPeek();
    const introStart = $('btn-intro-start');
    if (introStart) introStart.onclick = () => { this.sound.ensure(); this.beginStage(); };
  }

  // ---- loop ----

  frame(t) {
    if (!this.lastT) this.lastT = t;
    const dt = Math.min(0.05, (t - this.lastT) / 1000);
    this.lastT = t;
    if (!this.frozen && this.state !== 'paused') this.update(dt);
    this.render();
    requestAnimationFrame((nt) => this.frame(nt));
  }

  start() {
    const params = new URLSearchParams(location.search);
    if (params.get('selftest') === '1') {
      this.selfTestMode = true;
      this.skipIntro = true;
      this.runSelfTest();
      return;
    }
    const shot = params.get('shot');
    if (shot) {
      this.setupShot(shot);
      this.render();
      return;
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  // ---- fixed scenes for screenshots (?shot=) ----

  setupShot(shot) {
    this.frozen = true;
    if (shot === 'title') {
      this.state = 'title';
      this.syncIncoming();
      this.showOverlay('overlay-title');
      return;
    }
    if (shot === 'maps') {
      // The map picker: 5 map cards inside PILIH MAP.
      this.state = 'title';
      this.showOverlay('overlay-maps');
      return;
    }
    if (shot === 'intro') {
      // Stage-intro briefing: the incoming list before stage 11 starts.
      this.startRun(11);
      this.showStageIntro();
      return;
    }
    if (shot === 'peek') {
      // Incoming peek panel open mid-stage: compact centered list.
      this.startRun(11);
      for (let i = 0; i < 120; i++) this.update(1 / 60);
      this.toggleIncomingPeek();
      return;
    }
    if (shot === 'gameover') {
      this.startRun();
      this.score = 4200;
      this.kills = 87;
      this.bestChain = 9;
      this.stage = 4;
      this.baseHp = 0;
      this.gameOver();
      return;
    }
    if (shot === 'shop') {
      this.startRun();
      this.coins = 240;
      this.score = 1850;
      this.stage = 2;
      this.syncIncoming();
      this.state = 'draft';
      this.draftChoices = draftRelics([]);
      this.buildDraft();
      this.showOverlay('overlay-draft');
      $('draft-stage').textContent = '3';
      $('draft-coins').textContent = String(this.coins);
      // Scroll the draft overlay down so the throwable cards (ATOM
      // BOMB 250◉) are visible in the screenshot, not below the fold.
      const od = $('overlay-draft');
      od.scrollTop = od.scrollHeight;
      return;
    }
    if (shot === 'boss') {
      this.startRun(50);
      this.syncIncoming();
      this.score = 24800;
      this.coins = 9999;
      this.chain = 8;
      this.deploySoldier('lmg', 2, 1);
      this.deploySoldier('sniper', 1, 2);
      this.deploySoldier('flamethrower', 3, 1);
      this.deploySoldier('rifleman', 0, 0);
      this.deploySoldier('shotgunner', 4, 2);
      this.deploySoldier('rpg', 0, 2);
      this.deploySoldier('cryogunner', 4, 1);
      this.coins = 320;
      const boss = makeZombie('darkone', 2, 700, 50);
      this.zombies.push(boss);
      this.bossRef = boss;
      for (const [type, lane, x] of [['reaper', 1, 820], ['tank', 3, 860], ['voidwalker', 0, 780], ['summoner', 4, 830]]) {
        this.zombies.push(makeZombie(type, lane, x, 50));
      }
      for (let i = 0; i < 200; i++) this.update(1 / 60);
      return;
    }
    if (shot === 'map2') {
      // Map 2 mid-fight: dusk ruined-city theme, x2 coin bounty.
      this.startRun(11);
      this.score = 4200;
      this.coins = 999;
      this.chain = 5;
      this.deploySoldier('rifleman', 0, 0);
      this.deploySoldier('rifleman', 1, 1);
      this.deploySoldier('rifleman', 2, 0);
      this.deploySoldier('shotgunner', 0, 2);
      this.deploySoldier('sniper', 3, 0);
      this.deploySoldier('grenadier', 4, 1);
      this.coins = 120;
      this.throwables = { bomb: 1, molotov: 2, atombomb: 1 };
      for (const [type, lane, x] of [['shambler', 0, 700], ['runner', 1, 640], ['armored', 2, 760], ['crawler', 3, 690], ['tank', 4, 720]]) {
        this.zombies.push(makeZombie(type, lane, x, 11));
      }
      for (let i = 0; i < 240; i++) this.update(1 / 60);
      return;
    }
    if (shot === 'map4') {
      // Map 4 mid-fight: frozen-city theme, x4 coin bounty, ice types.
      this.startRun(31);
      this.score = 12000;
      this.coins = 999;
      this.chain = 6;
      this.deploySoldier('rifleman', 0, 0);
      this.deploySoldier('rifleman', 1, 1);
      this.deploySoldier('sniper', 2, 0);
      this.deploySoldier('shotgunner', 3, 2);
      this.deploySoldier('lmg', 4, 1);
      this.deploySoldier('cryogunner', 2, 2);
      this.coins = 120;
      this.throwables = { bomb: 1, molotov: 2, atombomb: 1 };
      for (const [type, lane, x] of [['blinker', 0, 700], ['shieldbearer', 1, 640], ['freezer', 2, 760], ['juggernaut', 3, 690], ['shambler', 4, 720]]) {
        this.zombies.push(makeZombie(type, lane, x, 31));
      }
      for (let i = 0; i < 240; i++) this.update(1 / 60);
      return;
    }
    if (shot === 'map5') {
      // Map 5 mid-fight: heart-of-darkness theme, x5 coin bounty.
      this.startRun(41);
      this.score = 16800;
      this.coins = 999;
      this.chain = 7;
      this.deploySoldier('rifleman', 0, 0);
      this.deploySoldier('rifleman', 1, 1);
      this.deploySoldier('sniper', 2, 0);
      this.deploySoldier('shotgunner', 3, 2);
      this.deploySoldier('lmg', 4, 1);
      this.deploySoldier('rpg', 1, 0);
      this.deploySoldier('railgunner', 3, 0);
      this.coins = 120;
      this.throwables = { bomb: 1, molotov: 2, atombomb: 1 };
      for (const [type, lane, x] of [['voidwalker', 0, 700], ['summoner', 1, 640], ['reaper', 2, 760], ['tank', 3, 690], ['shambler', 4, 720]]) {
        this.zombies.push(makeZombie(type, lane, x, 41));
      }
      for (let i = 0; i < 240; i++) this.update(1 / 60);
      return;
    }
    if (shot === 'pause') {
      // Pause menu mid-run: the full pause menu over a live stage.
      this.startRun(2);
      this.score = 1850;
      this.coins = 240;
      this.deploySoldier('rifleman', 0, 0);
      this.deploySoldier('sniper', 2, 1);
      this.coins = 120;
      for (const [type, lane, x] of [['shambler', 0, 700], ['runner', 1, 640], ['crawler', 2, 760]]) {
        this.zombies.push(makeZombie(type, lane, x, 2));
      }
      for (let i = 0; i < 120; i++) this.update(1 / 60);
      this.pauseGame();
      return;
    }
    if (shot === 'stages') {
      this.state = 'title';
      this.syncMenu();
      this.showOverlay('overlay-stages');
      return;
    }
    // 'play': stage 1 mid-fight.
    this.startRun();
    this.score = 1250;
    this.coins = 999;
    this.chain = 4;
    this.deploySoldier('rifleman', 0, 0);
    this.deploySoldier('rifleman', 1, 1);
    this.deploySoldier('rifleman', 2, 0);
    this.deploySoldier('shotgunner', 0, 2);
    this.deploySoldier('sniper', 3, 0);
    this.coins = 120;
    this.throwables = { bomb: 1, molotov: 2, atombomb: 1 };
    for (const [type, lane, x] of [['shambler', 0, 700], ['runner', 1, 640], ['shambler', 2, 760], ['crawler', 3, 690], ['runner', 4, 720]]) {
      this.zombies.push(makeZombie(type, lane, x, 1));
    }
    for (let i = 0; i < 240; i++) this.update(1 / 60);
  }

  // ---- headless self-test (?selftest=1) ----

  runSelfTest() {
    const lines = [];
    const check = (name, ok) => lines.push(`${ok ? 'PASS' : 'FAIL'} ${name}`);
    // Playability sim: jump into a stage with a fixed squad + weapon
    // tiers + relics, run the real update loop, and report whether the
    // stage cleared with the base still standing. The sim plays
    // reasonably — airstrike on clusters, freeze on pressure, barricade
    // on the busiest lane — because a static squad that never uses
    // skills is not how the game is played. Returns 'cleared',
    // 'gameover' or 'timeout'.
    const simStage = (stage, squad, tiers, relics, maxFrames) => {
      this.startRun(stage);
      this.coins = 99999;
      for (const [type, tier] of Object.entries(tiers || {})) this.weaponTiers[type] = tier;
      for (const id of relics || []) applyRelic(this, id);
      for (const [type, lane, col] of squad) this.deploySoldier(type, lane, col);
      this.coins = 99999;
      // Stock throwables like a player who shops between stages, and
      // keep them topped up — the sim is a playability proof, not an
      // economy test (coins are unlimited here on purpose).
      const stockThrowables = () => {
        while ((this.throwables.bomb || 0) < 5) buyThrowable(this, 'bomb');
        while ((this.throwables.molotov || 0) < 3) buyThrowable(this, 'molotov');
        while ((this.throwables.atombomb || 0) < 3) buyThrowable(this, 'atombomb');
      };
      stockThrowables();
      let lastThrow = 0;
      let lastAtom = 0;
      let lastFire = 0;
      for (let i = 0; i < maxFrames; i++) {
        // Reinforce instantly when a post falls, like a player would —
        // soldiers die now (the chew fix), so a 30-frame gap lets the
        // horde walk through an empty lane.
        for (const [type, lane, col] of squad) {
          if (!this.soldierAt(lane, col) && this.coins >= SOLDIER_TYPES[type].cost) this.deploySoldier(type, lane, col);
        }
        const alive = this.zombies.filter((z) => !z.dead);
        const front = alive.reduce((a, z) => (!a || z.x < a.x ? z : a), null);
        if (front) {
          if (alive.length >= 12 && (this.throwables.bomb || 0) > 0 && this.time - lastThrow > 4) {
            throwThrowable(this, 'bomb', front.x, front.y);
            lastThrow = this.time;
          } else if ((alive.length >= 10 || front.x < 280) && (this.throwables.atombomb || 0) > 0 && this.time - lastAtom > 6) {
            // BOM ATOM is area damage now, not a slow: drop it on a dense
            // cluster, or on the front zombie when the horde gets close.
            throwThrowable(this, 'atombomb', front.x, front.y);
            lastAtom = this.time;
          } else if (alive.length >= 15 && (this.throwables.molotov || 0) > 0 && this.time - lastFire > 6) {
            throwThrowable(this, 'molotov', front.x, front.y);
            lastFire = this.time;
          }
          stockThrowables();
        }
        if ((this.skillTimers.airstrike || 0) <= 0 && this.zombies.length >= 8) useSkill(this, 'airstrike');
        if ((this.skillTimers.freeze || 0) <= 0 && this.zombies.some((z) => !z.dead && z.x < 300)) useSkill(this, 'freeze');
        if ((this.skillTimers.barricade || 0) <= 0 && this.zombies.some((z) => !z.dead && z.x < 260)) useSkill(this, 'barricade');
        this.update(1 / 60);
        if (this.state === 'draft' || this.state === 'victory') return { result: 'cleared', z: 0, q: `${this.spawnIndex}/${this.spawnQueue.length}`, base: Math.ceil(this.baseHp), sol: this.soldiers.length, t: Math.round(this.time) };
        if (this.state === 'gameover') return { result: 'gameover', z: this.zombies.length, q: `${this.spawnIndex}/${this.spawnQueue.length}`, base: 0, sol: this.soldiers.length, t: Math.round(this.time) };
      }
      return { result: 'timeout', z: this.zombies.filter((z) => !z.dead).map((z) => `${z.type}@${Math.round(z.x)}`).join(','), q: `${this.spawnIndex}/${this.spawnQueue.length}`, base: Math.ceil(this.baseHp), sol: this.soldiers.length, t: Math.round(this.time) };
    };
    try {
      // 1. Stage queue: 50 stages, bosses on 5/10/15/20/25/30/35/40/45/50.
      let okStages = true;
      const bossStages = { 5: 'abomination', 10: 'doombringer', 15: 'plagueborn', 20: 'dreadnought', 25: 'gravekeeper', 30: 'paleking', 35: 'frostmaw', 40: 'glacierking', 45: 'voidlord', 50: 'darkone' };
      for (let s = 1; s <= TOTAL_STAGES; s++) {
        const c = stageComposition(s);
        if (c.queue.length === 0) okStages = false;
        if (bossStages[s] && c.boss !== bossStages[s]) okStages = false;
        if (!bossStages[s] && c.boss) okStages = false;
      }
      check('stage queue 50 stages, bosses 5/10/15/20/25/30/35/40/45/50', okStages);

      // 2. Combat: a rifleman shoots a shambler to death.
      this.startRun();
      this.coins = 500;
      this.deploySoldier('rifleman', 0, 0);
      const z = makeZombie('shambler', 0, 400, 1);
      this.zombies.push(z);
      const hpBefore = z.hp;
      for (let i = 0; i < 180; i++) this.update(1 / 60);
      check('combat kills zombie', z.dead || z.hp < hpBefore);

      // 3. Scoring pays score x chain.
      const scoreBefore = this.score;
      const chainBefore = this.chain;
      const z2 = makeZombie('runner', 1, 300, 1);
      this.zombies.push(z2);
      this.killZombie(z2);
      check('score pays x chain', this.score === scoreBefore + z2.score * chainBefore && this.chain > chainBefore);

      // 4. Relic draft offers 3 distinct relics.
      const draft = draftRelics([]);
      check('relic draft 3 distinct', draft.length === 3 && new Set(draft.map((r) => r.id)).size === 3);

      // 4b. Owned relics are effects-only: drafting applies the effects
      // but shows NO glyph chips anywhere on screen.
      const prevRelics = [...this.relics];
      const prevMaxHp = this.baseMaxHp; const prevHp = this.baseHp;
      const prevCrit = this.critChance;
      const gotPlating = applyRelic(this, 'reinforced-plating');
      const gotScope = applyRelic(this, 'lucky-scope');
      this.syncHUD();
      check('owned relics show no chips, effects still apply',
        gotPlating && gotScope && this.relics.length === prevRelics.length + 2
        && this.baseMaxHp === prevMaxHp + 40 && this.critChance === 0.1
        && document.querySelectorAll('.relic-chip').length === 0
        && !$('hud-relics'));
      this.relics = prevRelics;
      this.baseMaxHp = prevMaxHp; this.baseHp = prevHp;
      this.critChance = prevCrit;
      this.syncHUD();

      // 4c. The between-stage draft screen still offers 3 relic choice
      // cards (glyph + name + desc) — only the HUD chips are gone.
      this.draftChoices = draftRelics([]);
      this.buildDraft();
      check('draft screen still shows 3 relic choice cards',
        document.querySelectorAll('.draft-card').length === 3
        && document.querySelectorAll('.draft-card .glyph').length === 3);
      $('draft-cards').innerHTML = '';
      this.draftChoices = [];

      // 4d. Relic scaling by map: a relic fights from the NEXT stage,
      // so its strength is mapOf(stage + 1). Drafting AP Rounds after
      // stage 10 (next 11 = map 2) gives +30% damage, not +25%;
      // drafting Reinforced Plating after stage 20 (next 21 = map 3)
      // gives +60 max HP, not +40. The draft cards must show the
      // scaled numbers for their map, not the map-1 base text.
      const prevDmg = this.dmgMult; const prevMax2 = this.baseMaxHp; const prevHp2 = this.baseHp;
      this.stage = 10;
      const gotAp = applyRelic(this, 'ap-rounds');
      const dmgAtMap2 = this.dmgMult;
      this.relics = this.relics.filter((id) => id !== 'ap-rounds');
      this.stage = 20;
      const gotPlating2 = applyRelic(this, 'reinforced-plating');
      const hpAtMap3 = this.baseMaxHp;
      this.relics = this.relics.filter((id) => id !== 'reinforced-plating');
      this.draftChoices = draftRelics([]);
      this.stage = 10;
      this.buildDraft();
      const cardsOk = [...document.querySelectorAll('.draft-card')].every((card) => {
        const name = card.querySelector('b').textContent;
        const shown = card.querySelector('i').textContent;
        const relic = RELICS.find((r) => r.name === name);
        return relic && shown === (relic.descFor ? relic.descFor(2) : relic.desc);
      });
      $('draft-cards').innerHTML = '';
      this.draftChoices = [];
      check('relic scaling: map-2 draft +30% damage, map-3 plating +60 HP, cards show scaled numbers',
        gotAp && dmgAtMap2 === (prevDmg || 1) * 1.30
        && gotPlating2 && hpAtMap3 === prevMax2 + 60
        && cardsOk);
      this.dmgMult = prevDmg;
      this.baseMaxHp = prevMax2; this.baseHp = prevHp2;
      this.stage = 1;
      this.syncHUD();

      // 5. Weapon upgrade purchase raises damage.
      const dmgBefore = weaponStats('rifleman', this.weaponTiers.rifleman).dmg;
      this.coins = 500;
      const bought = this.buyWeaponTier('rifleman');
      const dmgAfter = weaponStats('rifleman', this.weaponTiers.rifleman).dmg;
      check('weapon upgrade tier 2 raises damage', bought && dmgAfter > dmgBefore);

      // 6. Skills cost 100 coins per use (40/30/50s cooldowns): airstrike
      // queues bombs + cooldown, freeze slows, barricade stands.
      this.coins = 500;
      const z3 = makeZombie('tank', 2, 500, 2);
      this.zombies.push(z3);
      const struck = useSkill(this, 'airstrike');
      check('airstrike fires, costs 100, 40s cooldown', struck && this.pendingBombs.length > 0 && this.skillTimers.airstrike > 0 && this.skillTimers.airstrike <= 40 && this.coins === 400);
      const froze = useSkill(this, 'freeze');
      check('freeze slows horde, costs 100, 30s cooldown', froze && z3.slowUntil > this.time && this.skillTimers.freeze > 0 && this.skillTimers.freeze <= 30 && this.coins === 300);
      const walled = useSkill(this, 'barricade');
      check('barricade placed, costs 100, 50s cooldown', walled && this.barricades.length === 1 && this.skillTimers.barricade > 0 && this.skillTimers.barricade <= 50 && this.coins === 200);
      // Broke: no fire, no charge, no cooldown.
      this.skillTimers = { airstrike: 0, freeze: 0, barricade: 0 };
      this.coins = 50;
      const brokeSkill = useSkill(this, 'freeze');
      check('skill with < 100 coins does nothing', !brokeSkill && this.coins === 50 && (this.skillTimers.freeze || 0) === 0);
      // Failed airstrike (no target cluster) charges nothing.
      this.coins = 500;
      this.zombies = [];
      const noTarget = useSkill(this, 'airstrike');
      check('airstrike with no target charges nothing', !noTarget && this.coins === 500 && (this.skillTimers.airstrike || 0) === 0);

      // 6b. No moon: the old moon spots (70,570) and (70,170) must be
      // dark sky/lane, not the bright moon green (G=255).
      const bgCanvas = document.createElement('canvas');
      bgCanvas.width = 960; bgCanvas.height = 640;
      const bgCtx = bgCanvas.getContext('2d');
      drawBackground(bgCtx, 960, 640, 0, this.mapTheme ? this.mapTheme() : null, this.baseX);
      const pxAt = (x, y) => bgCtx.getImageData(x, y, 1, 1).data;
      check('no moon drawn (old moon spots are dark)', pxAt(70, 570)[1] < 150 && pxAt(70, 170)[1] < 150);

      // 7. Boss phase 2 enrages at half HP.
      const boss = makeZombie('abomination', 2, 600, 5);
      this.zombies.push(boss);
      boss.hp = Math.floor(boss.maxHp * 0.4);
      updateZombie(boss, this, 1 / 60);
      check('boss phase 2 enrages', boss.enraged && boss.phase === 2);

      // 8. Throwables: bought with coins, stock carries.
      this.coins = 500;
      const boughtBomb = buyThrowable(this, 'bomb');
      check('buy throwable with coins', boughtBomb && this.coins === 440 && this.throwables.bomb === 1);
      this.coins = 10;
      const brokeBuy = buyThrowable(this, 'molotov');
      check('cannot buy throwable without coins', !brokeBuy && this.coins === 10 && (this.throwables.molotov || 0) === 0);

      // 9. Bomb: 150 damage in radius, nothing outside it.
      const zBombNear = makeZombie('shambler', 2, 500, 1);
      const zBombFar = makeZombie('runner', 2, 800, 1);
      zBombNear.y = this.laneY(2);
      zBombFar.y = this.laneY(2);
      this.zombies.push(zBombNear, zBombFar);
      const threwBomb = throwThrowable(this, 'bomb', 500, this.laneY(2));
      check('bomb damages zombies in radius', threwBomb && zBombNear.dead && zBombFar.hp === zBombFar.maxHp && this.throwables.bomb === 0);
      const threwEmpty = throwThrowable(this, 'bomb', 500, this.laneY(2));
      check('cannot throw with no stock', !threwEmpty);

      // 10. Molotov: fire zone burns over time, then expires.
      this.coins = 500;
      buyThrowable(this, 'molotov');
      const zFire = makeZombie('tank', 2, 500, 2);
      zFire.y = this.laneY(2);
      this.zombies.push(zFire);
      const hpBeforeFire = zFire.hp;
      throwThrowable(this, 'molotov', 500, this.laneY(2));
      for (let i = 0; i < 120; i++) this.update(1 / 60);
      const burned = zFire.hp < hpBeforeFire;
      const zoneLive = this.fireZones.length === 1;
      for (let i = 0; i < 360; i++) this.update(1 / 60);
      check('molotov burns over time then expires', burned && zoneLive && this.fireZones.length === 0);

      // 11. BOM ATOM: 250 coins, 250 damage in a 160 radius — hits 3
      // lanes at once, nothing outside the radius.
      this.coins = 500;
      const boughtAtom = buyThrowable(this, 'atombomb');
      check('buy atom bomb with coins', boughtAtom && this.coins === 250 && this.throwables.atombomb === 1);
      this.coins = 50;
      const brokeAtom = buyThrowable(this, 'atombomb');
      check('cannot buy atom bomb without coins', !brokeAtom && this.coins === 50 && this.throwables.atombomb === 1);
      this.coins = 500;
      const zMid = makeZombie('shambler', 2, 500, 1);
      const zUp = makeZombie('shambler', 1, 500, 1);
      const zDown = makeZombie('shambler', 3, 500, 1);
      const zFar = makeZombie('shambler', 2, 800, 1);
      zMid.y = this.laneY(2); zUp.y = this.laneY(1);
      zDown.y = this.laneY(3); zFar.y = this.laneY(2);
      this.zombies.push(zMid, zUp, zDown, zFar);
      const threwAtom = throwThrowable(this, 'atombomb', 500, this.laneY(2));
      check('atom bomb hits 3 lanes in radius, spares outside', threwAtom && zMid.dead && zUp.dead && zDown.dead && zFar.hp === zFar.maxHp && this.throwables.atombomb === 0);

      // 11b. Shop throwables render as relic-style cards (glyph +
      // name + price/stock + desc), not list buttons — each with its
      // own border colour — and the next-stage button is the amber
      // primary action, not a green shop button.
      this.coins = 500;
      this.throwables = { bomb: 1, molotov: 2, atombomb: 0 };
      this.buildShop();
      const throwCards = [...document.querySelectorAll('#throw-cards .shop-card')];
      const throwOk = throwCards.length === 3
        && throwCards.map((c) => c.querySelector('b').textContent).join(',') === 'BOMB,MOLOTOV,ATOM BOMB'
        && throwCards.every((c) => c.querySelector('.glyph') && c.querySelector('.price') && c.querySelector('i'))
        && throwCards[0].querySelector('.price').textContent.includes('60◉')
        && throwCards[1].querySelector('.price').textContent.includes('50◉')
        && throwCards[2].querySelector('.price').textContent.includes('250◉')
        && throwCards[0].querySelector('.price').textContent.includes('own 1')
        && throwCards[1].querySelector('.price').textContent.includes('own 2')
        && throwCards.every((c) => c.style.borderColor !== '');
      this.coins = 50;
      this.buildShop();
      const brokeCards = [...document.querySelectorAll('#throw-cards .shop-card')];
      // 50 coins: BOMB (60) and ATOM BOMB (250) unaffordable, MOLOTOV (50) just affordable.
      const brokeOk = brokeCards[0].disabled && !brokeCards[1].disabled && brokeCards[2].disabled;
      const nextBtn = document.querySelector('#shop .next-stage-btn');
      const nextAmber = nextBtn && getComputedStyle(nextBtn).backgroundColor === 'rgb(255, 183, 3)';
      check('shop throwables are 3 relic-style cards with price/stock and per-item border, disabled when broke; next-stage button is amber',
        throwOk && brokeOk && !!nextBtn && nextBtn.textContent.includes('Next stage') && nextAmber);
      const threwAtomEmpty = throwThrowable(this, 'atombomb', 500, this.laneY(2));
      check('cannot throw atom bomb with no stock', !threwAtomEmpty);

      // 11b. HUD kill/remaining counters: per-stage kills, remaining =
      // unspawned + alive; splits raise the remainder; clear = 0.
      this.startRun(1);
      this.zombies = [];
      const totalQ = this.spawnQueue.length;
      check('stage start: 0 kills, remaining = full queue',
        this.stageKills === 0 && this.remainingZombies() === totalQ);
      const zk1 = makeZombie('shambler', 0, 500, 1);
      const zk2 = makeZombie('shambler', 1, 500, 1);
      const zk3 = makeZombie('shambler', 2, 500, 1);
      this.zombies.push(zk1, zk2, zk3);
      check('3 alive on field: remaining = queue + 3',
        this.remainingZombies() === totalQ + 3);
      this.killZombie(zk1);
      this.killZombie(zk2);
      check('2 kills: kills 2, remaining drops by 2',
        this.stageKills === 2 && this.remainingZombies() === totalQ + 1);
      // Splitter: killing it hatches 2 mites — remaining goes UP by 1.
      const remBeforeSplit = this.remainingZombies();
      const zSplit = makeZombie('splitter', 2, 500, 1);
      this.zombies.push(zSplit);
      const remWithSplitter = this.remainingZombies();
      this.killZombie(zSplit);
      check('splitter death raises remaining (2 mites hatch)',
        this.stageKills === 3 && this.remainingZombies() === remWithSplitter + 1
        && this.remainingZombies() === remBeforeSplit + 2);
      // Stage clear: everything spawned and dead → 0 remaining.
      this.spawnIndex = this.spawnQueue.length;
      for (const z of [...this.zombies]) if (!z.dead) this.killZombie(z);
      check('stage clear: remaining 0', this.remainingZombies() === 0);
      // Retry resets the per-stage counter.
      this.startRun(1);
      this.startStage(7);
      check('retry stage resets stage kills',
        this.stageKills === 0 && this.remainingZombies() === this.spawnQueue.length);

      // 11c. Kill counter sits at the field's bottom-right corner (12px),
      // not in the middle of the field — per the player's request.
      const killsEl = $('hud-kills');
      const kcs = window.getComputedStyle(killsEl);
      check('kill counter is absolute, bottom-right, 12px',
        killsEl.parentElement && killsEl.parentElement.id === 'stage'
        && kcs.position === 'absolute' && kcs.fontSize === '12px'
        && parseFloat(kcs.right) <= 12 && parseFloat(kcs.bottom) <= 10);

      // 12. Game over when the base falls.
      this.baseHp = 1;
      this.damageBase(50, boss);
      check('game over on base 0', this.state === 'gameover');

      // 13. Maps: 5 maps, coin multipliers x1/x2/x3/x4/x5, right names.
      check('maps 1-5, coin mult x1/x2/x3/x4/x5', MAPS.length === 5
        && mapOf(1) === 1 && mapOf(10) === 1 && mapOf(11) === 2 && mapOf(20) === 2
        && mapOf(21) === 3 && mapOf(30) === 3 && mapOf(31) === 4 && mapOf(40) === 4
        && mapOf(41) === 5 && mapOf(50) === 5
        && coinMultFor(1) === 1 && coinMultFor(11) === 2 && coinMultFor(21) === 3
        && coinMultFor(31) === 4 && coinMultFor(41) === 5
        && mapDef(1).name === 'NIGHT FIELD' && mapDef(11).name === 'RUINED CITY'
        && mapDef(21).name === 'POISON SWAMP' && mapDef(31).name === 'FROZEN CITY'
        && mapDef(41).name === 'HEART OF DARKNESS');

      // 14. A new boss enrages at half HP — the stage-30 king and the
      // stage-50 final boss.
      const king = makeZombie('paleking', 2, 600, 30);
      this.zombies.push(king);
      king.hp = Math.floor(king.maxHp * 0.4);
      updateZombie(king, this, 1 / 60);
      const dark = makeZombie('darkone', 2, 600, 50);
      this.zombies.push(dark);
      dark.hp = Math.floor(dark.maxHp * 0.4);
      updateZombie(dark, this, 1 / 60);
      check('new bosses phase 2 enrage (paleking + darkone)', king.enraged && king.phase === 2 && dark.enraged && dark.phase === 2);

      // 14a. Boss HP multipliers: stage 5 of each map x4, stage 10 of
      // each map x6, on top of the per-stage growth.
      const abo5 = makeZombie('abomination', 2, 600, 5);
      const doom10 = makeZombie('doombringer', 2, 600, 10);
      const dark50 = makeZombie('darkone', 2, 600, 50);
      check('boss HP 4x on stage 5, 6x on stage 10',
        abo5.hp === Math.round(1500 * (1 + 4 * 0.08) * 4)
        && doom10.hp === Math.round(2600 * (1 + 9 * 0.08) * 6)
        && dark50.hp === Math.round(7000 * (1 + 49 * 0.08) * 6));

      // 14b. A boss that reaches the base dies on the wire WITHOUT being
      // killed — its bar must vanish at once, the stage must still
      // clear, and the next stage must start with no stale bar. All 10
      // bosses, one per boss stage, base HP high enough to survive the
      // hit and no soldiers that could kill the boss first.
      const bossBaseStages = [
        [5, 'abomination'], [10, 'doombringer'], [15, 'plagueborn'],
        [20, 'dreadnought'], [25, 'gravekeeper'], [30, 'paleking'],
        [35, 'frostmaw'], [40, 'glacierking'], [45, 'voidlord'], [50, 'darkone'],
      ];
      const bossBaseResults = [];
      for (const [stage, type] of bossBaseStages) {
        this.startRun(stage);
        // No queue spawns while the boss walks in: the boss is placed
        // by hand, exactly as the spawn loop does (push + bossRef).
        this.spawnIndex = this.spawnQueue.length;
        const boss = makeZombie(type, 2, this.baseX + 12, stage);
        boss.specialCd = 999; // no minion summons mid-walk
        this.zombies.push(boss);
        this.bossRef = boss;
        this.syncHUD();
        const barShown = !$('hud-boss').classList.contains('hidden');
        for (let i = 0; i < 120 && !boss.dead; i++) this.update(1 / 60);
        this.syncHUD();
        const barGone = this.bossRef === null && boss.dead
          && $('hud-boss').classList.contains('hidden')
          && this.floatTexts.some((t) => t.text === `${boss.name} REACHED THE BASE!`);
        let nextClean = false;
        if (stage < 50) {
          // Field empty + queue spent: update() already stage-cleared
          // to draft; move on and confirm the next stage has no bar.
          this.nextStage();
          this.syncHUD();
          nextClean = this.state === 'playing' && this.bossRef === null
            && $('hud-boss').classList.contains('hidden');
        } else {
          // Stage 50: clearing wins the run instead of drafting.
          nextClean = this.state === 'victory' && this.bossRef === null
            && $('hud-boss').classList.contains('hidden');
        }
        bossBaseResults.push(`${type}:${barShown && barGone && nextClean ? 'ok' : 'FAIL'}`);
      }
      check(`boss reaching base: bar vanishes, stage clears, next stage clean — ${bossBaseResults.join(' ')}`,
        bossBaseResults.every((r) => r.endsWith(':ok')));

      // 15. Kill bounty scales with the map: x2 on map 2, x3 on map 3,
      // x4 on map 4, x5 on map 5.
      this.startRun(11);
      const coins11 = this.coins;
      const z11 = makeZombie('shambler', 0, 400, 11);
      this.zombies.push(z11);
      this.killZombie(z11);
      const got11 = this.coins - coins11;
      this.startRun(21);
      const coins21 = this.coins;
      const z21 = makeZombie('shambler', 0, 400, 21);
      this.zombies.push(z21);
      this.killZombie(z21);
      const got21 = this.coins - coins21;
      this.startRun(31);
      const coins31 = this.coins;
      const z31 = makeZombie('shambler', 0, 400, 31);
      this.zombies.push(z31);
      this.killZombie(z31);
      const got31 = this.coins - coins31;
      this.startRun(41);
      const coins41 = this.coins;
      const z41 = makeZombie('shambler', 0, 400, 41);
      this.zombies.push(z41);
      this.killZombie(z41);
      const got41 = this.coins - coins41;
      check('kill bounty x2/x3/x4/x5 on maps 2/3/4/5', got11 === z11.bounty * 2 && got21 === z21.bounty * 3 && got31 === z31.bounty * 4 && got41 === z41.bounty * 5);

      // 16. Map transitions: clearing 10 leads to 11, 20 to 21, 30 to 31,
      // 40 to 41.
      this.stage = 10;
      this.stageClear();
      this.nextStage();
      const at11 = this.stage === 11 && mapOf(this.stage) === 2;
      this.stage = 20;
      this.stageClear();
      this.nextStage();
      const at21 = this.stage === 21 && mapOf(this.stage) === 3;
      this.stage = 30;
      this.stageClear();
      this.nextStage();
      const at31 = this.stage === 31 && mapOf(this.stage) === 4;
      this.stage = 40;
      this.stageClear();
      this.nextStage();
      check('map transitions 10->11, 20->21, 30->31, 40->41', at11 && at21 && at31 && this.stage === 41 && mapOf(this.stage) === 5);

      // 17. Clearing stage 50 wins the whole run.
      this.stage = 50;
      this.stageClear();
      check('final victory at stage 50', this.state === 'victory');

      // 18. New zombie types behave as designed.
      // Leaper dashes forward in bursts.
      const leap = makeZombie('leaper', 0, 500, 3);
      leap.leapCd = 0;
      const leapX = leap.x;
      updateZombie(leap, this, 1 / 60);
      check('leaper dashes forward', leap.x < leapX);
      // Splitter hatches 2 mites where it died.
      this.startRun(5);
      const split = makeZombie('splitter', 0, 500, 5);
      this.zombies.push(split);
      const beforeSplit = this.zombies.length;
      this.killZombie(split);
      check('splitter splits into 2 mites', this.zombies.filter((z) => z.type === 'mite' && !z.dead).length === 2);
      // Juggernaut shrugs off rifle fire (armor 0.6).
      const jug = makeZombie('juggernaut', 0, 500, 12);
      const jugHp = jug.hp;
      this.damageZombie(jug, 100, true);
      check('juggernaut armor cuts bullet damage', jug.hp === jugHp - 40);
      // Mortar shoots farther and slower than a spitter, harder per shot.
      const mort = makeZombie('mortar', 0, 500, 13);
      check('mortar long range + heavy shot', mort.range === 340 && mort.shotDmg === 14 && mort.attackRate === 2.6);
      // A mortar walks closer when its target cannot shoot back — no
      // out-of-range stalemate where the stage can never end.
      this.startRun(13);
      const mort2 = makeZombie('mortar', 0, 710, 13);
      const lmg = makeSoldier('lmg', 0, 2, 370, this.laneY(0));
      this.soldiers.push(lmg);
      this.zombies.push(mort2);
      const mortX = mort2.x;
      for (let i = 0; i < 120; i++) updateZombie(mort2, this, 1 / 60);
      check('mortar closes in when target cannot shoot back', mort2.x < mortX);
      // Rager speeds up once hurt below half HP.
      const rag = makeZombie('rager', 0, 500, 14);
      rag.hp = Math.floor(rag.maxHp * 0.4);
      updateZombie(rag, this, 1 / 60);
      check('rager rages below half HP', rag.raging === true);
      // Regenerator heals over time.
      const regen = makeZombie('regenerator', 0, 500, 22);
      regen.hp = Math.floor(regen.maxHp * 0.5);
      const regenHp = regen.hp;
      updateZombie(regen, this, 1);
      check('regenerator heals', regen.hp > regenHp);
      // Swarmer runs faster next to another swarmer.
      const sw1 = makeZombie('swarmer', 0, 500, 22);
      const sw2 = makeZombie('swarmer', 0, 540, 22);
      sw1.y = this.laneY(0); sw2.y = this.laneY(0);
      this.zombies.push(sw1, sw2);
      updateZombie(sw1, this, 1 / 60);
      check('swarmer packs speed up', sw1.packBoost === true);
      // Bloater's blast is bigger and nastier than an exploder's.
      this.startRun(23);
      const bloat = makeZombie('bloater', 2, 500, 23);
      bloat.y = this.laneY(2);
      const nearSol = makeSoldier('rifleman', 2, 1, 480, this.laneY(2));
      const farSol = makeSoldier('rifleman', 2, 3, 700, this.laneY(2));
      this.soldiers.push(nearSol, farSol);
      this.zombies.push(bloat);
      const nearHp = nearSol.hp;
      this.killZombie(bloat);
      check('bloater blast hurts nearby soldiers', nearSol.hp === nearHp - 40 && farSol.hp === farSol.maxHp);
      // Blinker teleports forward.
      const blink = makeZombie('blinker', 0, 500, 32);
      blink.blinkCd = 0;
      const blinkX = blink.x;
      updateZombie(blink, this, 1 / 60);
      check('blinker teleports forward', blink.x < blinkX);
      // Shieldbearer protects zombies near it (bullets only).
      const shield = makeZombie('shieldbearer', 0, 500, 33);
      const guarded = makeZombie('shambler', 0, 520, 33);
      this.zombies.push(shield, guarded);
      const guardHp = guarded.hp;
      this.damageZombie(guarded, 100, true);
      check('shieldbearer aura cuts bullet damage', guarded.hp === guardHp - 70);
      // Freezer chills the soldier it hits (fire rate halves).
      this.startRun(34);
      const frz = makeZombie('freezer', 0, 500, 34);
      const chilled = makeSoldier('rifleman', 0, 1, 400, this.laneY(0));
      this.soldiers.push(chilled);
      this.zombies.push(frz);
      this.addEnemyShot(420, this.laneY(0), chilled, 6, true);
      updateEnemyShots(this, 1 / 60);
      check('freezer chill slows soldier fire', chilled.chillUntil > this.time);
      // Voidwalker phases out — bullets pass through while phased.
      this.startRun(42);
      const vw = makeZombie('voidwalker', 0, 500, 42);
      vw.phaseCd = 0;
      updateZombie(vw, this, 1 / 60);
      const vwHp = vw.hp;
      this.zombies.push(vw);
      this.addBullet({ x: 480, y: this.laneY(0), vx: 620, vy: 0, dmg: 100, pierce: 0, radius: 4, color: '#fff', lane: 0, from: 'rifleman' });
      vw.y = this.laneY(0);
      updateBullets(this, 1 / 60);
      check('voidwalker phases out, bullets pass through', vw.phased === true && vw.hp === vwHp);
      // Summoner keeps calling shamblers.
      const sum = makeZombie('summoner', 0, 500, 43);
      sum.summonCd = 0;
      const shamBefore = this.zombies.filter((z) => z.type === 'shambler').length;
      updateZombie(sum, this, 1 / 60);
      check('summoner summons shamblers', this.zombies.filter((z) => z.type === 'shambler').length === shamBefore + 1);
      // Reaper's first bite deals double damage.
      this.startRun(44);
      const reap = makeZombie('reaper', 0, 500, 44);
      const prey = makeSoldier('rifleman', 0, 2, 480, this.laneY(0));
      this.soldiers.push(prey);
      this.zombies.push(reap);
      const preyHp = prey.hp;
      reap.attackCd = 0;
      updateZombie(reap, this, 1 / 60);
      check('reaper first strike deals double damage', prey.hp === preyHp - reap.dmg * 2);

      // 19. New types are gated by map — none in earlier maps' mixes.
      const typesIn = (stage) => new Set(stageComposition(stage).queue.map((e) => e.type));
      const map2Types = ['juggernaut', 'mortar', 'rager'];
      const map3Types = ['regenerator', 'swarmer', 'bloater'];
      const map4Types = ['blinker', 'shieldbearer', 'freezer'];
      const map5Types = ['voidwalker', 'summoner', 'reaper'];
      let gating = true;
      for (let s = 1; s <= 10; s++) for (const t of [...map2Types, ...map3Types, ...map4Types, ...map5Types]) if (typesIn(s).has(t)) gating = false;
      for (let s = 11; s <= 20; s++) for (const t of [...map3Types, ...map4Types, ...map5Types]) if (typesIn(s).has(t)) gating = false;
      for (let s = 21; s <= 30; s++) for (const t of [...map4Types, ...map5Types]) if (typesIn(s).has(t)) gating = false;
      for (let s = 31; s <= 40; s++) for (const t of map5Types) if (typesIn(s).has(t)) gating = false;
      check('new zombie types gated by map', gating
        && typesIn(12).has('juggernaut') && typesIn(22).has('regenerator')
        && typesIn(32).has('blinker') && typesIn(42).has('voidwalker'));

      // 20. HP multiplier per map: a map-5 zombie takes far more hits
      // than the same zombie on map 1 (and bosses are NOT multiplied).
      const hp1 = makeZombie('shambler', 0, 500, 1).hp;
      const hp11 = makeZombie('shambler', 0, 500, 11).hp;
      const hp21 = makeZombie('shambler', 0, 500, 21).hp;
      const hp31 = makeZombie('shambler', 0, 500, 31).hp;
      const hp41 = makeZombie('shambler', 0, 500, 41).hp;
      const hp50 = makeZombie('shambler', 0, 500, 50).hp;
      check('HP multiplier rises per map', hp1 === 30 && hp11 > hp1 && hp21 > hp11 && hp31 > hp21 && hp41 > hp31 && hp50 > hp41
        && hpMultFor(1) === 1 && hpMultFor(11) === 1.25 && hpMultFor(21) === 1.5
        && hpMultFor(31) === 1.8 && hpMultFor(41) === 2.1);

      // 21. Smooth difficulty curve: speed, spawn rate and difficulty
      // labels all climb from stage 1 to stage 50.
      check('difficulty climbs smoothly 1->50', speedMultFor(50) > speedMultFor(30) && speedMultFor(30) > speedMultFor(1)
        && spawnGapFor(50) <= spawnGapFor(30) && spawnGapFor(30) < spawnGapFor(1) // gap plateaus at the spawn-budget floor once the queue hits the cap
        && difficultyFor(1) === 'EASY' && difficultyFor(11) === 'NORMAL'
        && difficultyFor(21) === 'TOUGH' && difficultyFor(31) === 'HARD'
        && difficultyFor(41) === 'EXTREME');

      // 22. Zombie counts climb +50% per stage from stage 1's 14,
      // capped at 600 horde (601 in the queue on boss stages, the boss
      // is the +1): 14/21/32/47/71/106/159/239/359/538/600.
      const q = (s) => stageComposition(s).queue.length;
      check('counts climb +50%/stage to 600 cap', q(1) === 14 && q(2) === 21 && q(3) === 32 && q(4) === 47 && q(5) === 72 && q(6) === 106 && q(7) === 159 && q(8) === 239 && q(9) === 359 && q(10) === 539 && q(30) === 601 && q(50) === 601);

      // 23. Playability sims: a reasonable squad clears an early stage
      // of each map — harder, not impossible.
      const squad11 = [['rifleman', 0, 0], ['rifleman', 1, 1], ['shotgunner', 0, 2], ['sniper', 3, 0], ['lmg', 2, 1], ['flamethrower', 4, 0], ['lmg', 4, 1]];
      // 10 soldiers, 2 per lane — a lane with a single soldier is the
      // bottleneck (its zombies outlive the stage), so later stages get
      // a full two-deep line.
      const squad21 = [['rifleman', 0, 0], ['shotgunner', 0, 2], ['rifleman', 1, 1], ['sniper', 1, 2], ['lmg', 2, 1], ['shotgunner', 2, 0], ['sniper', 3, 0], ['lmg', 3, 2], ['flamethrower', 4, 0], ['lmg', 4, 1]];
      const ok11 = simStage(11, squad11, { rifleman: 2, shotgunner: 2, sniper: 1, lmg: 2, flamethrower: 1 }, ['ap-rounds', 'field-rations'], 36000);
      const ok21 = simStage(21, squad21, { rifleman: 3, shotgunner: 2, sniper: 2, lmg: 2, flamethrower: 2 }, ['ap-rounds', 'field-rations', 'barbed-wire'], 32400);
      const ok31 = simStage(31, squad21, { rifleman: 3, shotgunner: 3, sniper: 3, lmg: 2, flamethrower: 2 }, ['ap-rounds', 'field-rations', 'barbed-wire', 'lucky-scope'], 37800);
      const ok41 = simStage(41, squad21, { rifleman: 3, shotgunner: 3, sniper: 3, lmg: 3, flamethrower: 2 }, ['ap-rounds', 'field-rations', 'barbed-wire', 'lucky-scope', 'long-barrels', 'reinforced-plating'], 54000);
      // Stage 50's DARK ONE (206,640 HP) outlasts a 1200s budget with a
      // 10-soldier tier-3 squad — the final stage gets the map-5 loadout
      // a real player owns by then: 2 RPGs + Rapid Trigger on top of the
      // other relics.
      const squad50 = [['railgunner', 0, 0], ['rpg', 0, 2], ['rifleman', 1, 0], ['sniper', 1, 2], ['lmg', 2, 0], ['grenadier', 2, 2], ['sniper', 3, 0], ['lmg', 3, 2], ['flamethrower', 4, 0], ['rpg', 4, 2]];
      const ok50 = simStage(50, squad50, { rifleman: 3, shotgunner: 3, sniper: 3, lmg: 3, flamethrower: 3, railgunner: 3, grenadier: 3, rpg: 3 }, ['ap-rounds', 'rapid-trigger', 'field-rations', 'barbed-wire', 'lucky-scope', 'long-barrels', 'reinforced-plating'], 108000);
      check(`playability sim clears stage 11 [${ok11.result} z=${ok11.z} q=${ok11.q} base=${ok11.base} sol=${ok11.sol}]`, ok11.result === 'cleared');
      check(`playability sim clears stage 21 [${ok21.result} left=${ok21.z} q=${ok21.q} base=${ok21.base} sol=${ok21.sol}]`, ok21.result === 'cleared');
      check(`playability sim clears stage 31 [${ok31.result} left=${ok31.z} q=${ok31.q} base=${ok31.base} sol=${ok31.sol}]`, ok31.result === 'cleared');
      check(`playability sim clears stage 41 [${ok41.result} left=${ok41.z} q=${ok41.q} base=${ok41.base} sol=${ok41.sol}]`, ok41.result === 'cleared');
      check(`playability sim clears stage 50 [${ok50.result} left=${ok50.z} q=${ok50.q} base=${ok50.base} sol=${ok50.sol}]`, ok50.result === 'cleared');

      // 24. Concurrency cap: never more than ~64 zombies alive at once,
      // even on the biggest wave (60 from the queue + at most 2 mites
      // hatching from one splitter death; measured during the stage-50
      // sim above).
      check('max ~64 zombies alive at once', this.maxAlive <= 64 && this.maxAlive > 0);

      // 25. Pause menu: pause freezes the game, quit returns to the
      // title with progress kept, restart goes back to the run's start.
      this.startRun(12);
      this.clearedStage = 11;
      this.coins = 500;
      this.deploySoldier('rifleman', 0, 0);
      const zx = makeZombie('shambler', 0, 500, 12);
      this.zombies.push(zx);
      const timeBefore = this.time;
      const zxBefore = zx.x;
      this.pauseGame();
      const pausedOk = this.state === 'paused';
      for (let i = 0; i < 120; i++) this.update(1 / 60);
      const frozenOk = this.time === timeBefore && zx.x === zxBefore;
      const pauseBtns = $('btn-resume') && $('btn-pause-restart') && $('btn-pause-sound') && $('btn-pause-quit');
      this.quitToMenu();
      const quitOk = this.state === 'title' && this.clearedStage === 11;
      this.startRun(12);
      this.pauseGame();
      this.restartRun();
      const restartOk = this.state === 'playing' && this.stage === 12;
      check('pause freezes update + menu buttons exist + quit keeps progress + restart from pause', pausedOk && frozenOk && !!pauseBtns && quitOk && restartOk);

      // 26. New weapons: one per map, RPG on map 5.
      // Gating: only the base 5 on map 1, +1 per map, 9 total on map 5.
      check('new weapons gated by map (5/6/7/8/9)', soldiersForMap(1).length === 5
        && soldiersForMap(2).length === 6 && soldiersForMap(3).length === 7
        && soldiersForMap(4).length === 8 && soldiersForMap(5).length === 9
        && soldiersForMap(1).every(([t]) => t !== 'grenadier' && t !== 'rpg')
        && soldiersForMap(2).some(([t]) => t === 'grenadier')
        && soldiersForMap(5).some(([t]) => t === 'rpg'));
      // Deploy is gated too: no RPG on stage 1, RPG deploys on stage 41.
      this.startRun(1);
      this.coins = 99999;
      const noRpg = !this.deploySoldier('rpg', 0, 0);
      this.startRun(41);
      this.coins = 99999;
      const yesRpg = this.deploySoldier('rpg', 0, 0);
      check('deploy gated by map: no RPG on stage 1, RPG on stage 41', noRpg && yesRpg && this.soldiers.length === 1);
      // Starting coins afford the new weapon of the map you jump into.
      this.startRun(11);
      const afford11 = this.coins >= SOLDIER_TYPES.grenadier.cost;
      this.startRun(21);
      const afford21 = this.coins >= SOLDIER_TYPES.railgunner.cost;
      this.startRun(31);
      const afford31 = this.coins >= SOLDIER_TYPES.cryogunner.cost;
      this.startRun(41);
      const afford41 = this.coins >= SOLDIER_TYPES.rpg.cost;
      check('starting coins afford each map weapon', afford11 && afford21 && afford31 && afford41);
      // Grenadier: the blast hurts a second zombie standing next to the target.
      this.startRun(11);
      this.coins = 99999;
      this.deploySoldier('grenadier', 0, 0);
      const g1 = makeZombie('shambler', 0, 420, 11);
      const g2 = makeZombie('shambler', 0, 460, 11);
      g1.y = this.laneY(0); g2.y = this.laneY(0);
      this.zombies.push(g1, g2);
      const g2Hp = g2.hp;
      for (let i = 0; i < 300; i++) this.update(1 / 60);
      check('grenadier splash hurts the cluster', g2.hp < g2Hp);
      // Railgunner: one slug wounds two zombies in the same lane.
      this.startRun(21);
      this.coins = 99999;
      this.deploySoldier('railgunner', 0, 0);
      const r1 = makeZombie('shambler', 0, 500, 21);
      const r2 = makeZombie('shambler', 0, 640, 21);
      r1.y = this.laneY(0); r2.y = this.laneY(0);
      this.zombies.push(r1, r2);
      const r1Hp = r1.hp; const r2Hp = r2.hp;
      for (let i = 0; i < 300; i++) this.update(1 / 60);
      check('railgunner pierces the whole lane', r1.hp < r1Hp && r2.hp < r2Hp);
      // Cryogunner: its hits leave the zombie slowed.
      this.startRun(31);
      this.coins = 99999;
      this.deploySoldier('cryogunner', 0, 0);
      const c1 = makeZombie('shambler', 0, 420, 31);
      c1.y = this.laneY(0);
      this.zombies.push(c1);
      for (let i = 0; i < 180; i++) this.update(1 / 60);
      check('cryogunner chills its target', c1.slowUntil > this.time);
      // RPG: one rocket wounds a whole cluster at once.
      this.startRun(41);
      this.coins = 99999;
      this.deploySoldier('rpg', 0, 0);
      const p1 = makeZombie('shambler', 0, 500, 41);
      const p2 = makeZombie('shambler', 0, 540, 41);
      const p3 = makeZombie('shambler', 0, 580, 41);
      p1.y = this.laneY(0); p2.y = this.laneY(0); p3.y = this.laneY(0);
      this.zombies.push(p1, p2, p3);
      const p1Hp = p1.hp; const p2Hp = p2.hp; const p3Hp = p3.hp;
      for (let i = 0; i < 300; i++) this.update(1 / 60);
      check('rpg rocket wounds the whole cluster', p1.hp < p1Hp && p2.hp < p2Hp && p3.hp < p3Hp);
      // Weapon tiers raise the new weapons' damage too.
      this.coins = 99999;
      const rpgDmg1 = weaponStats('rpg', 1).dmg;
      const boughtRpg = this.buyWeaponTier('rpg');
      const rpgDmg2 = weaponStats('rpg', this.weaponTiers.rpg).dmg;
      check('weapon upgrade tier raises rpg damage', boughtRpg && rpgDmg2 > rpgDmg1 && this.weaponTiers.rpg === 2);
      // Playability sims with the new weapons: a squad that uses them
      // clears an early stage of each of their maps.
      const squad11b = [['grenadier', 0, 0], ['rifleman', 1, 1], ['shotgunner', 0, 2], ['sniper', 3, 0], ['lmg', 2, 1], ['flamethrower', 4, 0], ['lmg', 4, 1]];
      const ok11b = simStage(11, squad11b, { grenadier: 2, rifleman: 2, shotgunner: 2, sniper: 1, lmg: 2, flamethrower: 1 }, ['ap-rounds', 'field-rations'], 36000);
      const squad21b = [['railgunner', 0, 0], ['shotgunner', 0, 2], ['rifleman', 1, 1], ['sniper', 1, 2], ['lmg', 2, 1], ['grenadier', 2, 0], ['sniper', 3, 0], ['lmg', 3, 2], ['flamethrower', 4, 0], ['lmg', 4, 1]];
      const ok21b = simStage(21, squad21b, { railgunner: 2, grenadier: 2, rifleman: 3, shotgunner: 2, sniper: 2, lmg: 2, flamethrower: 2 }, ['ap-rounds', 'field-rations', 'barbed-wire'], 32400);
      const squad31b = [['cryogunner', 0, 0], ['shotgunner', 0, 2], ['rifleman', 1, 1], ['sniper', 1, 2], ['lmg', 2, 1], ['railgunner', 2, 0], ['sniper', 3, 0], ['lmg', 3, 2], ['flamethrower', 4, 0], ['lmg', 4, 1]];
      const ok31b = simStage(31, squad31b, { cryogunner: 2, railgunner: 2, rifleman: 3, shotgunner: 3, sniper: 3, lmg: 2, flamethrower: 2 }, ['ap-rounds', 'field-rations', 'barbed-wire', 'lucky-scope'], 37800);
      const squad41b = [['rpg', 0, 0], ['cryogunner', 0, 2], ['rifleman', 1, 1], ['sniper', 1, 2], ['lmg', 2, 1], ['railgunner', 2, 0], ['sniper', 3, 0], ['lmg', 3, 2], ['flamethrower', 4, 0], ['rpg', 4, 1]];
      const ok41b = simStage(41, squad41b, { rpg: 2, cryogunner: 2, railgunner: 2, rifleman: 3, shotgunner: 3, sniper: 3, lmg: 3, flamethrower: 2 }, ['ap-rounds', 'field-rations', 'barbed-wire', 'lucky-scope', 'long-barrels', 'reinforced-plating'], 54000);
      check(`new-weapon sim clears stage 11 with grenadier [${ok11b.result} z=${ok11b.z} q=${ok11b.q} base=${ok11b.base}]`, ok11b.result === 'cleared');
      check(`new-weapon sim clears stage 21 with railgunner [${ok21b.result} left=${ok21b.z} q=${ok21b.q} base=${ok21b.base}]`, ok21b.result === 'cleared');
      check(`new-weapon sim clears stage 31 with cryogunner [${ok31b.result} left=${ok31b.z} q=${ok31b.q} base=${ok31b.base}]`, ok31b.result === 'cleared');
      check(`new-weapon sim clears stage 41 with rpg [${ok41b.result} left=${ok41b.z} q=${ok41b.q} base=${ok41b.base}]`, ok41b.result === 'cleared');

      // 23b. Boss-stage playability sims: every boss stage clears with
      // a reasonable squad for its map — the 4x/6x boss HP and the 600
      // cap make bosses a grind, not a wall. Stage 50 is covered by
      // check 23's ok50 (same squad, same rules).
      const squad5 = [['rifleman', 0, 0], ['rifleman', 1, 1], ['shotgunner', 0, 2], ['sniper', 3, 0], ['lmg', 2, 1], ['flamethrower', 4, 0], ['lmg', 4, 1]];
      const ok5 = simStage(5, squad5, { rifleman: 2, shotgunner: 2, sniper: 1, lmg: 2, flamethrower: 1 }, ['ap-rounds'], 36000);
      // Boss sims use 10 soldiers (2 per lane, high-DPS types) and the
      // damage relics a real player owns by that stage — a boss lands in
      // a random lane, so a 7-soldier squad's boss-lane DPS swings ~2.4x
      // with the lane draw and the sim flips pass/fail run to run.
      const squad10 = [['sniper', 0, 0], ['rifleman', 0, 2], ['sniper', 1, 0], ['lmg', 1, 2], ['flamethrower', 2, 0], ['lmg', 2, 2], ['sniper', 3, 0], ['rifleman', 3, 2], ['flamethrower', 4, 0], ['lmg', 4, 2]];
      const ok10 = simStage(10, squad10, { rifleman: 2, shotgunner: 2, sniper: 2, lmg: 2, flamethrower: 2 }, ['ap-rounds', 'rapid-trigger', 'long-barrels', 'lucky-scope'], 72000);
      const squad15 = [['grenadier', 0, 0], ['sniper', 0, 2], ['rifleman', 1, 0], ['lmg', 1, 2], ['flamethrower', 2, 0], ['grenadier', 2, 2], ['sniper', 3, 0], ['rifleman', 3, 2], ['lmg', 4, 0], ['flamethrower', 4, 2]];
      const ok15 = simStage(15, squad15, { grenadier: 2, rifleman: 2, shotgunner: 2, sniper: 2, lmg: 2, flamethrower: 2 }, ['ap-rounds', 'rapid-trigger', 'long-barrels', 'lucky-scope', 'field-rations'], 72000);
      const ok20 = simStage(20, squad21b, { railgunner: 2, grenadier: 2, rifleman: 3, shotgunner: 2, sniper: 2, lmg: 2, flamethrower: 2 }, ['ap-rounds', 'rapid-trigger', 'long-barrels', 'lucky-scope', 'field-rations'], 81000);
      const ok25 = simStage(25, squad21b, { railgunner: 2, grenadier: 2, rifleman: 3, shotgunner: 2, sniper: 2, lmg: 2, flamethrower: 2 }, ['ap-rounds', 'rapid-trigger', 'long-barrels', 'lucky-scope', 'field-rations', 'barbed-wire'], 54000);
      const ok30 = simStage(30, squad21b, { railgunner: 2, grenadier: 2, rifleman: 3, shotgunner: 3, sniper: 3, lmg: 2, flamethrower: 2 }, ['ap-rounds', 'rapid-trigger', 'long-barrels', 'lucky-scope', 'field-rations', 'barbed-wire'], 90000);
      const ok35 = simStage(35, squad31b, { cryogunner: 2, railgunner: 2, rifleman: 3, shotgunner: 3, sniper: 3, lmg: 2, flamethrower: 2 }, ['ap-rounds', 'rapid-trigger', 'long-barrels', 'lucky-scope', 'field-rations', 'barbed-wire'], 72000);
      const ok40 = simStage(40, squad31b, { cryogunner: 2, railgunner: 2, rifleman: 3, shotgunner: 3, sniper: 3, lmg: 3, flamethrower: 2 }, ['ap-rounds', 'rapid-trigger', 'long-barrels', 'lucky-scope', 'field-rations', 'barbed-wire'], 108000);
      const ok45 = simStage(45, squad41b, { rpg: 2, cryogunner: 2, railgunner: 2, rifleman: 3, shotgunner: 3, sniper: 3, lmg: 3, flamethrower: 2 }, ['ap-rounds', 'rapid-trigger', 'long-barrels', 'lucky-scope', 'field-rations', 'reinforced-plating'], 81000);
      check(`boss sim clears stage 5 (4x abomination) [${ok5.result} t=${ok5.t}s z=${ok5.z} q=${ok5.q} base=${ok5.base} sol=${ok5.sol}]`, ok5.result === 'cleared');
      check(`boss sim clears stage 10 (6x doombringer) [${ok10.result} t=${ok10.t}s z=${ok10.z} q=${ok10.q} base=${ok10.base} sol=${ok10.sol}]`, ok10.result === 'cleared');
      check(`boss sim clears stage 15 (4x plagueborn) [${ok15.result} t=${ok15.t}s z=${ok15.z} q=${ok15.q} base=${ok15.base} sol=${ok15.sol}]`, ok15.result === 'cleared');
      check(`boss sim clears stage 20 (6x dreadnought) [${ok20.result} t=${ok20.t}s z=${ok20.z} q=${ok20.q} base=${ok20.base} sol=${ok20.sol}]`, ok20.result === 'cleared');
      check(`boss sim clears stage 25 (4x gravekeeper) [${ok25.result} t=${ok25.t}s z=${ok25.z} q=${ok25.q} base=${ok25.base} sol=${ok25.sol}]`, ok25.result === 'cleared');
      check(`boss sim clears stage 30 (6x paleking) [${ok30.result} t=${ok30.t}s z=${ok30.z} q=${ok30.q} base=${ok30.base} sol=${ok30.sol}]`, ok30.result === 'cleared');
      check(`boss sim clears stage 35 (4x frostmaw) [${ok35.result} t=${ok35.t}s z=${ok35.z} q=${ok35.q} base=${ok35.base} sol=${ok35.sol}]`, ok35.result === 'cleared');
      check(`boss sim clears stage 40 (6x glacierking) [${ok40.result} t=${ok40.t}s z=${ok40.z} q=${ok40.q} base=${ok40.base} sol=${ok40.sol}]`, ok40.result === 'cleared');
      check(`boss sim clears stage 45 (4x voidlord) [${ok45.result} t=${ok45.t}s z=${ok45.z} q=${ok45.q} base=${ok45.base} sol=${ok45.sol}]`, ok45.result === 'cleared');
      check(`boss sim clears stage 50 (6x darkone, check 23) [${ok50.result} t=${ok50.t}s z=${ok50.z} q=${ok50.q} base=${ok50.base} sol=${ok50.sol}]`, ok50.result === 'cleared');

      // 23c. Max-tier loadout sims: every soldier the map unlocks, all
      // at tier 3, a full 15-post line — the proof the game stays
      // winnable at full upgrade after the +50% waves and 4x/6x bosses.
      // All boss stages + 11/21/31/41/50, one early stage per map.
      const maxSquad = (map) => {
        const types = soldiersForMap(map).map(([t]) => t);
        const squad = [];
        for (let p = 0; p < 15; p++) {
          const lane = p % 5; const col = Math.floor(p / 5);
          squad.push([types[(p + col) % types.length], lane, col]);
        }
        return squad;
      };
      const maxTiers = (map) => Object.fromEntries(soldiersForMap(map).map(([t]) => [t, 3]));
      const maxRelics = ['ap-rounds', 'rapid-trigger', 'long-barrels', 'lucky-scope', 'field-rations', 'reinforced-plating'];
      const ok5m = simStage(5, maxSquad(1), maxTiers(1), maxRelics, 27000);
      const ok10m = simStage(10, maxSquad(1), maxTiers(1), maxRelics, 54000);
      const ok11m = simStage(11, maxSquad(2), maxTiers(2), maxRelics, 36000);
      const ok15m = simStage(15, maxSquad(2), maxTiers(2), maxRelics, 54000);
      const ok20m = simStage(20, maxSquad(2), maxTiers(2), maxRelics, 63000);
      const ok21m = simStage(21, maxSquad(3), maxTiers(3), maxRelics, 32400);
      const ok25m = simStage(25, maxSquad(3), maxTiers(3), maxRelics, 54000);
      const ok30m = simStage(30, maxSquad(3), maxTiers(3), maxRelics, 72000);
      const ok31m = simStage(31, maxSquad(4), maxTiers(4), maxRelics, 37800);
      const ok35m = simStage(35, maxSquad(4), maxTiers(4), maxRelics, 63000);
      const ok40m = simStage(40, maxSquad(4), maxTiers(4), maxRelics, 81000);
      const ok41m = simStage(41, maxSquad(5), maxTiers(5), maxRelics, 54000);
      const ok45m = simStage(45, maxSquad(5), maxTiers(5), maxRelics, 81000);
      const ok50m = simStage(50, maxSquad(5), maxTiers(5), maxRelics, 135000);
      check(`max-tier sim clears stage 5 [${ok5m.result} t=${ok5m.t}s base=${ok5m.base} sol=${ok5m.sol}]`, ok5m.result === 'cleared');
      check(`max-tier sim clears stage 10 [${ok10m.result} t=${ok10m.t}s base=${ok10m.base} sol=${ok10m.sol}]`, ok10m.result === 'cleared');
      check(`max-tier sim clears stage 11 [${ok11m.result} t=${ok11m.t}s base=${ok11m.base} sol=${ok11m.sol}]`, ok11m.result === 'cleared');
      check(`max-tier sim clears stage 15 [${ok15m.result} t=${ok15m.t}s base=${ok15m.base} sol=${ok15m.sol}]`, ok15m.result === 'cleared');
      check(`max-tier sim clears stage 20 [${ok20m.result} t=${ok20m.t}s base=${ok20m.base} sol=${ok20m.sol}]`, ok20m.result === 'cleared');
      check(`max-tier sim clears stage 21 [${ok21m.result} t=${ok21m.t}s base=${ok21m.base} sol=${ok21m.sol}]`, ok21m.result === 'cleared');
      check(`max-tier sim clears stage 25 [${ok25m.result} t=${ok25m.t}s base=${ok25m.base} sol=${ok25m.sol}]`, ok25m.result === 'cleared');
      check(`max-tier sim clears stage 30 [${ok30m.result} t=${ok30m.t}s base=${ok30m.base} sol=${ok30m.sol}]`, ok30m.result === 'cleared');
      check(`max-tier sim clears stage 31 [${ok31m.result} t=${ok31m.t}s base=${ok31m.base} sol=${ok31m.sol}]`, ok31m.result === 'cleared');
      check(`max-tier sim clears stage 35 [${ok35m.result} t=${ok35m.t}s base=${ok35m.base} sol=${ok35m.sol}]`, ok35m.result === 'cleared');
      check(`max-tier sim clears stage 40 [${ok40m.result} t=${ok40m.t}s base=${ok40m.base} sol=${ok40m.sol}]`, ok40m.result === 'cleared');
      check(`max-tier sim clears stage 41 [${ok41m.result} t=${ok41m.t}s base=${ok41m.base} sol=${ok41m.sol}]`, ok41m.result === 'cleared');
      check(`max-tier sim clears stage 45 [${ok45m.result} t=${ok45m.t}s base=${ok45m.base} sol=${ok45m.sol}]`, ok45m.result === 'cleared');
      check(`max-tier sim clears stage 50 [${ok50m.result} t=${ok50m.t}s base=${ok50m.base} sol=${ok50m.sol}]`, ok50m.result === 'cleared');

      // 27. Incoming panel: hidden during play, shown only at stage
      // start (intro overlay), peekable from the HUD button.
      this.skipIntro = false;
      this.startRun(1);
      check('stage intro shows incoming at stage start', this.state === 'intro'
        && !$('overlay-intro').classList.contains('hidden')
        && $('intro-list').children.length > 0
        && $('intro-list').textContent.includes('Shambler')
        && $('intro-title').textContent.includes('FIRST LIGHT')
        && $('intro-meta').textContent.includes('DIFFICULTY: EASY'));
      check('incoming panel hidden while intro is up', !$('incoming').classList.contains('open'));
      this.beginStage();
      check('begin stage starts play + hides intro', this.state === 'playing'
        && $('overlay-intro').classList.contains('hidden'));
      for (let i = 0; i < 120; i++) this.update(1 / 60);
      check('incoming panel stays hidden during play', !$('incoming').classList.contains('open') && !this.peekOpen);
      this.toggleIncomingPeek();
      check('hud peek opens incoming panel', this.peekOpen && $('incoming').classList.contains('open'));
      this.toggleIncomingPeek();
      check('hud peek closes incoming panel', !this.peekOpen && !$('incoming').classList.contains('open'));
      this.toggleIncomingPeek();
      const peekTimeBefore = this.time;
      for (let i = 0; i < 60; i++) this.update(1 / 60);
      const frozenWhilePeek = this.time === peekTimeBefore;
      this.closeIncomingPeek();
      for (let i = 0; i < 60; i++) this.update(1 / 60);
      check('game freezes while peeking, resumes after close', frozenWhilePeek && this.time > peekTimeBefore && !this.peekOpen);
      this.startRun(5);
      check('intro lists boss + counts + counter hints', this.state === 'intro'
        && $('intro-title').textContent.includes('ABOMINATION')
        && $('intro-meta').textContent.includes('DIFFICULTY')
        && $('intro-list').textContent.includes('BOSS')
        && $('intro-list').textContent.includes('×')
        && $('intro-list').textContent.includes('Leaper'));
      // ---- desktop-only submit build vs phone-mode test build ----
      // The real game is desktop-only: every phone rule in style.css
      // lives under body.phone-mode, which the real game never has.
      // The test build adds the class (patch P9) and keeps the phone
      // layout + phone viewport. Checks branch on the class so both
      // builds stay green.
      const phoneMode = document.body.classList.contains('phone-mode');
      const vp = document.querySelector('meta[name="viewport"]');
      if (phoneMode) {
        check('viewport meta locks phone layout', !!vp
          && vp.content.includes('width=device-width')
          && vp.content.includes('user-scalable=no'));
        const rotateHint = $('rotate-hint');
        check('rotate hint exists + dismisses', !!rotateHint && !!$('btn-rotate-dismiss')
          && (rotateHint.classList.add('dismissed'), rotateHint.classList.contains('dismissed')));
      } else {
        check('desktop mode: viewport is width=1200 scale-to-fit', !!vp
          && vp.content.includes('width=1200')
          && !vp.content.includes('user-scalable=no')
          && !vp.content.includes('maximum-scale'));
        check('desktop mode: rotate hint never shows', !!$('rotate-hint')
          && getComputedStyle($('rotate-hint')).display === 'none');
        // DOM order + flex direction (robust while the bars are hidden
        // in menu-mode): left column first child of the row, field
        // second; deploy picks on top of the left column, skill and
        // throw bars side by side below them; bottom bar (selected
        // info only) after the game row in the column wrap.
        check('desktop mode: left column is left of the field, deploy on top',
          getComputedStyle($('game-row')).flexDirection === 'row'
          && getComputedStyle($('left-col')).alignSelf === 'flex-start'
          && $('game-row').children[0] === $('left-col')
          && $('game-row').children[1] === $('stage')
          && $('left-col').children[0] === $('deploy-bar')
          && getComputedStyle($('deploy-bar')).flexDirection === 'column');
        check('desktop mode: skill and throw bars sit side by side below deploy',
          $('left-col').children[1] === $('action-col')
          && getComputedStyle($('action-col')).flexDirection === 'row'
          && $('action-col').children[0] === $('skill-bar')
          && $('action-col').children[1] === $('throw-bar'));
        check('desktop mode: bottom bar (selected info) sits below the game row',
          getComputedStyle($('wrap')).flexDirection === 'column'
          && [...$('wrap').children].indexOf($('bottombar'))
            > [...$('wrap').children].indexOf($('game-row')));
      }
      check('canvas touch-action none (no scroll/zoom while playing)',
        getComputedStyle(this.canvas).touchAction === 'none');
      check('body overscroll none (no pull-to-refresh)',
        getComputedStyle(document.body).overscrollBehavior === 'none');
      // ---- tap-to-deploy on the canvas (end-to-end) ----
      // Pointer event -> getBoundingClientRect cell math -> soldier
      // deployed. Runs at every viewport size: the deploy tap must
      // work in desktop mode even in a 390px-wide window (the submit
      // build is desktop-only and is playtested on phones through the
      // width=1200 scale-to-fit, where clientX and the canvas rect
      // stay in the same coordinate space).
      this.skipIntro = true;
      this.startRun();
      const coinsBeforeTap = this.coins;
      const tapRect = this.canvas.getBoundingClientRect();
      const tapX = tapRect.left + (this.colX(0) / W) * tapRect.width;
      const tapY = tapRect.top + (this.laneY(0) / H) * tapRect.height;
      this.canvas.dispatchEvent(new PointerEvent('pointerdown',
        { clientX: tapX, clientY: tapY, bubbles: true }));
      // The soldier assertion is the tap-path proof (event -> cell math
      // -> deploy). The coin assertion only applies in the real game:
      // the test build's P2 tops coins up to 999999 in syncHUD, which
      // the tap handler calls right after deploying.
      const tapDeployed = this.soldiers.length === 1
        && this.soldiers[0].lane === 0 && this.soldiers[0].col === 0;
      const tapCharged = phoneMode || this.coins === coinsBeforeTap - 40;
      check('tap on canvas cell deploys the selected rifleman',
        tapDeployed && tapCharged);
      // ---- soldier death by chewing (bug: chewed soldiers never died) ----
      // The intro section above left skipIntro false — restore it, or the
      // run sits on the briefing overlay and nothing ever chews.
      this.skipIntro = true;
      this.startRun();
      this.chain = 8;
      this.deploySoldier('rifleman', 0, 0);
      const victim = this.soldiers[0];
      victim.hp = 5; // one bite kills
      const chewer = makeZombie('shambler', 0, victim.x + 20, 1);
      chewer.attackCd = 0;
      this.zombies.push(chewer);
      for (let i = 0; i < 120 && this.soldiers.includes(victim); i++) this.update(1 / 60);
      check('chewed soldier dies: removed, chain halved, SOLDIER DOWN shown',
        !this.soldiers.includes(victim) && this.chain === 4
        && this.floatTexts.some((t) => t.text === 'SOLDIER DOWN'));
      // ---- upgrade phase: weapon bars hide, return on play ----
      // The between-stage shop shows only the upgrade UI: deploy bar,
      // skill bar and throwables all hide during 'draft' and come back
      // the moment the next stage starts playing.
      this.skipIntro = true;
      this.startRun();
      this.stageClear(); // state -> 'draft', draft overlay shown
      this.syncHUD();
      check('weapon bars hidden during draft upgrade',
        getComputedStyle($('deploy-bar')).display === 'none'
        && getComputedStyle($('action-col')).display === 'none'
        && getComputedStyle($('bottombar')).display === 'none');
      this.nextStage(); // startStage(stage + 1) -> playing (skipIntro)
      this.syncHUD();
      check('weapon bars back during play',
        getComputedStyle($('deploy-bar')).display !== 'none'
        && getComputedStyle($('action-col')).display !== 'none'
        && getComputedStyle($('bottombar')).display !== 'none');
      // ---- phone layout proportions (phone-mode test build only) ----
      if (phoneMode && window.matchMedia('(orientation: landscape) and (max-height: 500px)').matches) {
        check('landscape short: no horizontal overflow',
          document.documentElement.scrollWidth <= window.innerWidth + 1);
        check('landscape short: field wider than half the viewport',
          $('stage').clientWidth > window.innerWidth * 0.5);
      }
      if (phoneMode && window.matchMedia('(max-width: 760px) and (orientation: portrait)').matches) {
        check('portrait menu overlay is fixed full-screen',
          getComputedStyle($('overlay-title')).position === 'fixed');
      }
      if (!phoneMode) {
        check('desktop mode: title overlay is absolute inside the stage, not fixed',
          getComputedStyle($('overlay-title')).position === 'absolute');
      }
      // 28. Game-over retry: straight back to the stage that was lost,
      // not stage 1 — the same fresh start as PILIH STAGE for that stage.
      this.skipIntro = true;
      // A run that began at stage 1, now lost on stage 7, with run
      // progress to lose: a relic, a bought weapon tier, stocked
      // throwables, coins and score.
      this.startRun(1);
      this.startStage(7);
      this.relics = ['ap-rounds'];
      this.weaponTiers.rifleman = 2;
      this.throwables = { bomb: 2, molotov: 1, atombomb: 0 };
      this.coins = 999;
      this.score = 5000;
      this.gameOver();
      const retryLabel = $('btn-restart').textContent;
      this.retryStage();
      check('retry after losing stage 7 restarts at stage 7, fresh',
        this.stage === 7 && this.state === 'playing' && this.baseHp === 100
        && this.coins === START_COINS(7) && this.relics.length === 0
        && this.weaponTiers.rifleman === 1 && this.throwables.bomb === 0
        && this.score === 0 && this.soldiers.length === 0
        && retryLabel.includes('STAGE 7'));
      // A run started from PILIH STAGE at 21, lost on 21: retry goes to 21.
      this.startRun(21);
      this.gameOver();
      this.retryStage();
      check('retry of a stage-select run restarts at that stage (21)',
        this.stage === 21 && this.state === 'playing' && this.baseHp === 100
        && this.coins === START_COINS(21) && this.runStartStage === 21);
      // The R key on the game-over screen retries the same stage too.
      this.startRun(1);
      this.startStage(7);
      this.gameOver();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' }));
      check('R key on game over retries the lost stage (7)',
        this.stage === 7 && this.state === 'playing');
      // Pause-menu MULAI ULANG is unchanged: back to the run's start.
      this.startRun(1);
      this.startStage(7);
      this.pauseGame();
      this.restartRun();
      check('pause restart still goes back to the run start (stage 1)',
        this.stage === 1 && this.state === 'playing');
      // 29. Menu structure: maps live inside PILIH MAP, not on the title.
      this.clearedStage = 0;
      this.quitToMenu();
      check('title menu shows no map cards, SELECT MAP button present',
        !$('map-list').closest('#overlay-title')
        && $('btn-stages').textContent.includes('SELECT MAP')
        && !$('overlay-title').classList.contains('hidden'));
      // Open the map picker: 5 cards, only map 1 unlocked at 0 cleared.
      $('btn-stages').onclick();
      const cards = [...document.querySelectorAll('#map-list .map-card')];
      check('SELECT MAP opens 5 map cards, only map 1 unlocked',
        !$('overlay-maps').classList.contains('hidden')
        && cards.length === 5 && !cards[0].disabled
        && cards.slice(1).every((c) => c.disabled)
        && cards[0].textContent.includes('NIGHT FIELD')
        && cards[4].textContent.includes('HEART OF DARKNESS'));
      // Tap map 1: its 10 stages, heading names the map.
      cards[0].onclick();
      const rows = [...document.querySelectorAll('#stage-list .stage-row')];
      check('tapping a map shows its 10 stages with map heading',
        !$('overlay-stages').classList.contains('hidden')
        && $('stages-title').textContent.includes('MAP 1')
        && rows.length === 10 && rows[0].textContent.includes('FIRST LIGHT'));
      // Back from stages goes to the map picker, back from maps to title.
      $('btn-stages-back').onclick();
      const backToMaps = !$('overlay-maps').classList.contains('hidden')
        && $('overlay-stages').classList.contains('hidden');
      $('btn-maps-back').onclick();
      check('back buttons: stages -> maps -> title',
        backToMaps && !$('overlay-title').classList.contains('hidden')
        && $('overlay-maps').classList.contains('hidden'));
      // Tap a stage row: the run starts at that stage. (Stage 3 is only
      // clickable once clearedStage >= 2, so clear a few stages first.)
      this.clearedStage = 5;
      $('btn-stages').onclick();
      [...document.querySelectorAll('#map-list .map-card')][0].onclick();
      const stageRows = [...document.querySelectorAll('#stage-list .stage-row')];
      stageRows[2].onclick(); // stage 3
      check('tapping a stage starts a run at that stage (3)',
        this.stage === 3 && this.state === 'playing' && this.baseHp === 100);
      // 30. Progress save: a stage clear writes the v2 progress key.
      // stageClear skips the write while selfTestMode is on, so flip
      // it off for this one check and restore it right after.
      this.selfTestMode = false;
      this.stage = 3;
      this.clearedStage = 2;
      this.state = 'playing';
      this.stageClear();
      const saveOk = lsGet('deadline_cleared_v2') === '3' && this.clearedStage === 3;
      this.selfTestMode = true;
      check('stage clear saves progress to the progress key', saveOk);
      this.skipIntro = true;
    } catch (err) {
      lines.push(`FAIL exception: ${err.message}`);
    }
    const failed = lines.filter((l) => l.startsWith('FAIL')).length;
    const result = failed === 0 ? 'SELFTEST PASS' : 'SELFTEST FAIL';
    const el = $('selftest');
    if (el) el.textContent = `${result} — ${lines.join(' | ')}`;
    document.title = result;
    // eslint-disable-next-line no-console
    console.log(result, lines.join(' | '));
  }
}

const game = new Game();
game.start();
