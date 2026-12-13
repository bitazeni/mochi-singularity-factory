/**
 * Test Line Registry — Single source of truth for portal cards and random dispatch.
 * Adding future test lines only requires registering a new entry here.
 */

import { LINE01_META, Line01PressGame } from './line01_press.js';

export const TEST_LINES = [
  {
    ...LINE01_META,
    createGame: (ctx) => new Line01PressGame(ctx),
  },
  {
    id: 'line02',
    code: 'LINE-02',
    name: '遠心分離ストレッチ試験',
    shortDesc: '高速回転ドラムの遠心力に抗い、ちぎれる限界寸前で収縮を維持する耐久プロトコル。',
    tags: ['長押し', '張力制御', '整備中'],
    passThreshold: 10,
    playable: false,
    createGame: null,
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
