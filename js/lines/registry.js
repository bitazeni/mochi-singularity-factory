/**
 * Test Line Registry — Single source of truth for portal cards and random dispatch.
 * Adding future test lines only requires registering a new entry here.
 */

import { LINE01_META, Line01PressGame } from './line01_press.js?v=3';
import { LINE02_META, Line02CentrifugeGame } from './line02_centrifuge.js?v=3';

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
    id: 'line03',
    code: 'LINE-03',
    name: '超高温バーナー品質検査',
    shortDesc: '無印品質を守るため、焼印レーザーと熱風をかわし真っ白な状態を保つ回避試験。',
    tags: ['回避', '無印死守', '整備中'],
    passThreshold: 15,
    playable: false,
    createGame: null,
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
