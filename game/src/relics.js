// relics.js — the 12-upgrade pool of DEADLINE, drafted between stages.
// A relic is { id, name, glyph, desc, descFor(map), apply(game) }.
// apply() mutates the game's modifiers in place; the combat code in
// soldiers.js and main.js reads them. draftRelics() offers 3 the player
// does not own yet.
//
// SCALING: a relic drafted after clearing stage N is used from stage N+1
// on, so its strength is scaled by the MAP of stage N+1 — draftMap(game)
// = mapOf(stage + 1) at apply time. Map 1 = the base numbers in `desc`;
// every new map makes the relic stronger: percent relics +5 points/map,
// crit +2/map, plating +10 HP/map, rations +1 HP per second/map. Chain
// Rounds, High Explosive and Deep Freeze do NOT scale — their flat
// bonuses (chain +2, +1 bomb, +2s freeze) already grow with the game
// itself (more kills, bigger waves), and growing them would break the
// balance. The draft cards show the SCALED numbers via descFor(map).

import { mapOf } from './maps.js';

// Map of the stage a relic drafted right now will be used from: the
// draft happens after clearing stage N, so the relic fights from N+1.
// The cap 50 is TOTAL_STAGES (defined in main.js — importing it here
// would be a circular import, so the number is written out).
export function draftMap(game) {
  return mapOf(Math.min((game.stage || 1) + 1, 50));
}

export const RELICS = [
  {
    id: 'ap-rounds', name: 'AP Rounds', glyph: '➶',
    desc: '+25% damage for every soldier.',
    descFor(map) { const p = 25 + 5 * (map - 1); return `+${p}% damage for every soldier.`; },
    apply(g) { const p = 25 + 5 * (draftMap(g) - 1); g.dmgMult = (g.dmgMult || 1) * (1 + p / 100); },
  },
  {
    id: 'rapid-trigger', name: 'Rapid Trigger', glyph: '»',
    desc: '+20% fire rate for every soldier.',
    descFor(map) { const p = 20 + 5 * (map - 1); return `+${p}% fire rate for every soldier.`; },
    apply(g) { const p = 20 + 5 * (draftMap(g) - 1); g.rateMult = (g.rateMult || 1) * (1 + p / 100); },
  },
  {
    id: 'long-barrels', name: 'Long Barrels', glyph: '—',
    desc: '+20% range for every soldier.',
    descFor(map) { const p = 20 + 5 * (map - 1); return `+${p}% range for every soldier.`; },
    apply(g) { const p = 20 + 5 * (draftMap(g) - 1); g.rangeMult = (g.rangeMult || 1) * (1 + p / 100); },
  },
  {
    id: 'war-bonds', name: 'War Bonds', glyph: '◉',
    desc: '+30% coins from every kill.',
    descFor(map) { const p = 30 + 5 * (map - 1); return `+${p}% coins from every kill.`; },
    apply(g) { const p = 30 + 5 * (draftMap(g) - 1); g.coinMult = (g.coinMult || 1) * (1 + p / 100); },
  },
  {
    id: 'reinforced-plating', name: 'Reinforced Plating', glyph: '▣',
    desc: 'Base +40 max HP, and repair 40 now.',
    descFor(map) { const hp = 40 + 10 * (map - 1); return `Base +${hp} max HP, and repair ${hp} now.`; },
    apply(g) { const hp = 40 + 10 * (draftMap(g) - 1); g.baseMaxHp += hp; g.baseHp = Math.min(g.baseMaxHp, g.baseHp + hp); },
  },
  {
    id: 'adrenaline', name: 'Adrenaline', glyph: '⚡',
    desc: 'Skills recharge 25% faster.',
    descFor(map) { const p = 25 + 5 * (map - 1); return `Skills recharge ${p}% faster.`; },
    apply(g) { const p = 25 + 5 * (draftMap(g) - 1); g.skillCdMult = (g.skillCdMult || 1) * (1 - p / 100); },
  },
  {
    id: 'chain-rounds', name: 'Chain Rounds', glyph: '×',
    desc: 'Each kill raises the chain by 2 instead of 1.',
    descFor() { return this.desc; },
    apply(g) { g.chainPerKill = 2; },
  },
  {
    id: 'lucky-scope', name: 'Lucky Scope', glyph: '✦',
    desc: '10% crit chance: a hit deals double damage.',
    descFor(map) { const p = 10 + 2 * (map - 1); return `${p}% crit chance: a hit deals double damage.`; },
    apply(g) { const p = 10 + 2 * (draftMap(g) - 1); g.critChance = p / 100; },
  },
  {
    id: 'barbed-wire', name: 'Barbed Wire', glyph: '≈',
    desc: 'The whole horde is slowed 15%, always.',
    descFor(map) { const p = 15 + 5 * (map - 1); return `The whole horde is slowed ${p}%, always.`; },
    apply(g) { const p = 15 + 5 * (draftMap(g) - 1); g.globalSlow = p / 100; },
  },
  {
    id: 'field-rations', name: 'Field Rations', glyph: '✚',
    desc: 'Soldiers heal 5 HP every second.',
    descFor(map) { const hp = 5 + (map - 1); return `Soldiers heal ${hp} HP every second.`; },
    apply(g) { const hp = 5 + (draftMap(g) - 1); g.soldierRegen = hp; },
  },
  {
    id: 'high-explosive', name: 'High Explosive', glyph: '✹',
    desc: 'Airstrike drops +1 bomb.',
    descFor() { return this.desc; },
    apply(g) { g.extraBombs = (g.extraBombs || 0) + 1; },
  },
  {
    id: 'deep-freeze', name: 'Deep Freeze', glyph: '❄',
    desc: 'FREEZE lasts 2 seconds longer.',
    descFor() { return this.desc; },
    apply(g) { g.freezeBonus = (g.freezeBonus || 0) + 2; },
  },
];

// Three distinct relics the player does not own yet, in random order.
export function draftRelics(ownedIds) {
  const pool = RELICS.filter((r) => !ownedIds.includes(r.id));
  const out = [];
  while (out.length < 3 && pool.length > 0) {
    const i = Math.floor(Math.random() * pool.length);
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}

export function applyRelic(game, id) {
  const relic = RELICS.find((r) => r.id === id);
  if (!relic || game.relics.includes(id)) return false;
  relic.apply(game);
  game.relics.push(id);
  return true;
}
