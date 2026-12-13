// ============================================================
// 5〜6人用拡張（30ヘックス盤・特別建設フェイズ・都市と騎士の1番/2番の城）
// GP版「カタン スタンダード版 5〜6人用拡張版」説明書に対する検証。
// ============================================================

import { describe, it, expect } from 'vitest';
import { createInitialGameState } from '../src/engine/createState';
import type { PlayerSpec } from '../src/engine/createState';
import { createRng, placeNumberTokens } from '../src/engine/setup';
import { applyAction } from '../src/engine/game';
import { chooseAction } from '../src/engine/ai';
import { getExt56TileCoords, buildBoardGeometry, tileId, getTileNeighbors } from '../src/engine/board';
import { getScenario } from '../src/engine/scenarios';
import { TILE_COUNTS_56, NUMBER_TOKENS_56, BANK_INITIAL_56, DEV_CARD_COUNTS_56, RESOURCE_TYPES } from '../src/constants';
import type { GameState, PlayerId, TileType } from '../src/types';

const IDS: PlayerId[] = ['player1', 'player2', 'player3', 'player4', 'player5', 'player6'];
const COLORS = ['red', 'blue', 'purple', 'orange', 'green', 'brown'] as const;

it('シャッフルの試行上限に達しても、赤数字は隣り合わない', () => {
  const tiles = getScenario('classic_56').build(buildBoardGeometry(getExt56TileCoords()), createRng(32)).tiles;
  placeNumberTokens(tiles, createRng(5), 0, NUMBER_TOKENS_56);
  const within = new Set(Object.keys(tiles));
  const red = (n: number | null): boolean => n === 6 || n === 8;
  for (const tile of Object.values(tiles).filter(t => red(t.number))) {
    expect(getTileNeighbors(tile.coord, within).every(c => !red(tiles[tileId(c)]!.number))).toBe(true);
  }
  expect(Object.values(tiles).flatMap(t => t.number == null ? [] : [t.number]).sort())
    .toEqual([...NUMBER_TOKENS_56].sort());
});

function specs(n: number): PlayerSpec[] {
  return Array.from({ length: n }, (_, i) => ({
    id: IDS[i]!, name: `P${i + 1}`, color: COLORS[i]!,
    type: 'ai' as const, aiDifficulty: 'strong' as const,
  }));
}

function newGame(n: number, scenario: 'classic_56' | 'cities_knights_56', seed = 7): GameState {
  return createInitialGameState(specs(n), 'fixed', IDS.slice(0, n), createRng(seed), scenario);
}

/** 初期配置（SETUP）をAIで走らせて MAIN まで進める。 */
function runSetup(s: GameState, seed = 7): GameState {
  const rng = createRng(seed);
  let guard = 0;
  while ((s.phase === 'SETUP_FORWARD' || s.phase === 'SETUP_BACKWARD') && guard++ < 200) {
    const pid = s.playerOrder[s.currentPlayerIndex]!;
    const a = chooseAction(s, pid, { rng });
    if (!a) break;
    s = applyAction(s, a, rng);
  }
  return s;
}

describe('5〜6人用拡張: 30ヘックス盤', () => {
  it('座標は30タイルで、列ごとの枚数が説明書の 3,4,5,6,5,4,3 と一致する', () => {
    const coords = getExt56TileCoords();
    expect(coords.length).toBe(30);
    const byCol = new Map<number, number>();
    for (const c of coords) byCol.set(c.q, (byCol.get(c.q) ?? 0) + 1);
    const counts = [...byCol.keys()].sort((a, b) => a - b).map(q => byCol.get(q)!);
    // 説明書:「★から縦に6枚 → 左5枚/右5枚 → 左4枚/右4枚 → 左3枚/右3枚」
    expect(counts).toEqual([3, 4, 5, 6, 5, 4, 3]);
  });

  it('隣の列が半マスずれ、全列が中央揃えの正しい六角形になっている（形が崩れたら検知する）', async () => {
    const { axialToPixel } = await import('../src/engine/board');
    const { HEX_SIZE } = await import('../src/constants');
    const coords = getExt56TileCoords();
    // 列(q)ごとに、縦の並び・上端y・中心yを取る。
    const cols = new Map<number, number[]>();
    for (const c of coords) {
      if (!cols.has(c.q)) cols.set(c.q, []);
      cols.get(c.q)!.push(axialToPixel(c).y);
    }
    const qs = [...cols.keys()].sort((a, b) => a - b);
    const info = qs.map(q => {
      const ys = cols.get(q)!.sort((a, b) => a - b);
      // 列内は size*√3 の等間隔（穴が無い＝縦に連続している）
      for (let i = 1; i < ys.length; i++) {
        expect(ys[i]! - ys[i - 1]!).toBeCloseTo(HEX_SIZE * Math.sqrt(3), 5);
      }
      return { q, top: ys[0]!, mid: (ys[0]! + ys[ys.length - 1]!) / 2 };
    });
    // 全列の縦中心が一致＝中央揃え（説明書の「中央の列に左右を噛ませて積む」形）。
    for (const c of info) expect(c.mid).toBeCloseTo(info[0]!.mid, 5);
    // 隣の列は上端が半マス（size*√3/2）ずれる。
    for (let i = 1; i < info.length; i++) {
      expect(Math.abs(info[i]!.top - info[i - 1]!.top)).toBeCloseTo(HEX_SIZE * Math.sqrt(3) / 2, 5);
      expect(axialToPixel({ q: info[i]!.q, r: 0 }).x - axialToPixel({ q: info[i - 1]!.q, r: 0 }).x)
        .toBeCloseTo(HEX_SIZE * 1.5, 5);
    }
  });

  it('地形30枚・数字28枚の構成が説明書どおり（森6/丘5/畑6/牧草6/山5/砂漠2、3-6,8-11×3・2,12×2）', () => {
    const total = Object.values(TILE_COUNTS_56).reduce((a, b) => a + b, 0);
    expect(total).toBe(30);
    expect(TILE_COUNTS_56.forest).toBe(6);
    expect(TILE_COUNTS_56.hill).toBe(5);
    expect(TILE_COUNTS_56.field).toBe(6);
    expect(TILE_COUNTS_56.pasture).toBe(6);
    expect(TILE_COUNTS_56.mountain).toBe(5);
    expect(TILE_COUNTS_56.desert).toBe(2);
    // 数字チップは砂漠2枚を除く28枚。7は無い。
    expect(NUMBER_TOKENS_56.length).toBe(28);
    expect(NUMBER_TOKENS_56.includes(7)).toBe(false);
    const freq = new Map<number, number>();
    for (const n of NUMBER_TOKENS_56) freq.set(n, (freq.get(n) ?? 0) + 1);
    for (const n of [3, 4, 5, 6, 8, 9, 10, 11]) expect(freq.get(n)).toBe(3);
    for (const n of [2, 12]) expect(freq.get(n)).toBe(2);
  });

  it('生成した盤は 地形30・数字28・港11 で、砂漠に数字が無く盗賊は1つだけ', () => {
    for (const seed of [1, 2, 3, 11, 42]) {
      const s = newGame(6, 'classic_56', seed);
      const tiles = Object.values(s.tiles);
      expect(tiles.length).toBe(30);

      const byType = new Map<TileType, number>();
      for (const t of tiles) byType.set(t.type, (byType.get(t.type) ?? 0) + 1);
      for (const [type, n] of Object.entries(TILE_COUNTS_56) as [TileType, number][]) {
        if (n > 0) expect(byType.get(type) ?? 0).toBe(n);
      }

      const numbered = tiles.filter(t => t.number != null);
      expect(numbered.length).toBe(28);
      expect(tiles.filter(t => t.type === 'desert').every(t => t.number == null)).toBe(true);
      // 砂漠は2枚だが盗賊は片方だけ（説明書「盗賊は2つある砂漠のどちらか一方に置きます」）。
      expect(tiles.filter(t => t.hasRobber).length).toBe(1);
      expect(tiles.find(t => t.hasRobber)!.type).toBe('desert');

      expect(s.harbors.length).toBe(11);
    }
  });

  it('盗賊は2つの砂漠のどちらか一方に置かれ、どちら側になるかは固定されない', () => {
    const sides = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const s = newGame(6, 'classic_56', seed);
      const deserts = Object.values(s.tiles).filter(t => t.type === 'desert');
      expect(deserts.length).toBe(2);
      const withRobber = deserts.filter(t => t.hasRobber);
      expect(withRobber.length).toBe(1); // 必ず片方だけ
      // 列挙順の何番目の砂漠に置かれたか（0/1 の両方が出れば固定されていない）
      sides.add(deserts.findIndex(t => t.hasRobber));
    }
    expect(sides).toEqual(new Set([0, 1]));
  });

  it('赤数字(6/8)が隣り合わない — 盤の端（q=±3 / r=-3）も含めて判定される', () => {
    const within = new Set(getExt56TileCoords().map(c => `${c.q},${c.r}`));
    for (const seed of [1, 2, 3, 5, 8, 13, 21, 42, 99, 123]) {
      const s = newGame(6, 'classic_56', seed);
      for (const t of Object.values(s.tiles)) {
        if (t.number !== 6 && t.number !== 8) continue;
        for (const n of getTileNeighbors(t.coord, within)) {
          const nb = s.tiles[tileId(n)];
          expect(nb?.number === 6 || nb?.number === 8).toBe(false);
        }
      }
    }
  });

  it('港11か所は全て外周の辺にあり、どの2つも頂点を共有しない（＝港同士が隣り合わない）', () => {
    const geo = buildBoardGeometry(getScenario('classic_56').coords());
    const s = newGame(6, 'classic_56', 5);
    const used = new Set<string>();
    for (const h of s.harbors) {
      for (const v of h.vertexIds) {
        expect(used.has(v)).toBe(false); // 頂点の共有なし
        used.add(v);
      }
      // 港の辺は外周＝両側の頂点のうち少なくとも1つが「3タイルに接していない」
      const edge = Object.values(geo.edges).find(e =>
        e.vertexIds.includes(h.vertexIds[0]) && e.vertexIds.includes(h.vertexIds[1]));
      expect(edge).toBeDefined();
      const tilesOfEdge = Object.entries(geo.tileToEdges)
        .filter(([, eids]) => eids.includes(edge!.id)).length;
      expect(tilesOfEdge).toBe(1); // 外周辺は隣接タイルが1つだけ
    }
  });

  it('バンクは各24枚・発展カードは34枚（基本＋拡張分）', () => {
    const s = newGame(6, 'classic_56');
    for (const r of RESOURCE_TYPES) expect(s.bank[r]).toBe(BANK_INITIAL_56[r]);
    const expectDeck = Object.values(DEV_CARD_COUNTS_56).reduce((a, b) => a + b, 0);
    expect(expectDeck).toBe(34);
    expect(s.devDeck.length).toBe(34);
    const knights = s.devDeck.filter(c => c.type === 'knight').length;
    expect(knights).toBe(20); // 騎士14＋拡張6
  });

  it('6人で初期配置が完走し、各自 開拓地2・道2 になる', () => {
    const s = runSetup(newGame(6, 'classic_56'));
    expect(s.phase).toBe('MAIN');
    for (const pid of IDS) {
      const setts = Object.values(s.vertices).filter(v => v.building?.playerId === pid).length;
      const roads = Object.values(s.edges).filter(e => e.road?.playerId === pid).length;
      expect(setts).toBe(2);
      expect(roads).toBe(2);
    }
  });
});

describe('5〜6人用拡張: 描画', () => {
  // @vitest-environment jsdom は使えない（このファイルは node 環境）ため、
  // 港バッジの収まりは boardContentScale の値だけで検証する（描画そのものは board_render.test.ts）。
  it('30ヘックス盤でも港バッジぶんの余白を含めて viewBox に収まる縮尺になる', async () => {
    const { boardContentScale, boardBounds } = await import('../src/renderer/board');
    const { HEX_SIZE } = await import('../src/constants');
    // index.html の viewBox="24 21 752 658"
    const VB_W = 752, VB_H = 658;
    for (const sc of ['classic', 'classic_56', 'cities_knights_56'] as const) {
      const s = sc === 'classic'
        ? createInitialGameState(specs(4), 'fixed', IDS.slice(0, 4), createRng(3), 'classic')
        : newGame(6, sc, 3);
      const scale = Math.min(1, boardContentScale(s, VB_W, VB_H, HEX_SIZE));
      const b = boardBounds(s);
      // タッチ端末の港バッジ（辺の中点から27px外・幅84px/高さ30px）まで含めた実寸が viewBox に収まること。
      const padX = 2 * (27 + 84 / 2), padY = 2 * (27 + 30 / 2);
      const w = ((b.maxX - b.minX) + HEX_SIZE * 2 + padX) * scale;
      const h = ((b.maxY - b.minY) + HEX_SIZE * 1.74 + padY) * scale;
      expect(w).toBeLessThanOrEqual(VB_W);
      expect(h).toBeLessThanOrEqual(VB_H);
    }
  });
});

describe('5〜6人用拡張: 特別建設フェイズ', () => {
  function mainState(n = 6): GameState {
    const s = runSetup(newGame(n, 'classic_56'));
    return { ...s, turnPhase: 'TRADE_BUILD', diceRolledThisTurn: true } as GameState;
  }

  it('手番終了で SPECIAL_BUILD に入り、待ち行列は左隣から時計回りの手番外プレイヤー全員', () => {
    const s = mainState();
    const after = applyAction(s, { type: 'END_TURN' }, createRng(1));
    expect(after.turnPhase).toBe('SPECIAL_BUILD');
    expect(after.sbpQueue).toEqual(['player2', 'player3', 'player4', 'player5', 'player6']);
    // 手番はまだ進んでいない（全員の建設が終わってから進む）。
    expect(after.currentPlayerIndex).toBe(s.currentPlayerIndex);
    expect(after.globalTurnNumber).toBe(s.globalTurnNumber);
  });

  it('PASS_SPECIAL_BUILD を全員ぶん行うと次の手番へ進む', () => {
    let s = applyAction(mainState(), { type: 'END_TURN' }, createRng(1));
    for (const pid of ['player2', 'player3', 'player4', 'player5', 'player6'] as PlayerId[]) {
      expect(s.sbpQueue?.[0]).toBe(pid);
      s = applyAction(s, { type: 'PASS_SPECIAL_BUILD', playerId: pid }, createRng(1));
    }
    expect(s.turnPhase).toBe('PRE_ROLL');
    expect(s.currentPlayerIndex).toBe(1); // player2 の手番へ
    expect(s.sbpQueue).toEqual([]);
  });

  it('自分の番でない人はパスできない', () => {
    const s = applyAction(mainState(), { type: 'END_TURN' }, createRng(1));
    expect(() => applyAction(s, { type: 'PASS_SPECIAL_BUILD', playerId: 'player4' }, createRng(1))).toThrow();
  });

  it('特別建設フェイズでは交易できない（銀行・プレイヤー間とも）', () => {
    let s = applyAction(mainState(), { type: 'END_TURN' }, createRng(1));
    // 交易できるだけの資源を player2 に持たせる。
    s = { ...s, players: { ...s.players, player2: { ...s.players.player2!, hand: { wood: 8, brick: 8, wool: 8, grain: 8, ore: 8 } } } };
    expect(() => applyAction(s, { type: 'BANK_TRADE', give: 'wood', receive: 'ore' }, createRng(1))).toThrow();
    expect(() => applyAction(s, {
      type: 'OFFER_TRADE',
      offer: { give: { wood: 1, brick: 0, wool: 0, grain: 0, ore: 0 }, receive: { wood: 0, brick: 0, wool: 0, grain: 0, ore: 1 } },
      targetPlayerIds: ['player1'],
    }, createRng(1))).toThrow();
  });

  it('特別建設フェイズでは待ち行列の先頭が建設・購入できる（手番プレイヤーではない）', () => {
    let s = applyAction(mainState(), { type: 'END_TURN' }, createRng(1));
    const buyer: PlayerId = 'player2';
    s = { ...s, players: { ...s.players, [buyer]: { ...s.players[buyer]!, hand: { wood: 0, brick: 0, wool: 2, grain: 2, ore: 2 } } } };
    const before = s.players[buyer]!.devCards.length;
    const after = applyAction(s, { type: 'BUY_DEV_CARD' }, createRng(1));
    expect(after.players[buyer]!.devCards.length).toBe(before + 1); // 手番プレイヤーではなく player2 が買う
    expect(after.players.player1!.devCards.length).toBe(0);
  });

  it('特別建設フェイズで買った発展カードは、その人の次の手番から使える', () => {
    let s = applyAction(mainState(), { type: 'END_TURN' }, createRng(1));
    const buyer: PlayerId = 'player2';
    s = { ...s, players: { ...s.players, [buyer]: { ...s.players[buyer]!, hand: { wood: 0, brick: 0, wool: 2, grain: 2, ore: 2 } } } };
    const turnAtBuy = s.globalTurnNumber;
    s = applyAction(s, { type: 'BUY_DEV_CARD' }, createRng(1));
    const card = s.players[buyer]!.devCards.at(-1)!;
    expect(card.purchasedOnTurn).toBe(turnAtBuy);
    // 全員パス → player2 の手番。globalTurnNumber が進むので購入ターン < 現在ターン＝使用可。
    for (const pid of ['player2', 'player3', 'player4', 'player5', 'player6'] as PlayerId[]) {
      s = applyAction(s, { type: 'PASS_SPECIAL_BUILD', playerId: pid }, createRng(1));
    }
    expect(s.globalTurnNumber).toBeGreaterThan(card.purchasedOnTurn);
  });

  it('特別建設フェイズで10点に達しても勝利にならない（勝利宣言は自分のターンのみ）', () => {
    let s = applyAction(mainState(), { type: 'END_TURN' }, createRng(1));
    const builder: PlayerId = 'player2';
    // 都市化で10点に届く状況を作る: 勝利点カード9枚分＋都市化。ここでは victoryTarget を1に下げて
    // 「建てた瞬間に目標到達」を再現する（SPECIAL_BUILD 中は勝利判定しないことの検証が目的）。
    s = {
      ...s,
      victoryTarget: 1,
      players: { ...s.players, [builder]: { ...s.players[builder]!, hand: { wood: 0, brick: 0, wool: 2, grain: 2, ore: 2 } } },
    } as GameState;
    const after = applyAction(s, { type: 'BUY_DEV_CARD' }, createRng(1));
    expect(after.phase).not.toBe('GAME_OVER');
    expect(after.winner).toBeNull();
  });

  it('4人以下では特別建設フェイズは有効化されない（従来どおりの手番運び）', () => {
    const s = runSetup(newGame(4, 'classic_56'));
    expect(s.specialBuildPhase).toBeUndefined();
    const after = applyAction({ ...s, turnPhase: 'TRADE_BUILD', diceRolledThisTurn: true } as GameState,
      { type: 'END_TURN' }, createRng(1));
    expect(after.turnPhase).toBe('PRE_ROLL');
  });
});

describe('都市と騎士 5〜6人用: 1番の城 / 2番の城', () => {
  function ckMain(n = 6): GameState {
    const s = runSetup(newGame(n, 'cities_knights_56'));
    return { ...s, turnPhase: 'TRADE_BUILD', diceRolledThisTurn: true } as GameState;
  }

  it('開始時は1番の城＝先頭プレイヤー、2番の城は手番順に3つ隣', () => {
    const s = ckMain();
    expect(s.ckCastleTurns).toBe(true);
    expect(s.ckCastle1Index).toBe(0);
    expect(s.ckCastleRole).toBe(1);
  });

  it('1番の城の手番終了で、ダイスを振らずに2番の城（3つ隣）の手番になる', () => {
    const s = ckMain();
    const after = applyAction(s, { type: 'END_TURN' }, createRng(1));
    expect(after.ckCastleRole).toBe(2);
    // 説明書の図: スタートプレイヤーの次の人から 1./2./3. と数えた3人目＝3つ隣
    //（6人の図では1番の城の真向かいになる）。
    expect(after.currentPlayerIndex).toBe(3);
    expect(after.turnPhase).toBe('TRADE_BUILD');     // ダイスを振らずに交易・建設から
    expect(after.diceRolledThisTurn).toBe(true);     // 出目は1番の城のものを共有
    expect(after.lastDiceRoll).toEqual(s.lastDiceRoll);
  });

  it('2番の城はプレイヤー間交易ができない（ストックとだけ）', () => {
    let s = applyAction(ckMain(), { type: 'END_TURN' }, createRng(1));
    const second = s.playerOrder[s.currentPlayerIndex]!; // 2番の城＝3つ隣
    s = { ...s, players: { ...s.players, [second]: { ...s.players[second]!, hand: { wood: 4, brick: 4, wool: 4, grain: 4, ore: 4 } } } };
    expect(() => applyAction(s, {
      type: 'OFFER_TRADE',
      offer: { give: { wood: 1, brick: 0, wool: 0, grain: 0, ore: 0 }, receive: { wood: 0, brick: 0, wool: 0, grain: 0, ore: 1 } },
      targetPlayerIds: ['player1'],
    }, createRng(1))).toThrow();
    // 銀行交易は可能。
    const banked = applyAction(s, { type: 'BANK_TRADE', give: 'wood', receive: 'ore' }, createRng(1));
    expect(banked.players[second]!.hand.ore).toBeGreaterThan(4);
  });

  it('2番の城の手番終了で両方の城が左隣へ移り、次の1番の城の手番になる', () => {
    let s = applyAction(ckMain(), { type: 'END_TURN' }, createRng(1)); // role 2 へ
    s = applyAction(s, { type: 'END_TURN' }, createRng(1));            // role 2 終了
    expect(s.ckCastleRole).toBe(1);
    expect(s.ckCastle1Index).toBe(1);          // 1番の城が左隣へ
    expect(s.currentPlayerIndex).toBe(1);
    expect(s.turnPhase).toBe('PRE_ROLL');       // 新しい1番の城はダイスから
    expect(s.diceRolledThisTurn).toBe(false);
  });

  it('城の二重手番では特別建設フェイズを使わない（公式は排他）', () => {
    const s = ckMain();
    expect(s.specialBuildPhase).toBeUndefined();
    const after = applyAction(s, { type: 'END_TURN' }, createRng(1));
    expect(after.turnPhase).not.toBe('SPECIAL_BUILD');
  });
});
