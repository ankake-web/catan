// ============================================================
// src/engine/setup.ts — L-03: タイルランダム配置・数字トークン・港配置
// ============================================================

import type {
  AxialCoord, TileType, TileId, Tile,
  HarborType, Harbor, VertexId,
} from '../types';
import { TILE_COUNTS, NUMBER_TOKENS, TILE_COUNTS_56, NUMBER_TOKENS_56 } from '../constants';
import { edgeTileIds, getAllTileCoords, getExt56TileCoords, getTileNeighbors, tileId, type BoardGeometry } from './board';

// ============================================================
// 港スロット定義（位置は固定、種別はシャッフル）
// ============================================================
// 各スロットは（タイル座標, edgeIndex）で表す。
//
// 【重要】フラットトップ六角形では edge i は方向 (6-i)%6 に面する。
//   境界方向 d に面する辺を指定するには edgeIndex = (6-d)%6 を使う。
//   例: 方向2（N）の境界辺 → edgeIndex = (6-2)%6 = 4
//
// 検証済み: 全9スロットが境界辺（隣接タイルが存在しない辺）であること。
const HARBOR_SLOTS: ReadonlyArray<{ readonly coord: AxialCoord; readonly edgeIndex: number }> = [
  { coord: { q:  0, r: -2 }, edgeIndex: 4 }, // 上（dir 2: N, edgeIndex=(6-2)%6=4）
  { coord: { q:  1, r: -2 }, edgeIndex: 5 }, // 右上（dir 1: NE, edgeIndex=(6-1)%6=5）
  { coord: { q:  2, r: -2 }, edgeIndex: 0 }, // 右上角（dir 0: SE, edgeIndex=(6-0)%6=0）
  { coord: { q:  2, r:  0 }, edgeIndex: 0 }, // 右（dir 0: SE, edgeIndex=0）
  { coord: { q:  1, r:  1 }, edgeIndex: 1 }, // 右下（dir 5: S, edgeIndex=(6-5)%6=1）
  { coord: { q:  0, r:  2 }, edgeIndex: 1 }, // 下（dir 5: S, edgeIndex=1）
  { coord: { q: -1, r:  2 }, edgeIndex: 2 }, // 左下（dir 4: SW, edgeIndex=(6-4)%6=2）
  { coord: { q: -2, r:  2 }, edgeIndex: 3 }, // 左下角（dir 3: NW, edgeIndex=(6-3)%6=3）
  { coord: { q: -2, r:  0 }, edgeIndex: 3 }, // 左（dir 3: NW, edgeIndex=3）
] as const;

const HARBOR_TYPE_POOL: HarborType[] = [
  'generic', 'generic', 'generic', 'generic',
  'wood', 'brick', 'wool', 'grain', 'ore',
];

// ---- 5〜6人用拡張（30ヘックス盤）の港11か所 ----
// 拡張の海フレーム4枚により港は 9 → 11 に増える（3:1港+1・羊毛港+1／GP版説明書「②海フレーム（計4枚）」）。
// 全て外周辺で、どの2スロットも頂点を共有しない（＝港同士が隣り合わない＝説明書のフレーム接続条件）。
// tests/ext56.test.ts でこの2条件を検証している。
const HARBOR_SLOTS_56: ReadonlyArray<{ readonly coord: AxialCoord; readonly edgeIndex: number }> = [
  { coord: { q: -3, r:  1 }, edgeIndex: 3 },
  { coord: { q: -3, r:  0 }, edgeIndex: 4 },
  { coord: { q: -1, r: -2 }, edgeIndex: 4 },
  { coord: { q:  0, r: -3 }, edgeIndex: 5 },
  { coord: { q:  2, r: -3 }, edgeIndex: 5 },
  { coord: { q:  3, r: -3 }, edgeIndex: 0 },
  { coord: { q:  3, r: -1 }, edgeIndex: 0 },
  { coord: { q:  2, r:  0 }, edgeIndex: 1 },
  { coord: { q:  0, r:  2 }, edgeIndex: 1 },
  { coord: { q: -1, r:  2 }, edgeIndex: 2 },
  { coord: { q: -3, r:  2 }, edgeIndex: 2 },
] as const;

const HARBOR_TYPE_POOL_56: HarborType[] = [
  'generic', 'generic', 'generic', 'generic', 'generic', // 3:1 は基本4＋拡張1
  'wood', 'brick', 'wool', 'grain', 'ore', 'wool',       // 2:1 は基本5＋拡張の羊毛1
];

/** 盤面生成のパラメータ。省略時は基本カタン（19ヘックス・港9・数字18枚）。 */
export interface BoardSetupOptions {
  coords?: readonly AxialCoord[];
  tileCounts?: Record<TileType, number>;
  numberTokens?: readonly number[];
  harborSlots?: ReadonlyArray<{ readonly coord: AxialCoord; readonly edgeIndex: number }>;
  harborTypes?: readonly HarborType[];
}

/**
 * 5〜6人用拡張の盤面パラメータ（30ヘックス・地形30枚・数字28枚・港11か所）。
 * coords は毎回新しい座標オブジェクトを返す（同一プロセスで複数の対局／LANルームを同時に持つとき、
 * Tile.coord が全対局で共有されないようにする）。
 */
export const EXT56_BOARD_OPTIONS: BoardSetupOptions = {
  get coords() { return getExt56TileCoords(); },
  tileCounts: TILE_COUNTS_56,
  numberTokens: NUMBER_TOKENS_56,
  harborSlots: HARBOR_SLOTS_56,
  harborTypes: HARBOR_TYPE_POOL_56,
};

// ============================================================
// ユーティリティ
// ============================================================

/**
 * シード値から決定論的乱数生成器を返す（mulberry32アルゴリズム）。
 * テスト時に createRng(seed) を渡すことで再現性を確保する。
 */
export function createRng(seed: number): () => number {
  let s = seed | 0;
  return (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fisher-Yates シャッフル。元配列を変更せず新配列を返す。
 * rng 省略時は Math.random を使用。
 */
export function shuffle<T>(arr: readonly T[], rng: () => number = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = a[i] as T;
    a[i] = a[j] as T;
    a[j] = tmp;
  }
  return a;
}

// ============================================================
// プレイヤー手番順の決定
// ============================================================

export type PlayerOrderMode = 'random' | 'fixed';

/**
 * 与えられた spec が base の正しい順列か検証する。
 * - 長さが一致すること
 * - base に存在しない ID を含まないこと
 * - 重複が無いこと
 */
export function isValidOrderSpec<T>(base: readonly T[], spec: readonly T[] | undefined): boolean {
  if (!spec || spec.length !== base.length) return false;
  const baseSet = new Set(base);
  const seen = new Set<T>();
  for (const id of spec) {
    if (!baseSet.has(id)) return false; // 未知ID
    if (seen.has(id)) return false;      // 重複
    seen.add(id);
  }
  return true;
}

/**
 * プレイヤーのターン順（playerOrder）を決定する純粋関数。
 *
 * @param playerIds 参加する全プレイヤーID（人間+CPU の固定識別子。任意順）
 * @param mode      'random' = シャッフル / 'fixed' = spec の指定順を使用
 * @param spec      mode==='fixed' のときの指定順（playerIds の順列）
 * @param rng       シャッフル用乱数（テスト時に注入可能）
 * @returns ターン順に並んだ playerIds の順列（新しい配列）
 *
 * mode==='fixed' で spec が不正（長さ不一致・未知ID・重複）の場合は、
 * playerIds の元順にフォールバックする（エラーにはしない）。
 * mode==='random' は呼ぶたびに rng に応じて再シャッフルする
 * （= 再戦時に再ランダムになる）。
 */
export function resolvePlayerOrder<T>(
  playerIds: readonly T[],
  mode: PlayerOrderMode,
  spec?: readonly T[],
  rng: () => number = Math.random,
): T[] {
  if (mode === 'random') {
    return shuffle(playerIds, rng);
  }
  if (isValidOrderSpec(playerIds, spec)) {
    return [...(spec as readonly T[])];
  }
  return [...playerIds];
}

// ============================================================
// タイル種別配置
// ============================================================

/** タイル種別プール（既定 TILE_COUNTS）を生成してシャッフルする */
function buildTileTypePool(rng: () => number, counts: Record<TileType, number> = TILE_COUNTS): TileType[] {
  const pool: TileType[] = [];
  for (const [type, count] of Object.entries(counts) as [TileType, number][]) {
    for (let i = 0; i < count; i++) pool.push(type);
  }
  return shuffle(pool, rng);
}

/**
 * 各タイルにランダムな種別を割り当てる（既定は基本盤の19枚構成）。
 * 砂漠タイルには hasRobber = true を設定（強盗の初期位置）。
 * counts の合計が coords の数と一致しないと種別が undefined のタイルができるため、ここで検証する。
 */
export function assignTileTypes(
  coords: AxialCoord[],
  rng: () => number = Math.random,
  counts: Record<TileType, number> = TILE_COUNTS,
): Record<TileId, Tile> {
  const types = buildTileTypePool(rng, counts);
  // 多すぎる場合も弾く（超過ぶんが黙って捨てられ、説明書どおりでない地形構成の盤が混ざるため）。
  if (types.length !== coords.length) {
    throw new Error(`地形タイルの枚数が座標数と一致しません: 座標${coords.length}枚 / プール${types.length}枚`);
  }
  const tiles: Record<TileId, Tile> = {};

  coords.forEach((coord, i) => {
    const id = tileId(coord);
    const type = types[i] as TileType;
    tiles[id] = {
      id,
      coord,
      type,
      number:    null,
      hasRobber: type === 'desert',
    };
  });

  return tiles;
}

// ============================================================
// 数字トークン配置
// ============================================================

const isRedNumber = (n: number): boolean => n === 6 || n === 8;

// 同じ種類の地形に弱い数字が集中しないよう、1枚あたりの平均出目確率を比較する。
// 地形枚数の差は残す。隣接する同じ数字は小さく減点し、一斉産出への偏りも抑える。
function numberBalanceScore(land: Tile[], numbers: number[], neighbors: number[][]): number {
  const production = new Map<TileType, { pips: number; count: number }>();
  let repeats = 0;
  land.forEach((tile, i) => {
    const number = numbers[i]!;
    const stat = production.get(tile.type) ?? { pips: 0, count: 0 };
    stat.pips += 6 - Math.abs(7 - number);
    stat.count++;
    production.set(tile.type, stat);
    repeats += neighbors[i]!.filter(j => j < i && numbers[j] === number).length;
  });
  const averages = [...production.values()].map(({ pips, count }) => pips / count);
  return Math.max(...averages) - Math.min(...averages) + 0.12 * repeats;
}

/**
 * 数字トークンを砂漠以外の全タイルに配置する（既定は基本盤の18枚）。
 *
 * 制約: 赤トークン（6 / 8）同士が隣接しない。
 * 候補の中から生産の偏りが小さい配置を採用する。候補が無ければ赤数字を先に配置する。
 *
 * 隣接判定は tiles のキー集合で行うため、19ヘックス盤以外（5〜6人拡張の30ヘックス等）でも
 * 盤の端の6/8隣接を取りこぼさない。
 */
export function placeNumberTokens(
  tiles: Record<TileId, Tile>,
  rng: () => number = Math.random,
  maxAttempts = 500,
  tokenPool: readonly number[] = NUMBER_TOKENS,
): void {
  const land = Object.values(tiles).filter(t => t.type !== 'desert');
  if (land.length !== tokenPool.length) throw new Error('数字チップの枚数が地形に合いません');
  const index = new Map(land.map((tile, i) => [tileId(tile.coord), i]));
  const within = new Set(index.keys());
  const neighbors = land.map(tile => getTileNeighbors(tile.coord, within).map(coord => index.get(tileId(coord))!));
  let best: number[] | undefined;
  let bestScore = Infinity;
  let legalCount = 0;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const tokens = shuffle(tokenPool, rng);
    if (tokens.some((n, i) => isRedNumber(n) && neighbors[i]!.some(j => j < i && isRedNumber(tokens[j]!)))) continue;
    const score = numberBalanceScore(land, tokens, neighbors);
    if (score < bestScore) { best = tokens; bestScore = score; }
    if (++legalCount === 8) break;
  }
  if (!best) {
    // 六角格子を3色に塗り分けると、同色のマスは必ず非隣接。
    // 砂漠を除いた18/28マスの最大グループには赤4/6枚が確実に入る。
    const groups: number[][] = [[], [], []];
    land.forEach(({ coord: { q, r } }, i) => groups[((q - r) % 3 + 3) % 3]!.push(i));
    const red = shuffle(tokenPool.filter(isRedNumber), rng);
    const slots = shuffle(groups, rng).find(group => group.length >= red.length);
    if (!slots) throw new Error('赤数字を隣接させずに配置できません');
    const redSlots = new Set(shuffle(slots, rng).slice(0, red.length));
    const others = shuffle(tokenPool.filter(n => !isRedNumber(n)), rng);
    best = land.map((_, i) => (redSlots.has(i) ? red : others).pop()!);
  }
  land.forEach((tile, i) => { tile.number = best[i]!; });
}

// ============================================================
// 港配置
// ============================================================

/**
 * 外周の固定スロットに港を配置する（種別はランダム）。
 * 港頂点の harborType を更新して交易レート計算（trade_spec.md §3-3）に使用できるようにする。
 */
export function createHarbors(
  geometry: BoardGeometry,
  rng: () => number = Math.random,
  slots: ReadonlyArray<{ readonly coord: AxialCoord; readonly edgeIndex: number }> = HARBOR_SLOTS,
  typePool: readonly HarborType[] = HARBOR_TYPE_POOL,
): Harbor[] {
  if (slots.length !== typePool.length) throw new Error('港の位置数と種類数が一致しません');
  const types = shuffle(typePool, rng);
  const usedVertices = new Set<VertexId>();

  return slots.map((slot, i) => {
    const tid = tileId(slot.coord);
    const edgeId = geometry.tileToEdges[tid]?.[slot.edgeIndex];
    if (edgeId == null) {
      throw new Error(`港スロットの辺が見つかりません: tile=${tid} edgeIndex=${slot.edgeIndex}`);
    }

    const edge = geometry.edges[edgeId];
    if (!edge) {
      throw new Error(`辺オブジェクトが見つかりません: ${edgeId}`);
    }

    const [va, vb] = edge.vertexIds;
    if (edgeTileIds(edge, geometry.vertices).length !== 1 || usedVertices.has(va) || usedVertices.has(vb)) {
      throw new Error(`港は重ならない外周の辺に配置してください: ${edgeId}`);
    }
    usedVertices.add(va);
    usedVertices.add(vb);
    const harborType = types[i]!;

    // 頂点に港種別を記録（交易レート計算に使用）
    const vA = geometry.vertices[va];
    const vB = geometry.vertices[vb];
    if (vA) vA.harborType = harborType;
    if (vB) vB.harborType = harborType;

    return {
      id:        `harbor_${i}`,
      type:      harborType,
      vertexIds: [va, vb] as [VertexId, VertexId],
    };
  });
}

// ============================================================
// メイン: createRandomBoard
// ============================================================

// 隣に同じ資源が多いタイルを強めに減点する。2枚の並びは残るが、大きな塊はできにくくなる。
function terrainClusteringScore(tiles: Record<TileId, Tile>, neighbors: Map<TileId, TileId[]>): number {
  let score = 0;
  for (const tile of Object.values(tiles)) {
    if (tile.type === 'desert') continue;
    const matches = neighbors.get(tile.id)!.filter(id => tiles[id]?.type === tile.type).length;
    score += matches * matches;
  }
  return score;
}

export interface SetupResult {
  tiles:   Record<TileId, Tile>;
  harbors: Harbor[];
}

/**
 * L-03: カタンボードをランダムに初期化する。
 *
 * 処理順:
 *   1. 地形をシャッフルし、資源の大きな固まりが少ない候補を採用
 *   2. 数字トークンを赤隣接制約付きで配置
 *   3. 港種別をシャッフルして固定スロットに配置
 *
 * @param geometry buildBoardGeometry() の結果（港頂点情報を内部で更新する）
 * @param rng 乱数生成器。省略時 Math.random、再現テスト時は createRng(seed) を渡す。
 */
export function createRandomBoard(
  geometry: BoardGeometry,
  rng: () => number = Math.random,
  opts: BoardSetupOptions = {},
): SetupResult {
  const coords = [...(opts.coords ?? getAllTileCoords())];
  const within = new Set(coords.map(tileId));
  const neighbors = new Map(coords.map(coord => [tileId(coord), getTileNeighbors(coord, within).map(tileId)]));
  let tiles = assignTileTypes(coords, rng, opts.tileCounts);
  let bestScore = terrainClusteringScore(tiles, neighbors);
  for (let attempt = 1; attempt < 5; attempt++) {
    const candidate = assignTileTypes(coords, rng, opts.tileCounts);
    const score = terrainClusteringScore(candidate, neighbors);
    if (score < bestScore) { tiles = candidate; bestScore = score; }
  }
  placeNumberTokens(tiles, rng, 500, opts.numberTokens);
  const harbors = createHarbors(geometry, rng, opts.harborSlots, opts.harborTypes);
  return { tiles, harbors };
}
