// render.js — all canvas drawing for DEADLINE. Pure functions over the
// game state: a night battlefield, the base wall, lane grid, barricades,
// soldiers by weapon, zombies by type, bullets, bombs and particles. One
// strong look: near-black ground, toxic green zombies, muzzle-flash orange,
// so the nearest threat is always the brightest thing on screen.

const TAU = Math.PI * 2;

function circle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

export function drawBackground(ctx, w, h, time, theme, baseX) {
  // One sky per map, same dark-night art direction, different palette:
  // map 1 night field, map 2 ruined city at dusk, map 3 toxic swamp.
  // `theme` is the map's palette from maps.js; map 1 is the fallback
  // when none is passed. `baseX` is unused now (the moon it once
  // positioned is gone) and kept only so drawWorld's call stays the same.
  const t = theme || {
    sky: ['#0a0f1e', '#101a12', '#0b120c'],
    lane: 'rgba(126, 231, 135, 0.045)', laneAlt: 'rgba(0, 0, 0, 0.12)',
    line: 'rgba(126, 231, 135, 0.12)',
  };
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, t.sky[0]);
  sky.addColorStop(0.45, t.sky[1]);
  sky.addColorStop(1, t.sky[2]);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  // No moon: the glowing disc was removed — the player asked for the
  // relics alone, no rune in the sky. The field reads clean without it.
  // Stars.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  for (let i = 0; i < 40; i++) {
    const sx = (i * 173) % w;
    const sy = (i * 97) % 90;
    ctx.fillRect(sx, sy, 2, 2);
  }
  // Lane strips, faint, so the five lanes read at a glance.
  for (let i = 0; i < 5; i++) {
    const y = 120 + i * 104;
    ctx.fillStyle = i % 2 === 0 ? t.lane : t.laneAlt;
    ctx.fillRect(0, y - 52, w, 104);
    ctx.strokeStyle = t.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y - 52);
    ctx.lineTo(w, y - 52);
    ctx.stroke();
  }
  // Scorch marks drift slowly with time, barely visible.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
  const off = (time * 4) % 120;
  for (let i = 0; i < 6; i++) circle(ctx, 200 + i * 130 + off * 0.2, 600 - i * 7, 26);
}

function drawBase(ctx, game) {
  // The wall the line holds: sandbags and a wire fence, flashing red as
  // its HP falls.
  const x = game.baseX;
  const hpFrac = Math.max(0, game.baseHp / game.baseMaxHp);
  ctx.fillStyle = hpFrac < 0.3 && Math.floor(game.time * 4) % 2 === 0 ? '#ff3b30' : '#5c4a2e';
  ctx.fillRect(x - 14, 96, 22, 468);
  ctx.fillStyle = '#3d3220';
  for (let row = 0; row < 9; row++) {
    for (let col = 0; col < 2; col++) {
      circle(ctx, x - 3 + col * 0, 110 + row * 50, 7);
    }
  }
  // Barbed wire on top.
  ctx.strokeStyle = '#9aa5b1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let y = 100; y < 560; y += 14) {
    ctx.moveTo(x - 14, y);
    ctx.lineTo(x + 8, y + 7);
  }
  ctx.stroke();
  // HP strip on the wall itself.
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(x - 14, 566, 22, 8);
  ctx.fillStyle = hpFrac > 0.5 ? '#7ee787' : hpFrac > 0.25 ? '#ffb703' : '#ff3b30';
  ctx.fillRect(x - 14, 566, 22 * hpFrac, 8);
}

function drawBarricade(ctx, b) {
  ctx.fillStyle = '#6b4f2a';
  ctx.fillRect(b.x - 10, b.y - 26, 20, 52);
  ctx.fillStyle = '#8a6a3b';
  ctx.fillRect(b.x - 12, b.y - 26, 4, 52);
  ctx.fillRect(b.x + 8, b.y - 26, 4, 52);
  ctx.strokeStyle = '#3d3220';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(b.x - 10, b.y - 14);
  ctx.lineTo(b.x + 10, b.y - 14);
  ctx.moveTo(b.x - 10, b.y + 12);
  ctx.lineTo(b.x + 10, b.y + 12);
  ctx.stroke();
  // HP pips.
  const frac = Math.max(0, b.hp / b.maxHp);
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(b.x - 10, b.y - 32, 20, 4);
  ctx.fillStyle = '#ffb703';
  ctx.fillRect(b.x - 10, b.y - 32, 20 * frac, 4);
}

function drawSoldier(ctx, s, game) {
  const def = game.soldierDef(s.type);
  // Range ring while selected.
  if (game.selectedSoldier === s) {
    ctx.strokeStyle = 'rgba(76, 201, 240, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(s.x, s.y, game.weaponRange(s.type), 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = '#4cc9f0';
    ctx.strokeRect(s.x - 18, s.y - 24, 36, 48);
  }
  // Body: helmet, torso, gun pointing right.
  ctx.fillStyle = '#2b3a2b';
  ctx.fillRect(s.x - 9, s.y - 8, 18, 22);
  ctx.fillStyle = def.color;
  circle(ctx, s.x, s.y - 14, 9); // helmet
  ctx.fillStyle = '#1c261c';
  ctx.fillRect(s.x + 6, s.y - 6, 20, 4); // gun barrel
  // Per-weapon hardware, so the nine soldier types read at a glance.
  if (s.type === 'grenadier') {
    // Stubby launcher + a grenade on the shoulder.
    ctx.fillStyle = '#3d3220';
    ctx.fillRect(s.x + 4, s.y - 10, 22, 7);
    ctx.fillStyle = def.color;
    circle(ctx, s.x - 2, s.y - 18, 4);
  } else if (s.type === 'railgunner') {
    // Twin rails: a long bright barrel with an energy glow at the tip.
    ctx.fillStyle = def.color;
    ctx.fillRect(s.x + 6, s.y - 9, 34, 3);
    ctx.fillRect(s.x + 6, s.y - 2, 34, 3);
    ctx.fillStyle = '#ffffff';
    circle(ctx, s.x + 42, s.y - 5, 3);
  } else if (s.type === 'cryogunner') {
    // Ice tank on the back + a wide frost nozzle.
    ctx.fillStyle = '#0e7490';
    ctx.fillRect(s.x - 12, s.y - 12, 8, 18);
    ctx.fillStyle = def.color;
    ctx.fillRect(s.x + 6, s.y - 8, 22, 8);
    circle(ctx, s.x + 30, s.y - 4, 4);
  } else if (s.type === 'rpg') {
    // Shoulder tube + cone warhead — the biggest gun on the line.
    ctx.fillStyle = '#3f3f46';
    ctx.fillRect(s.x - 2, s.y - 12, 34, 9);
    ctx.fillStyle = def.color;
    ctx.beginPath();
    ctx.moveTo(s.x + 32, s.y - 12);
    ctx.lineTo(s.x + 44, s.y - 7);
    ctx.lineTo(s.x + 32, s.y - 3);
    ctx.fill();
  }
  if (s.flash > 0) {
    ctx.fillStyle = '#ffd23e';
    circle(ctx, s.x + 30, s.y - 4, 7);
  }
  // HP pips.
  const frac = Math.max(0, s.hp / s.maxHp);
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(s.x - 12, s.y - 30, 24, 4);
  ctx.fillStyle = frac > 0.5 ? '#7ee787' : '#ff9f1c';
  ctx.fillRect(s.x - 12, s.y - 30, 24 * frac, 4);
}

function drawZombie(ctx, z, game) {
  const wobble = Math.sin(z.walkPhase) * 2;
  // Phased voidwalkers are ghostly: mostly transparent.
  if (z.phased) ctx.globalAlpha = 0.35;
  // Shadow.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
  ctx.beginPath();
  ctx.ellipse(z.x, z.y + z.radius * 0.85, z.radius * 0.9, 5, 0, 0, TAU);
  ctx.fill();
  // Body: a shambling blob, arms reaching left.
  ctx.fillStyle = z.hitFlash > 0 ? '#ffffff' : z.color;
  circle(ctx, z.x, z.y, z.radius);
  ctx.fillStyle = z.hitFlash > 0 ? '#ffffff' : shade(z.color, -30);
  circle(ctx, z.x - z.radius * 0.55, z.y - z.radius * 0.55, z.radius * 0.62); // head
  // Eyes: two glowing dots, always facing the base.
  ctx.fillStyle = z.boss ? '#ff3b30' : '#eaffea';
  circle(ctx, z.x - z.radius * 0.75, z.y - z.radius * 0.7, 2.4);
  circle(ctx, z.x - z.radius * 0.75, z.y - z.radius * 0.4, 2.4);
  // Arms.
  ctx.strokeStyle = z.hitFlash > 0 ? '#ffffff' : z.color;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(z.x - z.radius * 0.6, z.y - 4 + wobble);
  ctx.lineTo(z.x - z.radius - 12, z.y - 8 + wobble);
  ctx.moveTo(z.x - z.radius * 0.6, z.y + 6 - wobble);
  ctx.lineTo(z.x - z.radius - 12, z.y + 10 - wobble);
  ctx.stroke();
  // Per-type markers, so the player can tell the new types apart at a
  // glance — a small extra shape, always the same per type. Markers are
  // drawn at full alpha even while a voidwalker is phased, so the type
  // stays readable when the body goes ghostly.
  ctx.globalAlpha = 1;
  if (z.type === 'runner') {
    // Speed lines behind.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(z.x + z.radius + 4, z.y - 6);
    ctx.lineTo(z.x + z.radius + 14, z.y - 6);
    ctx.moveTo(z.x + z.radius + 4, z.y + 6);
    ctx.lineTo(z.x + z.radius + 14, z.y + 6);
    ctx.stroke();
  } else if (z.type === 'crawler') {
    // Low slung: two legs on the ground.
    ctx.strokeStyle = shade(z.color, -50);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(z.x - 6, z.y + z.radius - 2);
    ctx.lineTo(z.x - 12, z.y + z.radius + 6);
    ctx.moveTo(z.x + 6, z.y + z.radius - 2);
    ctx.lineTo(z.x + 12, z.y + z.radius + 6);
    ctx.stroke();
  } else if (z.type === 'armored') {
    // Steel plate on the chest.
    ctx.fillStyle = 'rgba(180, 180, 190, 0.85)';
    ctx.fillRect(z.x - z.radius * 0.7, z.y - 6, z.radius * 0.9, 12);
  } else if (z.type === 'spitter' || z.type === 'mortar') {
    // Big glowing mouth.
    ctx.fillStyle = '#c77dff';
    circle(ctx, z.x - z.radius * 0.8, z.y + 2, 4);
  } else if (z.type === 'exploder') {
    // Pulsing fuse on top.
    ctx.fillStyle = '#ff3b30';
    circle(ctx, z.x, z.y - z.radius - 3, 3.5);
  } else if (z.type === 'screamer') {
    // Sound ring around the head.
    ctx.strokeStyle = 'rgba(255, 214, 64, 0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(z.x - z.radius * 0.55, z.y - z.radius * 0.55, z.radius * 0.85, 0, TAU);
    ctx.stroke();
  } else if (z.type === 'tank') {
    // Thick shoulder pads.
    ctx.fillStyle = shade(z.color, -40);
    circle(ctx, z.x + z.radius * 0.3, z.y - z.radius * 0.7, 7);
    circle(ctx, z.x + z.radius * 0.3, z.y + z.radius * 0.7, 7);
  } else if (z.type === 'leaper') {
    // Coiled spring legs.
    ctx.strokeStyle = '#ff8c42';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(z.x - 4, z.y + z.radius - 2);
    ctx.lineTo(z.x - 10, z.y + z.radius + 8);
    ctx.moveTo(z.x + 4, z.y + z.radius - 2);
    ctx.lineTo(z.x + 10, z.y + z.radius + 8);
    ctx.stroke();
  } else if (z.type === 'splitter') {
    // Crack down the middle.
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(z.x, z.y - z.radius * 0.8);
    ctx.lineTo(z.x + 3, z.y);
    ctx.lineTo(z.x - 2, z.y + z.radius * 0.8);
    ctx.stroke();
  } else if (z.type === 'mite') {
    // Tiny, two antennae.
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(z.x - 3, z.y - z.radius * 0.6);
    ctx.lineTo(z.x - 6, z.y - z.radius - 4);
    ctx.moveTo(z.x + 3, z.y - z.radius * 0.6);
    ctx.lineTo(z.x + 6, z.y - z.radius - 4);
    ctx.stroke();
  } else if (z.type === 'juggernaut') {
    // Full plate: big chest plate + helmet ridge.
    ctx.fillStyle = 'rgba(200, 200, 210, 0.9)';
    ctx.fillRect(z.x - z.radius * 0.75, z.y - 8, z.radius * 1.1, 16);
    ctx.fillRect(z.x - z.radius * 0.6, z.y - z.radius - 4, z.radius * 0.8, 5);
  } else if (z.type === 'rager') {
    // Angry brows + red eyes when raging.
    ctx.strokeStyle = z.raging ? '#ff3b30' : 'rgba(0, 0, 0, 0.7)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(z.x - z.radius * 0.9, z.y - z.radius * 0.85);
    ctx.lineTo(z.x - z.radius * 0.5, z.y - z.radius * 0.6);
    ctx.stroke();
    if (z.raging) {
      ctx.fillStyle = '#ff3b30';
      circle(ctx, z.x - z.radius * 0.75, z.y - z.radius * 0.7, 3);
      circle(ctx, z.x - z.radius * 0.75, z.y - z.radius * 0.4, 3);
    }
  } else if (z.type === 'regenerator') {
    // Green cross on the chest.
    ctx.fillStyle = '#4ade80';
    ctx.fillRect(z.x - 2, z.y - 8, 4, 16);
    ctx.fillRect(z.x - 8, z.y - 2, 16, 4);
  } else if (z.type === 'swarmer') {
    // Three small dots trailing behind (the pack).
    ctx.fillStyle = 'rgba(74, 222, 128, 0.7)';
    circle(ctx, z.x + z.radius + 8, z.y - 8, 3);
    circle(ctx, z.x + z.radius + 12, z.y, 3);
    circle(ctx, z.x + z.radius + 8, z.y + 8, 3);
  } else if (z.type === 'bloater') {
    // Swollen belly ring.
    ctx.strokeStyle = 'rgba(132, 204, 22, 0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(z.x, z.y, z.radius * 0.7, 0, TAU);
    ctx.stroke();
  } else if (z.type === 'blinker') {
    // Ghostly afterimage behind.
    ctx.fillStyle = 'rgba(165, 243, 252, 0.35)';
    circle(ctx, z.x + z.radius + 10, z.y, z.radius * 0.7);
    circle(ctx, z.x + z.radius + 20, z.y, z.radius * 0.45);
  } else if (z.type === 'shieldbearer') {
    // Ice shield arc in front (toward the base).
    ctx.strokeStyle = 'rgba(180, 220, 255, 0.95)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(z.x - z.radius * 0.5, z.y, z.radius + 4, Math.PI * 0.55, Math.PI * 1.45);
    ctx.stroke();
  } else if (z.type === 'freezer') {
    // Icicle spikes on top.
    ctx.fillStyle = '#bae6fd';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(z.x + i * 8 - 3, z.y - z.radius - 2);
      ctx.lineTo(z.x + i * 8, z.y - z.radius - 12);
      ctx.lineTo(z.x + i * 8 + 3, z.y - z.radius - 2);
      ctx.fill();
    }
  } else if (z.type === 'voidwalker') {
    // Purple phase ring; brighter while phased.
    ctx.strokeStyle = z.phased ? 'rgba(192, 132, 252, 0.95)' : 'rgba(192, 132, 252, 0.5)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(z.x, z.y, z.radius + 4, 0, TAU);
    ctx.stroke();
  } else if (z.type === 'summoner') {
    // Dark halo ring + skull dot above.
    ctx.strokeStyle = 'rgba(109, 40, 217, 0.9)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(z.x, z.y, z.radius + 4, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = '#e9d5ff';
    circle(ctx, z.x, z.y - z.radius - 6, 3);
  } else if (z.type === 'reaper') {
    // Scythe: a curved blade over the shoulder + hood.
    ctx.strokeStyle = '#e9d5ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(z.x + z.radius * 0.4, z.y - z.radius * 0.5);
    ctx.quadraticCurveTo(z.x + z.radius + 8, z.y - z.radius - 10, z.x + z.radius + 14, z.y - z.radius + 2);
    ctx.stroke();
    ctx.fillStyle = shade(z.color, -30);
    ctx.beginPath();
    ctx.moveTo(z.x - z.radius * 0.9, z.y - z.radius * 0.5);
    ctx.lineTo(z.x - z.radius * 0.3, z.y - z.radius - 10);
    ctx.lineTo(z.x + z.radius * 0.1, z.y - z.radius * 0.5);
    ctx.fill();
  }
  // Boss crown: spikes + a name tag above.
  if (z.boss) {
    ctx.fillStyle = '#ff3b30';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(z.x + i * 12 - 5, z.y - z.radius - 4);
      ctx.lineTo(z.x + i * 12, z.y - z.radius - 16);
      ctx.lineTo(z.x + i * 12 + 5, z.y - z.radius - 4);
      ctx.fill();
    }
  }
  // HP bar for anything hurt, and always for bosses.
  if (z.boss || z.hp < z.maxHp) {
    const w = z.boss ? 64 : 30;
    const frac = Math.max(0, z.hp / z.maxHp);
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(z.x - w / 2, z.y - z.radius - 12, w, 5);
    ctx.fillStyle = z.boss ? '#ff3b30' : '#7ee787';
    ctx.fillRect(z.x - w / 2, z.y - z.radius - 12, w * frac, 5);
  }
  // Ice ring while a slow (freeze skill) is active on this zombie.
  if (game && game.time < z.slowUntil) {
    ctx.strokeStyle = 'rgba(76, 201, 240, 0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(z.x, z.y, z.radius + 5, 0, TAU);
    ctx.stroke();
  }
}

// Darken a #rrggbb colour by `amt` (negative) or lighten it (positive).
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 0xff) + amt));
  const b = Math.max(0, Math.min(255, (n & 0xff) + amt));
  return `rgb(${r},${g},${b})`;
}

export function drawWorld(ctx, game) {
  drawBackground(ctx, 960, 640, game.time, game.mapTheme ? game.mapTheme() : null, game.baseX);
  drawBase(ctx, game);
  for (const b of game.barricades) drawBarricade(ctx, b);
  // Deploy grid: faint cells where soldiers stand.
  ctx.strokeStyle = 'rgba(126, 231, 135, 0.14)';
  ctx.lineWidth = 1;
  for (let lane = 0; lane < 5; lane++) {
    for (let col = 0; col < 5; col++) {
      const x = game.colX(col);
      const y = game.laneY(lane);
      ctx.strokeRect(x - 34, y - 40, 68, 80);
    }
  }
  for (const s of game.soldiers) drawSoldier(ctx, s, game);
  for (const z of game.zombies) drawZombie(ctx, z, game);
  // Molotov fire zones: burning ground, flickering with time.
  for (const zone of game.fireZones) {
    const flicker = 1 + Math.sin(game.time * 13 + zone.x) * 0.06;
    ctx.fillStyle = 'rgba(255, 107, 53, 0.28)';
    ctx.beginPath();
    ctx.arc(zone.x, zone.y, zone.radius * flicker, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 183, 3, 0.35)';
    ctx.beginPath();
    ctx.arc(zone.x, zone.y, zone.radius * 0.55 * flicker, 0, TAU);
    ctx.fill();
  }
  // Bullets: bright tracer dots — rails draw long, rockets trail flame,
  // grenades arc overhead (their height peaks mid-flight).
  for (const b of game.bullets) {
    let by = b.y;
    if (b.arc && b.fx !== undefined && b.tx !== undefined && b.tx > b.fx) {
      const p = Math.max(0, Math.min(1, (b.x - b.fx) / (b.tx - b.fx)));
      by = b.y - Math.sin(p * Math.PI) * 34;
    }
    ctx.fillStyle = b.color;
    ctx.shadowColor = b.color;
    ctx.shadowBlur = 6;
    if (b.from === 'railgunner') {
      ctx.fillRect(b.x - 26, by - 2, 30, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(b.x - 6, by - 1, 8, 2);
    } else if (b.from === 'rpg') {
      circle(ctx, b.x, by, b.radius + 2);
      ctx.fillStyle = '#ffb703';
      ctx.beginPath();
      ctx.moveTo(b.x - 8, by - 4);
      ctx.lineTo(b.x - 20, by);
      ctx.lineTo(b.x - 8, by + 4);
      ctx.fill();
    } else if (b.arc) {
      // Grenade: a dark shell with a hot ring, visibly arcing.
      ctx.fillStyle = '#3d3220';
      circle(ctx, b.x, by, b.radius + 2);
      ctx.strokeStyle = b.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(b.x, by, b.radius + 2, 0, TAU);
      ctx.stroke();
    } else {
      circle(ctx, b.x, by, b.radius + 1);
    }
    ctx.shadowBlur = 0;
  }
  // Enemy acid.
  for (const s of game.enemyShots) {
    ctx.fillStyle = '#c77dff';
    ctx.shadowColor = '#c77dff';
    ctx.shadowBlur = 8;
    circle(ctx, s.x, s.y, 5);
    ctx.shadowBlur = 0;
  }
  // Pending bombs: warning rings where they will land.
  for (const bomb of game.pendingBombs) {
    if (bomb.done) continue;
    ctx.strokeStyle = 'rgba(255, 159, 28, 0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bomb.x, bomb.y, 90 * (1 - Math.max(0, bomb.at - game.time) / 1.5), 0, TAU);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 159, 28, 0.9)';
    ctx.font = 'bold 13px Courier New, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('!', bomb.x, bomb.y + 5);
  }
  // Throwable aim: dashed circle at the cursor while one is armed.
  if (game.selectedThrowable && game.aimDef && game.aimX != null && game.state === 'playing') {
    ctx.strokeStyle = game.aimDef.color;
    ctx.globalAlpha = 0.85;
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(game.aimX, game.aimY, game.aimDef.radius, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    // Crosshair ticks at the aim point.
    ctx.beginPath();
    ctx.moveTo(game.aimX - 10, game.aimY);
    ctx.lineTo(game.aimX + 10, game.aimY);
    ctx.moveTo(game.aimX, game.aimY - 10);
    ctx.lineTo(game.aimX, game.aimY + 10);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // Particles.
  for (const p of game.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
  }
  ctx.globalAlpha = 1;
  // Floating texts.
  ctx.textAlign = 'center';
  for (const t of game.floatTexts) {
    ctx.globalAlpha = Math.max(0, t.life / t.maxLife);
    ctx.font = 'bold 14px Courier New, monospace';
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, t.x, t.y);
  }
  ctx.globalAlpha = 1;
}
