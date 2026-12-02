// soldiers.js — the 9 soldier types of DEADLINE and how they fight.
// A soldier type is { name, key, cost, hp, minMap, dmg, rate, range, color, desc }.
// minMap gates the weapon: it only appears from its map onward — the
// grenadier never shows up on map 1, the RPG never before map 5.
// Weapon tiers are bought in the between-stage shop and apply to every
// soldier of that type: tier 2 is +35% damage / +10% fire rate, tier 3
// doubles that bonus. updateSoldier() picks the nearest zombie in its lane
// inside range and fires; flamethrowers burn a cone instead of shooting.

export const SOLDIER_TYPES = {
  rifleman: {
    name: 'Rifleman', key: 'Q', cost: 40, hp: 60, minMap: 1,
    dmg: 12, rate: 1.2, range: 260, color: '#7ee787',
    desc: 'Cheap all-rounder. Steady rifle, medium range.',
  },
  shotgunner: {
    name: 'Shotgunner', key: 'W', cost: 70, hp: 80, minMap: 1,
    dmg: 8, rate: 0.8, range: 150, color: '#ffb703',
    desc: '3 pellets up close. Melts runners and crawlers.',
  },
  sniper: {
    name: 'Sniper', key: 'E', cost: 110, hp: 50, minMap: 1,
    dmg: 55, rate: 0.45, range: 520, color: '#4cc9f0',
    pierce: 99,
    desc: 'Slow, huge damage, pierces. The armor answer.',
  },
  lmg: {
    name: 'LMG', key: 'R', cost: 150, hp: 90, minMap: 1,
    dmg: 7, rate: 4.0, range: 300, color: '#ff9f1c',
    desc: 'Bullet hose. Holds a lane almost alone.',
  },
  flamethrower: {
    name: 'Flamethrower', key: 'T', cost: 180, hp: 70, minMap: 1,
    dmg: 7, rate: 8.0, range: 165, color: '#ff6b35',
    desc: 'Cone of fire. Ignores armor, flushes crawlers.',
  },
  // Map 2 — KOTA RERUNTUHAN: scavenged grenades for the ruined city.
  grenadier: {
    name: 'Grenadier', key: 'Y', cost: 210, hp: 70, minMap: 2,
    dmg: 45, rate: 0.9, range: 300, color: '#fb923c',
    splash: 70, bulletSpeed: 300, arc: true,
    desc: 'Lobs grenades that explode in an area. Clears clusters.',
  },
  // Map 3 — RAWA BERACUN: a salvaged railgun for the swamp horde.
  railgunner: {
    name: 'Railgunner', key: 'U', cost: 240, hp: 55, minMap: 3,
    dmg: 120, rate: 0.35, range: 560, color: '#e879f9',
    pierce: 99, bulletSpeed: 900,
    desc: 'One piercing rail slug through the whole lane. Slow but huge.',
  },
  // Map 4 — KOTA BEKU: ice shots for the frozen city.
  cryogunner: {
    name: 'Cryogunner', key: 'I', cost: 270, hp: 75, minMap: 4,
    dmg: 18, rate: 1.4, range: 280, color: '#67e8f9',
    slow: 2.0, bulletSpeed: 620,
    desc: 'Ice shots chill zombies: 70% slower for 2s. Freezes the horde.',
  },
  // Map 5 — JANTUNG KEGELAPAN: the endgame weapon, big explosive rockets.
  rpg: {
    name: 'RPG', key: 'O', cost: 300, hp: 80, minMap: 5,
    dmg: 220, rate: 0.5, range: 420, color: '#ef4444',
    splash: 90, bulletSpeed: 560,
    desc: 'Big explosive rockets: huge area damage. The endgame weapon.',
  },
};

// Weapons unlocked on a map: the base 5 on map 1, one more per map,
// 9 total on map 5. The deploy bar and the shop both read this.
export function soldiersForMap(map) {
  return Object.entries(SOLDIER_TYPES).filter(([, d]) => (d.minMap || 1) <= map);
}

export const WEAPON_TIER_COST = { 2: 60, 3: 120 };
export const MAX_WEAPON_TIER = 3;

// Damage and fire rate for a weapon at its current tier.
export function weaponStats(type, tier) {
  const def = SOLDIER_TYPES[type];
  const bonus = (tier - 1) * 0.35;
  const rateBonus = (tier - 1) * 0.1;
  return { dmg: def.dmg * (1 + bonus), rate: def.rate * (1 + rateBonus) };
}

export function makeSoldier(type, lane, col, x, y) {
  const def = SOLDIER_TYPES[type];
  return {
    type, lane, col, x, y,
    hp: def.hp, maxHp: def.hp,
    fireCd: 0, moveCd: 0, flash: 0, chillUntil: 0, // chillUntil: frozen shots slow fire rate
    kills: 0,
  };
}

// One soldier, one frame: find the nearest zombie ahead in its lane and
// shoot it. Returns nothing; bullets and flame go through game helpers.
export function updateSoldier(s, game, dt) {
  // Defensive: a soldier at 0 HP never fires again. (Normally it is
  // already removed from the array by damageSoldier/removeBlocker.)
  if (s.hp <= 0) return;
  // Frozen shots chill the soldier: its fire cooldown ticks at half
  // speed while chilled (freezer's frost). Voidwalkers cannot be
  // targeted while phased — bullets pass through them.
  if (s.fireCd > 0) s.fireCd -= dt * ((s.chillUntil || 0) > game.time ? 0.5 : 1);
  if (s.moveCd > 0) s.moveCd -= dt;
  if (s.flash > 0) s.flash -= dt;
  const stats = weaponStats(s.type, game.weaponTiers[s.type] || 1);
  const def = SOLDIER_TYPES[s.type];
  const range = def.range * (game.rangeMult || 1);

  // Nearest zombie in this lane, ahead of the soldier, inside range.
  // The window reaches 40px behind the soldier: a zombie that slipped
  // a step past the line (a fast runner during a redeploy gap, a
  // blinker) can still be shot instead of chewing the barricade
  // forever while the stage never ends.
  let target = null;
  let bestX = Infinity;
  for (const z of game.zombies) {
    if (z.lane !== s.lane || z.dead || z.phased) continue;
    const dx = z.x - s.x;
    if (dx > -40 && dx < range + z.radius && z.x < bestX) {
      bestX = z.x;
      target = z;
    }
  }
  if (!target || s.fireCd > 0) return;
  s.fireCd = 1 / stats.rate;
  s.flash = 0.08;

  if (s.type === 'flamethrower') {
    // Cone burn: every zombie in the lane inside range takes a tick.
    for (const z of game.zombies) {
      if (z.lane !== s.lane || z.dead || z.phased) continue;
      const dx = z.x - s.x;
      if (dx > -40 && dx < range + z.radius) {
        game.damageZombie(z, stats.dmg, false);
        game.addParticles(z.x, z.y, 2, '#ff6b35');
      }
    }
    game.sound.shoot('flamethrower');
    return;
  }

  const pellets = s.type === 'shotgunner' ? 3 : 1;
  const speed = def.bulletSpeed || 620;
  for (let i = 0; i < pellets; i++) {
    const spread = pellets === 1 ? 0 : (i - 1) * 0.09;
    game.addBullet({
      x: s.x + 18, y: s.y - 4 + (pellets === 1 ? 0 : (i - 1) * 4),
      vx: speed, vy: Math.tan(spread) * speed,
      dmg: stats.dmg, pierce: def.pierce || 0,
      // Explosives carry their blast radius and lobbed arc; cryo shots
      // carry their chill. tx/ty is where the shell was aimed, so a
      // grenade or rocket still detonates there if its target dies.
      splash: def.splash || 0, slow: def.slow || 0, arc: !!def.arc,
      fx: s.x + 18, tx: target.x, ty: target.y,
      radius: 4, color: def.color, lane: s.lane, from: s.type,
    });
  }
  game.sound.shoot(s.type);
}
