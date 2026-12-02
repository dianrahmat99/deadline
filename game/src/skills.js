// skills.js — the 3 active skills of DEADLINE, on keys 1/2/3 and on the
// HUD buttons (tap works on mobile). Each skill costs 100 coins per use
// and has a cooldown in seconds; relics and the shop can shorten the
// cooldown. useSkill() checks the coins and the cooldown, applies the
// effect through the game, deducts the cost, and starts the timer.

export const SKILLS = [
  {
    id: 'airstrike', name: 'AIRSTRIKE', key: '1', cd: 40, cost: 100,
    desc: '3 bombs on the densest cluster. 120 damage each, radius 90. Costs 100 coins, 40s cooldown.',
  },
  {
    id: 'freeze', name: 'FREEZE', key: '2', cd: 30, cost: 100,
    desc: 'Freeze the whole horde: zombies move 70% slower for 4s. Costs 100 coins, 30s cooldown.',
  },
  {
    id: 'barricade', name: 'BARRICADE', key: '3', cd: 50, cost: 100,
    desc: 'Drop a 350 HP barricade in the busiest lane. Zombies chew it first. Costs 100 coins, 50s cooldown.',
  },
];

export function skillCooldown(game, skill) {
  return skill.cd * (game.skillCdMult || 1);
}

// Fire a skill if it is ready and affordable. Returns true when it went
// off. Costs 100 coins per use: coins are checked first and deducted only
// on a successful fire — a failed airstrike (no target cluster) charges
// nothing and starts no cooldown.
export function useSkill(game, id) {
  const skill = SKILLS.find((s) => s.id === id);
  if (!skill) return false;
  if ((game.skillTimers[id] || 0) > 0) return false;
  if (game.state !== 'playing') return false;
  if (game.coins < (skill.cost || 0)) return false;

  if (id === 'airstrike') {
    // Densest cluster: the zombie with the most neighbours in 120px.
    let best = null;
    let bestCount = -1;
    for (const z of game.zombies) {
      if (z.dead) continue;
      let count = 0;
      for (const o of game.zombies) {
        if (!o.dead && Math.abs(o.x - z.x) < 120 && Math.abs(o.y - z.y) < 110) count++;
      }
      if (count > bestCount) { bestCount = count; best = z; }
    }
    if (!best) return false;
    const bombs = 1 + (game.extraBombs || 0) + 2;
    for (let i = 0; i < bombs; i++) {
      game.pendingBombs.push({
        x: best.x + (Math.random() - 0.5) * 110,
        y: best.y + (Math.random() - 0.5) * 70,
        at: game.time + 0.15 + i * 0.22,
      });
    }
    game.sound.skill();
    game.addFloatText(best.x, best.y - 40, 'AIRSTRIKE INCOMING', '#ff9f1c');
  } else if (id === 'freeze') {
    const dur = 4 + (game.freezeBonus || 0);
    for (const z of game.zombies) {
      if (!z.dead) z.slowUntil = Math.max(z.slowUntil, game.time + dur);
    }
    game.sound.freeze();
    game.addFloatText(480, 120, 'FROZEN!', '#4cc9f0');
  } else if (id === 'barricade') {
    // Busiest lane gets the wall, right in front of the base.
    let bestLane = 0;
    let bestCount = -1;
    for (let lane = 0; lane < 5; lane++) {
      const count = game.zombies.filter((z) => !z.dead && z.lane === lane).length;
      if (count > bestCount) { bestCount = count; bestLane = lane; }
    }
    game.addBarricade(bestLane);
    game.sound.skill();
  }

  game.coins -= skill.cost || 0;
  game.skillTimers[id] = skillCooldown(game, skill);
  game.skillsUsed++;
  return true;
}

export function updateSkills(game, dt) {
  for (const s of SKILLS) {
    if ((game.skillTimers[s.id] || 0) > 0) {
      game.skillTimers[s.id] = Math.max(0, game.skillTimers[s.id] - dt);
    }
  }
}
