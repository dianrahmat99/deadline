// maps.js — the 5 maps of DEADLINE, 10 stages each, 50 in all.
// A map is { id, name, theme, first, last, coinMult, bosses }:
// name + theme line shown on the menu and stage list, first/last are its
// stage range, coinMult multiplies every kill bounty on that map (shop
// prices stay the same, so later maps genuinely buy more), bosses are
// the boss stages inside the map. theme holds the render palette for the
// map, so each map reads as a different place while keeping the dark
// night + toxic green + muzzle-flash orange art direction.

export const MAPS = [
  {
    id: 1, name: 'NIGHT FIELD', theme: 'Night field — the first line of defense',
    first: 1, last: 10, coinMult: 1, bosses: [5, 10],
    palette: {
      sky: ['#0a0f1e', '#101a12', '#0b120c'],
      lane: 'rgba(126, 231, 135, 0.045)', laneAlt: 'rgba(0, 0, 0, 0.12)',
      line: 'rgba(126, 231, 135, 0.12)',
    },
  },
  {
    id: 2, name: 'RUINED CITY', theme: 'A ruined city at dusk — stronger zombies',
    first: 11, last: 20, coinMult: 2, bosses: [15, 20],
    palette: {
      sky: ['#1a0e1e', '#2b1610', '#140b0b'],
      lane: 'rgba(255, 159, 28, 0.05)', laneAlt: 'rgba(0, 0, 0, 0.14)',
      line: 'rgba(255, 159, 28, 0.14)',
    },
  },
  {
    id: 3, name: 'POISON SWAMP', theme: 'Poison swamp — the fiercest horde',
    first: 21, last: 30, coinMult: 3, bosses: [25, 30],
    palette: {
      sky: ['#081a16', '#0f241a', '#071009'],
      lane: 'rgba(95, 242, 200, 0.05)', laneAlt: 'rgba(0, 0, 0, 0.14)',
      line: 'rgba(95, 242, 200, 0.14)',
    },
  },
  {
    id: 4, name: 'FROZEN CITY', theme: 'Frozen city — the horde freezes but never dies',
    first: 31, last: 40, coinMult: 4, bosses: [35, 40],
    palette: {
      sky: ['#0a1420', '#122840', '#05080f'],
      lane: 'rgba(150, 200, 255, 0.05)', laneAlt: 'rgba(0, 0, 0, 0.14)',
      line: 'rgba(150, 200, 255, 0.14)',
    },
  },
  {
    id: 5, name: 'HEART OF DARKNESS', theme: 'Heart of darkness — the final horde',
    first: 41, last: 50, coinMult: 5, bosses: [45, 50],
    palette: {
      sky: ['#160a1a', '#260b16', '#0a0508'],
      lane: 'rgba(255, 60, 90, 0.05)', laneAlt: 'rgba(0, 0, 0, 0.14)',
      line: 'rgba(255, 60, 90, 0.14)',
    },
  },
];

export const STAGES_PER_MAP = 10;
export const TOTAL_MAPS = MAPS.length;

// Which map a stage belongs to (1, 2 or 3). Stages past the last one
// still read as map 3, so a stray stage number never breaks the lookup.
export function mapOf(stage) {
  if (stage <= 10) return 1;
  if (stage <= 20) return 2;
  if (stage <= 30) return 3;
  if (stage <= 40) return 4;
  return 5;
}

export function mapDef(stage) {
  return MAPS[mapOf(stage) - 1];
}

// Kill-bounty multiplier on a stage's map: x1, x2, x3.
export function coinMultFor(stage) {
  return mapDef(stage).coinMult;
}

// How many stages of this map are cleared (0-10), from the global
// cleared-stage count.
export function clearedInMap(mapId, clearedStage) {
  const m = MAPS[mapId - 1];
  if (!m) return 0;
  return Math.max(0, Math.min(STAGES_PER_MAP, (clearedStage || 0) - (m.first - 1)));
}

// A map opens when the map before it is finished: map 1 is always open,
// map 2 opens at 10 cleared, map 3 at 20 cleared.
export function mapUnlocked(mapId, clearedStage) {
  if (mapId <= 1) return true;
  return (clearedStage || 0) >= MAPS[mapId - 1].first - 1;
}
