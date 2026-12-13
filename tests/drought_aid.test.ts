import { describe, expect, it } from 'vitest';
import { createInitialGameState, type PlayerSpec } from '../src/engine/createState';
import { createRng } from '../src/engine/setup';
import { applyAction } from '../src/engine/game';
import { offerDroughtAid } from '../src/engine/droughtAid';
import { makeHand } from '../src/constants';
import type { GameState } from '../src/types';

const specs: PlayerSpec[] = [
  { id: 'player1', name: 'A', color: 'red', type: 'human' },
  { id: 'player2', name: 'B', color: 'blue', type: 'human' },
];
function ready(withAid = true): GameState {
  return {
    ...createInitialGameState(specs, 'fixed', ['player1', 'player2'], createRng(2), 'classic', { droughtAid: withAid }),
    phase: 'MAIN', turnPhase: 'PRE_ROLL',
  };
}

describe('資源が出ないときの補給', () => {
  it('6回目に各自が資源を1枚選べて、次の6回には再発動しない', () => {
    let s = ready();
    for (let i = 1; i <= 12; i++) {
      s = applyAction(s, { type: 'ROLL_DICE' }, () => 0.4);
      if (i === 6) {
        expect(s.turnPhase).toBe('GOLD');
        expect(s.droughtAid?.pending).toEqual(['player2', 'player1']);
        s = applyAction(s, { type: 'CHOOSE_GOLD', playerId: 'player1', resources: { ore: 1 } });
        s = applyAction(s, { type: 'CHOOSE_GOLD', playerId: 'player2', resources: { wool: 1 } });
        expect(s.players.player1!.hand.ore).toBe(1);
        expect(s.players.player2!.hand.wool).toBe(1);
      }
      expect(s.turnPhase).toBe('TRADE_BUILD');
      s = applyAction(s, { type: 'END_TURN' });
    }
    expect(s.droughtAid?.used).toEqual(['player1', 'player2']);
  });

  it('7は回数を進めず、設定がオフなら記録も選択も発生しない', () => {
    const before = ready();
    const aid = before.droughtAid!;
    const s = { ...before, droughtAid: { ...aid, dryRolls: { player1: 5 } } };
    const dice = [0, 0.99];
    const seven = applyAction(s, { type: 'ROLL_DICE' }, () => dice.shift()!);
    expect(seven.droughtAid?.dryRolls.player1).toBe(5);
    const disabled = applyAction(ready(false), { type: 'ROLL_DICE' }, () => 0.4);
    expect(disabled.droughtAid).toBeUndefined();
  });

  it('産出があれば連続回数をリセットし、既存の資源選択を在庫計算で優先する', () => {
    const before = { ...ready(), droughtAid: { dryRolls: { player1: 5, player2: 5 }, pending: [], used: [] } };
    const after = {
      ...before, turnPhase: 'GOLD' as const, bank: makeHand({ ore: 1 }), pendingGoldChoice: { player1: 1 },
    };
    const result = offerDroughtAid(before, after);
    expect(result.droughtAid?.dryRolls).toEqual({ player1: 0, player2: 6 });
    expect(result.pendingGoldChoice).toEqual({ player1: 1 });
    expect(result.droughtAid?.pending).toEqual([]);
  });
});
