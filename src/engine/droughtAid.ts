import { RESOURCE_TYPES } from '../constants';
import type { GameState, PlayerId } from '../types';
import { robbableCardCount } from './robber';

export const DROUGHT_ROLLS = 6;
export const DROUGHT_HAND_LIMIT = 2;

// 生産が解決してから判定する。交易・盗み・初期配置は数えず、7は連続回数を進めない。
export function offerDroughtAid(before: GameState, produced: GameState): GameState {
  const aid = before.droughtAid;
  if (!aid) return produced;
  const dryRolls = { ...aid.dryRolls };
  const pendingGoldChoice = { ...produced.pendingGoldChoice };
  const pending: PlayerId[] = [];
  let available = RESOURCE_TYPES.reduce((sum, r) => sum + produced.bank[r], 0)
    - Object.values(pendingGoldChoice).reduce((sum, n) => sum + n, 0);

  // 在庫不足時は手番から時計回り。通常の金タイル産出に必要な枚数を先に確保する。
  const order = [...produced.playerOrder.slice(produced.currentPlayerIndex),
    ...produced.playerOrder.slice(0, produced.currentPlayerIndex)];
  for (const pid of order) {
    if (aid.used.includes(pid)) continue;
    const hand = robbableCardCount(produced, pid);
    const gained = hand > robbableCardCount(before, pid) || (pendingGoldChoice[pid] ?? 0) > 0;
    const streak = gained ? 0 : Math.min(DROUGHT_ROLLS, (dryRolls[pid] ?? 0) + 1);
    dryRolls[pid] = streak;
    if (streak < DROUGHT_ROLLS || hand > DROUGHT_HAND_LIMIT || available <= 0) continue;
    pending.push(pid);
    pendingGoldChoice[pid] = 1;
    available--;
  }
  const next = { ...produced, droughtAid: { ...aid, dryRolls, pending } };
  return pending.length > 0 ? { ...next, turnPhase: 'GOLD', pendingGoldChoice } : next;
}
