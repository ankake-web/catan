// ============================================================
// src/engine/createState.ts — 初期 GameState 生成（純粋関数）
// ============================================================
//
// main.ts の initGameState とサーバ（LAN対戦）の双方から使う、DOM 非依存の
// 純粋な初期状態生成。プレイヤーの実体（人間/CPU・名前・色）は呼び出し側が
// PlayerSpec で渡し、ここでは盤面生成・手番順決定・初期 state 組み立てだけを行う。

import type {
  GameState, Player, PlayerId, PlayerColor, PlayerType, AiDifficulty,
} from '../types';
import { buildBoardGeometry } from './board';
import { resolvePlayerOrder } from './setup';
import type { PlayerOrderMode } from './setup';
import { getScenario } from './scenarios';
import type { ScenarioId } from './scenarios';
import { buildDevDeck } from './game';
import {
  makeHand, makeCommodities, BANK_INITIAL, BANK_INITIAL_56, COMMODITY_BANK_INITIAL, TB_EVENT_CARDS_36,
  DEV_CARD_COUNTS, DEV_CARD_COUNTS_56,
  TB2_TRADE_TOKEN_TOTAL, TB2_TRADE_TOKEN_START,
} from '../constants';
import { buildProgressDecks } from './citiesKnights';
import { buildTbEventDeck } from './tbEvents';
import { tbTwoNeutralStartVertices } from './tbTwo';

export interface PlayerSpec {
  readonly id: PlayerId;
  readonly name: string;
  readonly color: PlayerColor;
  readonly type: PlayerType;
  readonly aiDifficulty?: AiDifficulty;
}

/**
 * 初期 GameState を生成する純粋関数。
 *
 * @param specs     参加プレイヤー（実体）。ID 固定・手番順とは独立。
 * @param orderMode 手番順の決め方（'random' は毎回シャッフル / 'fixed' は orderSpec 採用）。
 * @param orderSpec orderMode==='fixed' のときの手番順。参加者と不整合なら元順にフォールバック。
 * @param rng       乱数生成器。省略時 Math.random（テスト/サーバで注入可能）。
 * @param scenarioId 盤面シナリオ。既定 'classic'（基本カタン・従来と同一）。
 */
export function createInitialGameState(
  specs: readonly PlayerSpec[],
  orderMode: PlayerOrderMode,
  orderSpec: PlayerId[] | undefined,
  rng: () => number = Math.random,
  scenarioId: ScenarioId = 'classic',
  relief: import('../types').ReliefOptions = {},
): GameState {
  // シナリオ駆動の盤面生成。既定 'classic' は従来と同一（非破壊）。
  const scenario = getScenario(scenarioId);
  const geo = buildBoardGeometry(scenario.coords());
  const { tiles, harbors, edgeTokens, villages, fortressVertices, fleetPath, bonusRegionTiles } = scenario.build(geo, rng);

  // 航海者: 海賊コマは開始時から海ヘクスに置く。公式準拠で「盤の隅＝できるだけ遠い海」へ初期配置し、
  //   開始直後は誰の船にも近づかないようにする（盗賊は砂漠の盤、砂漠なし盤では7まで盤外）。
  //   ※S7 海賊の島々（独自の海賊艦隊）と S8 七不思議（海賊不使用）では通常の海賊コマは置かない。
  // 海賊は「本物の海」にのみ置く。霧セルは type==='sea' だが tile.fog に陸を隠しており、探索で
  // 陸に変わる。霧セルを候補に含めると、公開後に海専用の海賊コマが陸ヘクス上に残り、かつ隅の島の
  // 海岸辺が初手から船封鎖される（!t.fog で除外する）。
  const usesPirate = Object.values(tiles).some(t => t.type === 'sea' && !t.fog)
    && !scenario.rules?.pirateIslands && !scenario.rules?.wonders
    && !scenario.rules?.noShips; // オアシス（基本ゲーム・船なし）は海賊コマを置かない
  const piratePosition = usesPirate
    ? Object.values(tiles)
        .filter(t => t.type === 'sea' && !t.fog)
        .sort((a, b) => {
          const da = a.coord.q * a.coord.q + a.coord.r * a.coord.r;
          const db = b.coord.q * b.coord.q + b.coord.r * b.coord.r;
          return da !== db ? db - da : (a.id < b.id ? -1 : 1); // 最も外周（中央から遠い）海ヘクス（決定論）
        })[0]?.id
    : undefined;

  const ck = scenario.expansion === 'cities_knights';
  // 5〜6人用拡張（30ヘックス盤・バンク24・発展34枚・特別建設フェイズ/城の二重手番）。
  const ext56 = scenario.rules?.extension56 === true;
  const players: GameState['players'] = {};
  const allIds: PlayerId[] = [];

  for (const spec of specs) {
    const base: Player = {
      id: spec.id,
      color: spec.color,
      name: spec.name,
      type: spec.type,
      hand: makeHand(),
      devCards: [],
      remainingRoads: scenario.rules?.startingRoads ?? 15,
      remainingShips: scenario.rules?.noShips ? 0 : 15,
      remainingSettlements: 5,
      // 既定4。都市上限を引き上げるシナリオ（大カタン=8）では駒も同数用意しないと、
      // remainingCities(駒)が先に0になり maxCities まで建てられず「都市8まで」が死にルールになる。
      remainingCities: scenario.rules?.maxCities ?? 4,
      knightsPlayed: 0,
      longestRoadLength: 0,
      hasLongestRoad: false,
      hasLargestArmy: false,
      // 騎士と商人: 商品手札・都市改善レベル・守護者VP・進歩カード（拡張時のみ）。
      ...(ck ? { commodities: makeCommodities(), improvements: { trade: 0, politics: 0, science: 0 }, defenderVP: 0, progressCards: [] } : {}),
    };
    // exactOptionalPropertyTypes 対策: aiDifficulty は値があるときだけ付与。
    players[spec.id] = spec.aiDifficulty != null
      ? { ...base, aiDifficulty: spec.aiDifficulty }
      : base;
    allIds.push(spec.id);
  }

  const playerOrder = resolvePlayerOrder(allIds, orderMode, orderSpec, rng);

  // ---- 交易と蛮族「Catan for Two（2人用）」: 中立プレイヤー2人（残り2色）＋初期開拓地＋trade token ----
  const tb2 = scenario.rules?.catanForTwo === true;
  // 実プレイヤーは厳密に2人（公式 p7）。UI/LAN 側で2人に制限するが、エンジンでも不変条件として守る。
  if (tb2 && specs.length !== 2) {
    throw new Error(`createInitialGameState: Catan for Two requires exactly 2 players (got ${specs.length})`);
  }
  const TB2_COLOR_NAME: Record<PlayerColor, string> = { red: '赤', blue: '青', purple: '紫', orange: '橙', green: '緑', brown: '茶' };
  let tb2NeutralIds: PlayerId[] = [];
  if (tb2) {
    const usedIds = new Set<PlayerId>(allIds);
    const usedColors = new Set(specs.map(s => s.color));
    // 中立は必ず2人（基本4色のうち実プレイヤーが使っていない2色）。5〜6人拡張の色は使わない。
    tb2NeutralIds = (['player1', 'player2', 'player3', 'player4'] as PlayerId[]).filter(id => !usedIds.has(id)).slice(0, 2);
    const freeColors = (['red', 'blue', 'purple', 'orange'] as PlayerColor[]).filter(c => !usedColors.has(c));
    tb2NeutralIds.forEach((nid, i) => {
      const color = freeColors[i] ?? 'purple';
      players[nid] = {
        id: nid,
        name: `中立(${TB2_COLOR_NAME[color]})`,
        color,
        type: 'neutral',
        hand: makeHand(),
        devCards: [],
        remainingRoads: 15,
        remainingShips: 0,   // 中立は道と開拓地のみ（船・都市は持たない・CN3089 p7）
        remainingSettlements: 5,
        remainingCities: 0,
        knightsPlayed: 0,
        longestRoadLength: 0,
        hasLongestRoad: false,
        hasLargestArmy: false,
      };
    });
    // 各中立に開拓地1（道なし）を図示位置へ（p7 図版確定＝盤中心から水平±2ヘックスの2交点）。
    // geo は本ゲーム専用の新規オブジェクトなので直接更新してよい（createHarbors と同じ扱い）。
    const startVerts = tbTwoNeutralStartVertices(geo);
    if (startVerts.length !== 2) {
      throw new Error('createInitialGameState: Catan for Two requires the standard 19-hex board');
    }
    startVerts.forEach((vid, i) => {
      const nid = tb2NeutralIds[i]!;
      geo.vertices[vid] = { ...geo.vertices[vid]!, building: { type: 'settlement', playerId: nid } };
      players[nid] = { ...players[nid]!, remainingSettlements: players[nid]!.remainingSettlements - 1 };
    });
  }

  // S7 海賊の島々: 要塞を手番順でプレイヤーへ割り当てる（各自が自色の要塞を攻略）。
  const fortresses: GameState['fortresses'] | undefined = fortressVertices
    ? Object.fromEntries(
        playerOrder.slice(0, fortressVertices.length)
          .map((pid, i) => [pid, { vertexId: fortressVertices[i]!, raho: 3, captured: false }]),
      )
    : undefined;

  return {
    tiles,
    vertices: geo.vertices,
    edges:    geo.edges,
    harbors,
    tileToVertices: geo.tileToVertices,
    tileToEdges:    geo.tileToEdges,
    players,
    playerOrder,
    // 5〜6人用拡張はバンクが各24枚・発展カードが34枚（基本＋拡張分）。
    bank: { ...(ext56 ? BANK_INITIAL_56 : BANK_INITIAL) },
    // 騎士と商人は発展カードを使わない（進歩カードに置換。本実装では未導入のため空デッキ）。
    devDeck:        ck ? [] : buildDevDeck(rng, ext56 ? DEV_CARD_COUNTS_56 : DEV_CARD_COUNTS),
    devDiscardPile: [],
    phase: 'SETUP_FORWARD',
    turnPhase: 'PRE_ROLL',
    currentPlayerIndex: 0,
    globalTurnNumber: 0,
    setupSubPhase: 'PLACE_SETTLEMENT',
    setupRound: 1,
    lastDiceRoll: null,
    diceRolledThisTurn: false,
    roadBuildingRoadsRemaining: 0,
    devCardPlayedThisTurn: false,
    shipsBuiltThisTurn: [],
    longestRoadHolder: null,
    largestArmyHolder: null,
    ...(scenario.victoryTarget != null ? { victoryTarget: scenario.victoryTarget } : {}),
    scenarioId,
    // 航海者: シナリオ固有ルールを配線（未指定フィールドは GameState 既定にフォールバック）。
    ...(scenario.rules?.newIslandBonusVp != null ? { newIslandBonusVp: scenario.rules.newIslandBonusVp } : {}),
    ...(scenario.rules?.startingSettlements != null ? { startingSettlements: scenario.rules.startingSettlements } : {}),
    ...(scenario.rules?.useLongestRoute != null ? { useLongestRoute: scenario.rules.useLongestRoute } : {}),
    ...(scenario.rules?.useLargestArmy != null ? { useLargestArmy: scenario.rules.useLargestArmy } : {}),
    ...(scenario.rules?.useRobber != null ? { useRobber: scenario.rules.useRobber } : {}),
    ...(scenario.rules?.setupAnywhere != null ? { setupAnywhere: scenario.rules.setupAnywhere } : {}),
    ...(scenario.rules?.numberHexOnly != null ? { numberHexOnly: scenario.rules.numberHexOnly } : {}),
    ...(scenario.rules?.noIslandSettlement != null ? { noIslandSettlement: scenario.rules.noIslandSettlement } : {}),
    ...(scenario.rules?.noShips != null ? { noShips: scenario.rules.noShips } : {}),
    // 交易と蛮族「強き港」: 有効時は Strongest Ports タイル（保持者は初期 null）を配線。
    ...(scenario.rules?.strongestPorts ? { strongestPorts: true, strongestPortsHolder: null } : {}),
    // 交易と蛮族「親切な盗賊」: 有効時は盗賊の移動先制限（公開VP2以下の建物ヘックス禁止）を配線。
    ...(scenario.rules?.friendlyRobber || relief.friendlyRobber === true ? { friendlyRobber: true } : {}),
    ...(relief.droughtAid === true ? { droughtAid: { dryRolls: {}, used: [], pending: [] } } : {}),
    // 交易と蛮族「イベントカード」: 有効時はイベントデッキを作成して配線（赤黄ダイスの置換）。
    ...(scenario.rules?.eventCards
      ? { tbEventCards: true, tbEventDeck: buildTbEventDeck(TB_EVENT_CARDS_36, rng), tbLastEventCard: null }
      : {}),
    // 交易と蛮族「Catan for Two」: 中立2人・trade token（各5・供給10）・生産2回制の状態を配線。
    ...(tb2
      ? {
          tbCatanForTwo: true,
          tbNeutralPlayerIds: tb2NeutralIds,
          tbTradeTokens: Object.fromEntries(allIds.map(id => [id, TB2_TRADE_TOKEN_START])),
          tbTradeTokenBank: TB2_TRADE_TOKEN_TOTAL - TB2_TRADE_TOKEN_START * specs.length,
          tbNeutralPending: null,
          tbRollsDone: 0,
          tbFirstRollTotal: null,
          tbTradeTokenSpentThisTurn: false,
          tbKnightTokenThisTurn: false,
        }
      : {}),
    ...(scenario.rules?.maxCities != null ? { maxCities: scenario.rules.maxCities } : {}),
    ...(scenario.rules?.missingNumberTokens ? { numberTokenSupply: scenario.rules.numberTokenSupply ?? 5 } : {}),
    ...(scenario.rules?.regionBonusVp != null ? { regionBonusVp: scenario.rules.regionBonusVp } : {}),
    ...(bonusRegionTiles != null ? { bonusRegionTiles, regionBonus: [] } : {}),
    ...(edgeTokens != null ? { edgeTokens } : {}),
    ...(villages != null ? { villages, villageConn: {}, cloth: {} } : {}),
    ...(scenario.rules?.wonders ? { wonderOwner: {}, wonderLevel: {} } : {}),
    ...(fortresses ? { fortresses, pirateFleet: { path: fleetPath ?? [], pos: 0 } } : {}),
    ...(piratePosition ? { piratePosition } : {}),
    ...(ck ? { expansion: 'cities_knights' as const, commodityBank: { ...COMMODITY_BANK_INITIAL }, barbarianPosition: 0, barbarianAttacks: 0, metropolis: {}, progressDecks: buildProgressDecks(rng), knightMovedThisTurn: false, knightChasedThisTurn: false } : {}),
    // 5〜6人用拡張: 特別建設フェイズ／「1番の城・2番の城」の二重手番。
    // どちらも公式は5〜6人用のルール。UI は5人未満を選ばせないが、テストや旧セーブから
    // 4人以下で拡張盤に入ることはありうるので、そのときは無効にして普通の手番運びにする。
    ...(scenario.rules?.specialBuildPhase && playerOrder.length >= 5 ? { specialBuildPhase: true } : {}),
    ...(scenario.rules?.ckCastleTurns && playerOrder.length >= 5 ? { ckCastleTurns: true, ckCastle1Index: 0, ckCastleRole: 1 as const } : {}),
    islandBonus: {},
    pendingTrade: null,
    winner: null,
    discardedThisRound: [],
    log: [],
  };
}
