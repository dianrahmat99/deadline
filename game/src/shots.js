// shots.js — everything that flies in DEADLINE: soldier bullets, zombie
// acid, airstrike bombs, particles and floating score text. Pure updates
// over the game state; rendering lives in render.js.

// A splash bullet that hits a zombie detonates on impact: the blast
// hurts every zombie in the radius (phased voidwalkers included —
// area damage is their counter) and ignores armor and shield auras,
// like airstrike bombs.
function explodeBullet(game, b) {
  game.sound.explode();
  game.addParticles(b.x, b.y, 22, '#ff9f1c');
  game.addParticles(b.x, b.y, 10, '#5a5a5a');
  game.addFloatText(b.x, b.y - 28, 'BOOM!', '#ff9f1c');
  for (const z of game.zombies) {
    if (z.dead) continue;
    const dx = z.x - b.x;
    const dy = z.y - b.y;
    if (dx * dx + dy * dy < b.splash * b.splash) game.damageZombie(z, b.dmg, false);
  }
}

// Move bullets, hit zombies, and pay out the kill (coins, score, chain).
export function updateBullets(game, dt) {
  for (const b of game.bullets) {
    b.x += b.vx * dt;
    b.y += (b.vy || 0) * dt;
    if (b.x > 980 || b.y < 0 || b.y > 640) { b.dead = true; continue; }
    // A lobbed explosive detonates when it reaches its aim point, even
    // if the zombie stepped away or died first — the blast still
    // catches the cluster around the landing spot.
    if (b.splash && b.tx !== undefined && b.x >= b.tx) {
      explodeBullet(game, b);
      b.dead = true;
      continue;
    }
    for (const z of game.zombies) {
      // Phased voidwalkers cannot be hit by bullets at all.
      if (z.dead || z.lane !== b.lane || z.phased) continue;
      if (Math.abs(z.x - b.x) < z.radius + b.radius + 2 && Math.abs(z.y - b.y) < 26) {
        // Explosives don't dodge: the blast goes off even if the
        // zombie sidesteps the shell itself.
        if (b.splash) {
          explodeBullet(game, b);
          b.dead = true;
          break;
        }
        if (z.dodge > 0 && Math.random() < z.dodge) {
          game.addFloatText(z.x, z.y - 20, 'DODGED', '#9aa5b1');
          b.dead = true;
          break;
        }
        game.damageZombie(z, b.dmg, true);
        // Cryo shots chill the zombie they hit: 70% slower while the
        // slow lasts (same slowUntil the freeze skill and slow bomb use).
        if (b.slow) {
          z.slowUntil = Math.max(z.slowUntil, game.time + b.slow);
          game.addParticles(b.x, b.y, 4, '#7dd3fc');
        }
        game.addParticles(b.x, b.y, 3, '#c8ffb0');
        if (b.pierce > 0) {
          b.pierce--;
        } else {
          b.dead = true;
        }
        break;
      }
    }
  }
  game.bullets = game.bullets.filter((b) => !b.dead);
}

// Zombie acid flies left and hurts the soldier it touches. A freezer's
// frost shot also chills the soldier: its fire rate halves for 3s.
export function updateEnemyShots(game, dt) {
  for (const s of game.enemyShots) {
    s.x -= s.vx * dt;
    if (s.x < 60) { s.dead = true; continue; }
    for (const sol of game.soldiers) {
      if (sol.lane === s.lane && Math.abs(sol.x - s.x) < 22 && Math.abs(sol.y - s.y) < 24) {
        game.damageSoldier(sol, s.dmg);
        if (s.chill) {
          sol.chillUntil = game.time + 3;
          game.addFloatText(sol.x, sol.y - 26, 'CHILLED!', '#7dd3fc');
        }
        s.dead = true;
        game.addParticles(s.x, s.y, 4, '#c77dff');
        break;
      }
    }
  }
  game.enemyShots = game.enemyShots.filter((s) => !s.dead);
}

// Bombs queued by AIRSTRIKE: land on schedule, hurt everything nearby.
export function updateBombs(game) {
  for (const bomb of game.pendingBombs) {
    if (game.time < bomb.at || bomb.done) continue;
    bomb.done = true;
    game.sound.explode();
    game.addParticles(bomb.x, bomb.y, 22, '#ff9f1c');
    game.addParticles(bomb.x, bomb.y, 10, '#5a5a5a');
    for (const z of game.zombies) {
      if (z.dead) continue;
      const dx = z.x - bomb.x;
      const dy = z.y - bomb.y;
      if (dx * dx + dy * dy < 90 * 90) game.damageZombie(z, 120, false);
    }
  }
  game.pendingBombs = game.pendingBombs.filter((b) => !b.done);
}

export function updateParticles(game, dt) {
  for (const p of game.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 60 * dt;
    p.life -= dt;
  }
  game.particles = game.particles.filter((p) => p.life > 0);
  for (const t of game.floatTexts) {
    t.y -= 26 * dt;
    t.life -= dt;
  }
  game.floatTexts = game.floatTexts.filter((t) => t.life > 0);
}
