/**
 * Test Line Registry — Single source of truth for portal cards and random dispatch.
 * Adding future test lines only requires registering a new entry here.
 */

import { LINE01_META, Line01PressGame } from './line01_press.js?v=3';
import { LINE02_META, Line02CentrifugeGame } from './line02_centrifuge.js?v=3';
import { LINE03_META, Line03BurnerGame } from './line03_burner.js?v=4';

export const TEST_LINES = [
  {
    ...LINE01_META,
    createGame: (ctx) => new Line01PressGame(ctx),
  },
  {
    ...LINE02_META,
    createGame: (ctx) => new Line02CentrifugeGame(ctx),
  },
  {
    ...LINE03_META,
    createGame: (ctx) => new Line03BurnerGame(ctx),
  },
];

export function getLineById(id) {
  return TEST_LINES.find((line) => line.id === id) || null;
}

export function getPlayableLines() {
  return TEST_LINES.filter((line) => line.playable && typeof line.createGame === 'function');
}

export function pickRandomPlayableLine() {
  const playable = getPlayableLines();
  if (playable.length === 0) return null;
  const idx = Math.floor(Math.random() * playable.length);
  return playable[idx];
}
