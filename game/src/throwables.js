// throwables.js — the 3 throwable consumables of DEADLINE, bought with
// coins in the between-stage shop and thrown by hand in a stage.
// A throwable is { id, name, glyph, key, cost, radius, color, desc }.
// buyThrowable() spends coins and stocks one; throwThrowable() spends one
// from stock and applies the effect at a point on the field;
// updateThrowables() ticks the molotov fire zones. Effects reuse the
// game's own helpers (damageZombie, particles, sounds) and the freeze slow
// (z.slowUntil), so the numbers stay consistent with the skills.

export const THROWABLES = [
  {
    id: 'bomb', name: 'BOMB', glyph: '💣', key: '4', cost: 60, radius: 100, color: '#ff9f1c',
    desc: 'Grenade: 150 area damage at the throw point.',
  },
  {
    id: 'molotov', name: 'MOLOTOV', glyph: '🧪', key: '5', cost: 50, radius: 80, color: '#ff6b35',
    desc: 'Fire zone for 5s: 25 damage per second to zombies inside.',
  },
  {
    id: 'atombomb', name: 'ATOM BOMB', glyph: '☢️', key: '6', cost: 250, radius: 160, color: '#ffe66d',
    desc: 'Atom blast: 250 area damage, huge radius, hits 3 lanes.',
  },
];

export function throwableById(id) {
  return THROWABLES.find((t) => t.id === id) || null;
}

// Buy one with coins. Returns true when the purchase went through.
export function buyThrowable(game, id) {
  const def = throwableById(id);
  if (!def) return false;
  if (game.coins < def.cost) return false;
  game.coins -= def.cost;
  game.throwables[id] = (game.throwables[id] || 0) + 1;
  game.sound.coin();
  return true;
}

// Throw one from stock at a point on the field. Returns true when it went off.
export function throwThrowable(game, id, x, y) {
  const def = throwableById(id);
  if (!def) return false;
  if (game.state !== 'playing') return false;
  if ((game.throwables[id] || 0) <= 0) return false;
  // Clamp into the field, so a tap on the frame edge never wastes a throw.
  x = Math.max(120, Math.min(950, x));
  y = Math.max(100, Math.min(560, y));
  game.throwables[id]--;
  game.throwablesThrown = (game.throwablesThrown || 0) + 1;

  if (id === 'bomb') {
    game.sound.explode();
    game.addParticles(x, y, 26, '#ff9f1c');
    game.addParticles(x, y, 12, '#5a5a5a');
    game.addFloatText(x, y - 30, 'BOOM!', '#ff9f1c');
    for (const z of game.zombies) {
      if (z.dead) continue;
      const dx = z.x - x;
      const dy = z.y - y;
      if (dx * dx + dy * dy < def.radius * def.radius) game.damageZombie(z, 150, false);
    }
  } else if (id === 'molotov') {
    game.sound.shoot('flamethrower');
    game.addParticles(x, y, 18, '#ff6b35');
    game.fireZones.push({ x, y, radius: def.radius, until: game.time + 5, dps: 25, acc: 0 });
    game.addFloatText(x, y - 30, 'FIRE!', '#ff6b35');
  } else if (id === 'atombomb') {
    // Atom blast: a huge flash, far more particles than a plain bomb,
    // and 250 damage across the whole 160 radius — 3 lanes at once.
    game.sound.explode();
    game.addParticles(x, y, 40, '#ffe66d');
    game.addParticles(x, y, 24, '#ff5d00');
    game.addParticles(x, y, 14, '#5a5a5a');
    game.addFloatText(x, y - 30, 'ATOM!', '#ffe66d');
    for (const z of game.zombies) {
      if (z.dead) continue;
      const dx = z.x - x;
      const dy = z.y - y;
      if (dx * dx + dy * dy < def.radius * def.radius) game.damageZombie(z, 250, false);
    }
  }
  return true;
}

// Tick the molotov fire zones: burn zombies inside, then expire.
export function updateThrowables(game, dt) {
  for (const zone of game.fireZones) {
    zone.acc += dt;
    while (zone.acc >= 0.25) {
      zone.acc -= 0.25;
      for (const z of game.zombies) {
        if (z.dead) continue;
        const dx = z.x - zone.x;
        const dy = z.y - zone.y;
        if (dx * dx + dy * dy < zone.radius * zone.radius) {
          game.damageZombie(z, zone.dps * 0.25, false);
        }
      }
    }
    // A couple of embers each frame, so the zone reads as burning.
    if (Math.random() < 0.6) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * zone.radius * 0.8;
      game.addParticles(zone.x + Math.cos(a) * r, zone.y + Math.sin(a) * r, 1, Math.random() < 0.5 ? '#ff6b35' : '#ffb703');
    }
  }
  game.fireZones = game.fireZones.filter((zone) => game.time < zone.until);
}
