// ============================================================
// src/renderer/board.ts — F-01 + F-02: ボードSVGレンダリング
// ============================================================

import type { GameState, Tile, HarborType, Harbor } from '../types';
import { HEX_SIZE } from '../constants';
import { axialToPixel } from '../engine/board';
// 画像参照は中央マニフェスト経由（単一の真実）。
import { ASSETS, houseImg, cityImg, metropolisImg, shipImg, pieceTint, type ColorKey } from '../assets/manifest';

const robberImg = ASSETS.piece.robber;
const pirateImg = ASSETS.piece.pirate;
const merchantImg = ASSETS.piece.merchant;
const shipRed = shipImg('red');
const knightBasicImg = ASSETS.knight.basic;

// 騎士と商人: 強さ(1/2/3)→騎士コマ画像。色はプレイヤー色の土台ディスクで示す。
const KNIGHT_IMG: Record<number, string> = { 1: ASSETS.knight.basic, 2: ASSETS.knight.strong, 3: ASSETS.knight.mighty };

// 地形タイルのイラスト（ヘックスの塗りに使う）。TileType と一致するキーのみ。
const TILE_IMG: Record<string, string> = {
  forest: ASSETS.tile.forest, field: ASSETS.tile.field, pasture: ASSETS.tile.pasture,
  hill: ASSETS.tile.hill, mountain: ASSETS.tile.mountain, desert: ASSETS.tile.desert,
  gold: ASSETS.tile.gold, sea: ASSETS.tile.sea,
};
// 画像参照に失敗したとき用のフォールバック色（style.css の地形色と対応）。
const TERRAIN_FALLBACK: Record<string, string> = {
  forest: '#2d6a2d', field: '#c8a830', pasture: '#6dbf4a', hill: '#b85c2a',
  mountain: '#888888', desert: '#d4b870', sea: '#1f6f8b', gold: '#ffd11a',
};

// プレイヤーID→色キー。建物画像（屋根/上部をプレイヤー色に着色済み）の選択に使う。
// player5/player6 は5〜6人用拡張の追加色（緑・茶）。専用画像が無いので pieceTint で着色する。
const BUILDING_COLOR_KEY: Record<string, string> = {
  player1: 'red', player2: 'blue', player3: 'purple', player4: 'orange',
  player5: 'green', player6: 'brown',
};
// プレイヤーID→HEX色（騎士コマ等）。
const PLAYER_HEX_COLOR: Record<string, string> = {
  player1: '#e03030', player2: '#3060e0', player3: '#a855f7', player4: '#f0a020',
  player5: '#2fa84a', player6: '#8a5a2b',
};
const COLORS: ColorKey[] = ['red', 'blue', 'purple', 'orange', 'green', 'brown'];
const mapByColor = (fn: (c: ColorKey) => string): Record<string, string> =>
  Object.fromEntries(COLORS.map(c => [c, fn(c)]));
const HOUSE_IMG: Record<string, string> = mapByColor(houseImg);
const CITY_IMG: Record<string, string> = mapByColor(cityImg);
const METROPOLIS_IMG: Record<string, string> = mapByColor(metropolisImg);
const SHIP_IMG: Record<string, string> = mapByColor(shipImg);

// ============================================================
// レンダリングオプション（有効配置ハイライト用）
// ============================================================

export interface BoardRenderOptions {
  validVertexIds?: Set<string>;
  validEdgeIds?: Set<string>;
  validTileIds?: Set<string>;
  // 航海者: 船の配置候補（海に面した辺）。
  validShipEdgeIds?: Set<string>;
  // 航海者 S6 カタンの織物: 村タイルID（「村」マーカーを描く）。
  villageTileIds?: Set<string>;
  // 仮置きプレビュー（確定待ち）のターゲット。ゴースト表示する。
  previewVertexId?: string;
  previewEdgeId?: string;
  // 船の仮置きプレビュー（確定待ち）。
  previewShipEdgeId?: string;
  // 航海者: 海賊コマのいる海タイルID（🏴‍☠️ マーカーを描く）。
  piratePosition?: string;
  // 強盗/海賊を「移動先タイルへ先に動かして」から相手選択させる時のプレビュー位置。
  // 指定時は実位置(hasRobber/piratePosition)を無視し、このタイルにコマを描く。
  previewRobberTileId?: string;
  previewPirateTileId?: string;
  // 騎士と商人: 商人コマのいる陸タイルID＋所有者の色（盤面に商人フィギュアを描く）。
  merchantTileId?: string;
  merchantColor?: string;
  // 騎士と商人: 蛮族敗北で格下げ対象の都市頂点（赤い危険ハイライトで「タップで格下げ」を示す）。
  downgradeVertexIds?: Set<string>;
  // 騎士と商人・発明家: 1枚目に選んだタイル（2枚目を待つ＝確定済みとして強調）。
  selectedTileId?: string;
  // 騎士と商人: タッチ確認中に選択した頂点（騎士の起動/昇格対象）を青で明示。
  selectedVertexId?: string;
  // 初心者モード: 初期配置のおすすめ頂点（⭐ を描いて誘導）。
  recommendedVertexIds?: Set<string>;
  // ピンチズーム/パンの永続ビューポート（viewBox座標系）。再描画後も維持される。
  viewport?: BoardViewport;
}

export interface BoardViewport {
  scale: number;
  tx: number;
  ty: number;
}

// 強盗コマをタイル中心から下へずらす量。大きめに下げて、数字チップの数字が
// コマの上に覗くようにする（数字の視認性確保）。
const ROBBER_DY = 31;

// 数字チップの半径（タッチ端末）。viewBox 752 を約360px に縮小するため、
// 実画面で 12px 以上の数字（CSS: .token-number 25px × 縮小率 ≒ 12.6px）が収まる大きさにする。
const TOKEN_R_TOUCH = 24;

// タップ領域の実寸目標（px）。実画面で 44px を確保するため、viewBox の縮小率で割り戻す。
const TAP_TARGET_PX = 44;
// 割り戻した結果が隣の候補まで飲み込まないための上限（HEX_SIZE=60 基準）。
// 誤タップしても仮置きプレビュー＋確認バー（#place-confirm）で取り消せるので、
// 隣接候補と多少重なる大きさまでは許容する。
//   頂点: 半径42（直径84）→ 375px幅で実効 約42px。隣の頂点とは 60 離れているので、
//         重なるのは外周側だけで、狙った点が最前面に来やすい。
//   辺:   線幅60 → 実効 約30px。辺の長さ自体が実画面で約30px しかないため、
//         44px まで太らせると隣の辺を完全に飲み込んでしまう。長さと同じ 60 が実用上の上限。
const VERTEX_HIT_MAX = 42;   // 半径
const EDGE_HIT_MAX   = 60;   // 線幅
const VERTEX_HIT_MIN = 24;   // 半径（従来値＝最低ライン）
const EDGE_HIT_MIN   = 22;   // 線幅（従来値＝最低ライン）

/** 実画面 44px 相当の当たり判定サイズ（盤面ユーザー単位）。unitPx = 1ユーザー単位あたりの実px。 */
function tapUnits(unitPx: number, half: boolean, min: number, max: number): number {
  const want = (half ? TAP_TARGET_PX / 2 : TAP_TARGET_PX) / (unitPx > 0 ? unitPx : 1);
  return Math.max(min, Math.min(max, want));
}

/** 当たり判定のサイズ（頂点=半径 / 辺=線幅）。renderBoard が実測から算出して各描画へ渡す。 */
interface HitSize { vertexR: number; edgeW: number; }
const DEFAULT_HIT: HitSize = { vertexR: VERTEX_HIT_MIN, edgeW: EDGE_HIT_MIN };

// タッチ端末（スマホ等）か。港・数字チップを少し大きくして見やすくする。
function isTouchDevice(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(pointer: coarse)').matches;
}

// ============================================================
// SVGユーティリティ
// ============================================================

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K): SVGElementTagNameMap[K] {
  return document.createElementNS('http://www.w3.org/2000/svg', tag);
}

function setAttrs(el: SVGElement, attrs: Record<string, string | number>): void {
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
}

/** タイルの6頂点ピクセル座標を返す（フラットトップ六角形） */
function hexCorners(cx: number, cy: number, size: number): string {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i;
    const x = cx + size * Math.cos(a);
    const y = cy + size * Math.sin(a);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
}

// ============================================================
// 数字トークンの点（確率ドット）
// ============================================================

// 確率ピップの個数（2,12→1 … 6,8→5）。文字「•」ではなく小円で描く（端末フォント差で潰れない）。
function pipCount(n: number): number {
  const k = 6 - Math.abs(7 - n);
  return n === 7 ? 0 : Math.max(0, Math.min(5, k));
}

// ============================================================
// 港ラベル
// ============================================================

// 港ラベルは「資源アイコン画像＋レート文字」で描く。絵文字は端末によって豆腐(□)になるうえ、
// viewBox 752 を約360px に縮小する都合で実効6px程度まで潰れて読めなかったため。
const HARBOR_RATE: Record<HarborType, string> = {
  generic: '3:1',
  wood:    '2:1',
  brick:   '2:1',
  wool:    '2:1',
  grain:   '2:1',
  ore:     '2:1',
};
// 専門港の資源アイコン（汎用港=3:1 は資源を問わないのでアイコンなし）。
const HARBOR_RES_IMG: Partial<Record<HarborType, string>> = {
  wood:  ASSETS.resource.lumber,
  brick: ASSETS.resource.brick,
  wool:  ASSETS.resource.wool,
  grain: ASSETS.resource.grain,
  ore:   ASSETS.resource.ore,
};

const HARBOR_COLOR: Record<HarborType, string> = {
  generic: '#ffe080',
  wood:    '#6dbf4a',
  brick:   '#e07040',
  wool:    '#b0e070',
  grain:   '#f0c840',
  ore:     '#c0c0c0',
};

// ============================================================
// ボード中心オフセット計算
// ============================================================

// タイル群の中心座標の境界（ピクセル）。中央寄せと自動フィット縮小の両方に使う。
export function boardBounds(state: GameState): { minX: number; maxX: number; minY: number; maxY: number } {
  const coords = Object.values(state.tiles).map(t => axialToPixel(t.coord));
  return {
    minX: Math.min(...coords.map(p => p.x)), maxX: Math.max(...coords.map(p => p.x)),
    minY: Math.min(...coords.map(p => p.y)), maxY: Math.max(...coords.map(p => p.y)),
  };
}

// 港バッジ（タッチ端末）の張り出し量。boardContentScale の余白計算と描画で同じ値を使う。
const HARBOR_BADGE_OFFSET_TOUCH = 27; // 辺の中点から海側へ押し出す距離
const HARBOR_BADGE_H_TOUCH = 30;      // バッジの高さ
// バッジ幅はラベル（「3:1」「2:1」＋資源アイコン）で決まる。実測の最大 77px に少し余裕を持たせる。
const HARBOR_BADGE_W_TOUCH = 84;

// タイル群の中心を、指定した中心座標(centerX, centerY)へ合わせるオフセットを返す。
function boardOffset(state: GameState, centerX: number, centerY: number): { ox: number; oy: number } {
  const b = boardBounds(state);
  return {
    ox: centerX - (b.minX + b.maxX) / 2,
    oy: centerY - (b.minY + b.maxY) / 2,
  };
}

// 盤面コンテンツの実寸（ヘックスの張り出しを含む）。viewBox に収める縮小率の計算に使う。
// 大きい航海者マップで盤面が viewBox(800×700) を超えても自動で縮小して全タイルを表示する。
export function boardContentScale(state: GameState, vbW: number, vbH: number, size: number): number {
  const b = boardBounds(state);
  // 港バッジは辺の中点から海側へ off だけ押し出して描く（renderHarborBadge）ので、
  // その分も収めないと外周の港が viewBox の端で切れる（30ヘックス盤の最下段で顕在化した）。
  // タッチ端末はバッジが大きい（off=27・高さ30）ので、そちらに合わせて余白を取る。
  // バッジは中心が辺の中点から off だけ外に出るので、張り出しは off + バッジの半分。
  // 横はバッジ幅、縦はバッジ高で効く量が違うため別々に見込む。
  const padX = 2 * (HARBOR_BADGE_OFFSET_TOUCH + HARBOR_BADGE_W_TOUCH / 2);
  const padY = 2 * (HARBOR_BADGE_OFFSET_TOUCH + HARBOR_BADGE_H_TOUCH / 2);
  const w = (b.maxX - b.minX) + size * 2 + padX;      // フラットトップ六角の横張り出し ±size
  const h = (b.maxY - b.minY) + size * 1.74 + padY;   // 縦張り出し ±sqrt3/2·size
  // 余白(0.94)を残して収まる倍率。基本盤は >1 になるので（縮小せず）1 を上限にする。
  return Math.min((vbW * 0.94) / w, (vbH * 0.94) / h);
}

// ============================================================
// タイル描画
// ============================================================

function renderTile(
  tile: Tile,
  ox: number,
  oy: number,
  size: number,
  opts?: BoardRenderOptions,
): SVGGElement {
  const g = svgEl('g');
  // data属性でクリック判定用
  g.setAttribute('data-tile-id', tile.id);

  const p = axialToPixel(tile.coord, size);
  const cx = p.x + ox;
  const cy = p.y + oy;

  const isValidRobber = opts?.validTileIds?.has(tile.id) ?? false;
  const isChosen = opts?.selectedTileId === tile.id;

  // 六角形
  const poly = svgEl('polygon');
  poly.setAttribute('points', hexCorners(cx, cy, size - 1));
  poly.classList.add('hex-tile', tile.type);
  // 地形イラストを塗りに使う（霧タイルは隠したままなので適用しない）。
  // インラインstyleで class の色塗りを上書きしつつ、参照失敗時は地形色にフォールバック。
  if (!tile.fog && TILE_IMG[tile.type]) {
    const fallback = TERRAIN_FALLBACK[tile.type] ?? '#888';
    poly.style.fill = `url(#tilepat-${tile.type}) ${fallback}`;
  }
  // 発明家: 1枚目に選んだタイルは確定済みの強調（青）、それ以外の候補は通常の黄ハイライト。
  if (isChosen) poly.classList.add('tile-chosen');
  else if (isValidRobber) poly.classList.add('valid-robber');
  g.appendChild(poly);

  // S6「カタンの織物」: 村タイルに「村」ラベルを表示（航路でつないで織物を得る対象）。
  if (opts?.villageTileIds?.has(tile.id)) {
    const tag = svgEl('text');
    tag.classList.add('village-tag');
    setAttrs(tag, { x: cx, y: cy + size * 0.58, 'text-anchor': 'middle', 'font-size': String(size * 0.26) });
    tag.textContent = '村';
    g.appendChild(tag);
  }

  // S3「霧の島」: 未探検（霧）ヘックスは霧で覆い「?」を表示（type は海だが視覚的に区別）。
  if (tile.fog) {
    poly.classList.add('fog-tile');
    const q = svgEl('text');
    q.classList.add('fog-mark');
    setAttrs(q, { x: cx, y: cy, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': String(size * 0.7) });
    q.textContent = '?';
    g.appendChild(q);
  }

  // 金タイル: 麦(field)と色が紛らわしいので、光沢ゴールド＋発光（CSS）に加えて
  // 下部に「任意資源」ラベルで明示する。絵文字マーカーは環境差で崩れるため使わない。
  if (tile.type === 'gold') {
    const tag = svgEl('text');
    tag.classList.add('gold-tag');
    setAttrs(tag, { x: cx, y: cy + size * 0.6, 'text-anchor': 'middle', 'font-size': String(size * 0.24) });
    tag.textContent = '任意資源';
    g.appendChild(tag);
  }

  // 大カタン: 供給枯渇後、小島へ数字を移すため本島から「抜かれた」タイルは産出しない印（×）を表示。
  if (tile.number == null && tile.numberRemoved && !tile.fog) {
    const mark = svgEl('text');
    mark.classList.add('removed-mark');
    setAttrs(mark, { x: cx, y: cy - 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': String(size * 0.5) });
    mark.textContent = '✕';
    g.appendChild(mark);
  }

  // 大カタン「抜けている数値トークン」: まだ数字が出ていない小島タイルは「?」を表示
  //（産出しない＝到達するまで保留）。pendingNumber を持ち number 未確定のタイルが対象。
  if (tile.number == null && tile.pendingNumber != null && !tile.fog) {
    const circle = svgEl('circle');
    circle.classList.add('token-circle');
    circle.classList.add('token-pending');
    setAttrs(circle, { cx, cy: cy - 2, r: String(isTouchDevice() ? TOKEN_R_TOUCH : 18) });
    g.appendChild(circle);
    const q = svgEl('text');
    q.classList.add('token-number');
    setAttrs(q, { x: cx, y: cy - 2 });
    q.textContent = '?';
    g.appendChild(q);
  }

  // 数字トークン（砂漠以外）。タッチ端末では少し大きく見やすくする。
  if (tile.number != null) {
    const isRed = tile.number === 6 || tile.number === 8;
    const touch = isTouchDevice();
    const RADIUS = touch ? TOKEN_R_TOUCH : 18;
    const dotsY = touch ? 18 : 14;

    const circle = svgEl('circle');
    circle.classList.add('token-circle');
    if (isRed) circle.classList.add('red');   // 6/8 は赤リング（CSS）
    setAttrs(circle, { cx, cy: cy - 2, r: RADIUS });
    g.appendChild(circle);

    const num = svgEl('text');
    num.classList.add('token-number');
    if (isRed) num.classList.add('red');
    setAttrs(num, { x: cx, y: cy - 2 });
    num.textContent = String(tile.number);
    g.appendChild(num);

    // 確率ピップ: 文字「•」ではなく小円を横一列に並べる（色は CSS .token-dots）。
    const dots = svgEl('g');
    dots.classList.add('token-dots');
    if (isRed) dots.classList.add('red');
    const n = pipCount(tile.number);
    const pr = touch ? 1.7 : 1.35;
    const gap = touch ? 4.6 : 3.8;
    const py = cy + dotsY - (touch ? 3 : 2.5);
    for (let i = 0; i < n; i++) {
      const pip = svgEl('circle');
      setAttrs(pip, { cx: cx + (i - (n - 1) / 2) * gap, cy: py, r: pr });
      dots.appendChild(pip);
    }
    g.appendChild(dots);
  }

  // 強盗コマ: フィギュア画像（asset）。数字チップと丸かぶりしないよう下にずらす。
  // プレビュー指定時は実位置でなく移動先タイルにのみ描く（駒移動→相手選択の演出）。
  const showRobberHere = opts?.previewRobberTileId != null
    ? opts.previewRobberTileId === tile.id
    : tile.hasRobber;
  if (showRobberHere) {
    const touch = isTouchDevice();
    const ry = cy + ROBBER_DY;
    const w = size * (touch ? 0.92 : 0.8);          // 小さめ表示（数字チップと被っても数字が上に見えるよう）
    const rg = svgEl('g');
    rg.classList.add('robber');

    // 接地影（フィギュアの足元）。stroke:none を明示（.robber の白フチを継承させない）
    const shadow = svgEl('ellipse');
    setAttrs(shadow, { cx, cy: ry + w * 0.27, rx: w * 0.20, ry: w * 0.055, fill: 'rgba(0,0,0,0.32)', stroke: 'none' });
    rg.appendChild(shadow);

    // 盗賊フィギュア画像（正方形・中央寄せ）。足元が ry より少し下に来るよう配置。
    const img = svgEl('image');
    setAttrs(img, { x: cx - w / 2, y: ry - w * 0.62, width: w, height: w, preserveAspectRatio: 'xMidYMid meet' });
    img.setAttribute('href', robberImg);
    img.setAttributeNS('http://www.w3.org/1999/xlink', 'href', robberImg); // 旧ブラウザ互換
    rg.appendChild(img);

    g.appendChild(rg);
  }

  // 海賊コマ（航海者）: 海タイルに海賊船フィギュア画像。盗賊と排他（海タイルに盗賊は乗らない）。
  // 海タイルは数字がないので強盗ほど下げず、中央寄りに置く。
  const showPirateHere = opts?.previewPirateTileId != null
    ? opts.previewPirateTileId === tile.id
    : opts?.piratePosition === tile.id;
  if (showPirateHere) {
    const touch = isTouchDevice();
    const ry = cy + 18;
    const w = size * (touch ? 1.2 : 1.05);
    const pg = svgEl('g');
    pg.classList.add('pirate');
    const shadow = svgEl('ellipse');
    setAttrs(shadow, { cx, cy: ry + w * 0.27, rx: w * 0.20, ry: w * 0.055, fill: 'rgba(0,0,0,0.32)', stroke: 'none' });
    pg.appendChild(shadow);
    const img = svgEl('image');
    setAttrs(img, { x: cx - w / 2, y: ry - w * 0.62, width: w, height: w, preserveAspectRatio: 'xMidYMid meet' });
    img.setAttribute('href', pirateImg);
    img.setAttributeNS('http://www.w3.org/1999/xlink', 'href', pirateImg);
    pg.appendChild(img);
    g.appendChild(pg);
  }

  // 騎士と商人: 商人コマ（資源タイルに乗る・所有者色のリングで識別）。
  // 数字チップ／強盗と被らないよう、タイル上部寄り（中心より上）に置く。
  if (opts?.merchantTileId === tile.id && merchantImg) {
    const touch = isTouchDevice();
    const my = cy - size * 0.34;
    const w = size * (touch ? 0.78 : 0.66);
    const mg = svgEl('g');
    mg.classList.add('merchant-piece');
    // 所有者色の足元リング（誰の商人か一目で分かるように）。
    const ring = svgEl('ellipse');
    setAttrs(ring, { cx, cy: my + w * 0.30, rx: w * 0.30, ry: w * 0.10,
      fill: 'rgba(0,0,0,0.28)', stroke: opts.merchantColor ?? '#caa14a', 'stroke-width': 2.5 });
    mg.appendChild(ring);
    const img = svgEl('image');
    setAttrs(img, { x: cx - w / 2, y: my - w * 0.62, width: w, height: w, preserveAspectRatio: 'xMidYMid meet' });
    img.setAttribute('href', merchantImg);
    img.setAttributeNS('http://www.w3.org/1999/xlink', 'href', merchantImg);
    mg.appendChild(img);
    g.appendChild(mg);
  }

  return g;
}

// ============================================================
// 港描画
// ============================================================

function renderHarbor(
  harbor: Harbor,
  state: GameState,
  ox: number,
  oy: number,
): SVGGElement {
  const g = svgEl('g');
  const [va, vb] = harbor.vertexIds;
  const vA = state.vertices[va];
  const vB = state.vertices[vb];
  if (!vA || !vB) return g;

  const ax = vA.pixel.x + ox;
  const ay = vA.pixel.y + oy;
  const bx = vB.pixel.x + ox;
  const by = vB.pixel.y + oy;
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;

  const touch = isTouchDevice();

  // ラベル/バッジを「海側」へ少しオフセットして、港辺に敷かれた道(stroke-width 7)との被りを避ける。
  // 港辺が属する沿岸の陸ヘックス（両頂点が共有する陸タイル）の中心→辺中点 が外向き法線（海方向）。
  let lx = mx, ly = my;
  const sharedTileId = vA.adjacentTileIds.find(t => vB.adjacentTileIds.includes(t));
  const sharedTile = sharedTileId != null ? state.tiles[sharedTileId] : undefined;
  if (sharedTile) {
    const c = axialToPixel(sharedTile.coord);
    let dx = mx - (c.x + ox), dy = my - (c.y + oy);
    const len = Math.hypot(dx, dy) || 1;
    const off = touch ? HARBOR_BADGE_OFFSET_TOUCH : 18;
    lx = mx + (dx / len) * off;
    ly = my + (dy / len) * off;
  }

  // 港辺ライン（色付き・細め）。道(stroke 7)と同じ辺に重なるので、敷いた道が見えるよう細くする。
  const line = svgEl('line');
  line.classList.add('harbor-line');
  setAttrs(line, { x1: ax, y1: ay, x2: bx, y2: by,
    stroke: HARBOR_COLOR[harbor.type], 'stroke-width': touch ? 3.5 : 3 });
  g.appendChild(line);

  // 頂点マーカー（港がどの交点に対応しているかを表示）
  for (const [cx, cy] of [[ax, ay], [bx, by]] as [number, number][]) {
    const dot = svgEl('circle');
    dot.classList.add('harbor-dot');
    setAttrs(dot, { cx, cy, r: touch ? 6 : 5, fill: HARBOR_COLOR[harbor.type], opacity: 0.8 });
    g.appendChild(dot);
  }

  // バッジ中心(lx,ly)と辺中点(mx,my)を細い線で結び、どの港辺のレートかを示す（オフセットで離れても対応が分かる）。
  const lead = svgEl('line');
  setAttrs(lead, { x1: mx, y1: my, x2: lx, y2: ly,
    stroke: HARBOR_COLOR[harbor.type], 'stroke-width': 1.5, opacity: 0.7 });
  g.appendChild(lead);

  // 背景バッジ（タッチ端末では大きめに：中心(lx,ly)基準なので拡大しても中央のまま）。
  // 資源アイコン＋「2:1」を横並びで収める幅を確保する（文字は CSS の .harbor-label で拡大）。
  // バッジは羊皮紙色の札（fill #f5e8c0）＋港色の縁取り。3:1 は錨アイコン、2:1 は資源アイコンを左に置く。
  const resImg = HARBOR_RES_IMG[harbor.type];
  const icoW = touch ? 22 : 16;        // 資源/錨アイコンの一辺
  const gap = touch ? 3 : 2;           // アイコンと文字の間隔
  const textW = touch ? 40 : 27;       // 「2:1」の概算幅（フォント拡大ぶんを見込む）
  const padX = touch ? 6 : 5;
  const badgeW = padX * 2 + textW + icoW + gap;
  const badgeH = touch ? HARBOR_BADGE_H_TOUCH : 22;
  const bg = svgEl('rect');
  bg.classList.add('harbor-badge');
  setAttrs(bg, { x: lx - badgeW / 2, y: ly - badgeH / 2, width: badgeW, height: badgeH,
    rx: 6, fill: '#f5e8c0', stroke: HARBOR_COLOR[harbor.type], 'stroke-width': 1.6 });
  g.appendChild(bg);

  // 左端のアイコン: 専門港は資源画像、汎用港(3:1)は小さなSVGの錨。
  const icoX = lx - badgeW / 2 + padX;
  if (resImg) {
    const ico = svgEl('image');
    setAttrs(ico, { x: icoX, y: ly - icoW / 2, width: icoW, height: icoW,
      preserveAspectRatio: 'xMidYMid meet' });
    ico.setAttribute('href', resImg);
    ico.setAttributeNS('http://www.w3.org/1999/xlink', 'href', resImg); // 旧ブラウザ互換
    ico.classList.add('harbor-res-ic');
    g.appendChild(ico);
  } else {
    g.appendChild(drawAnchor(icoX, ly - icoW / 2, icoW));
  }

  // レート文字（2:1 / 3:1）。アイコンぶんだけ右へ寄せた中央に置く（墨色・数字トークンと同書体=CSS）。
  const tx = icoX + icoW + gap + textW / 2;
  const label = svgEl('text');
  label.classList.add('harbor-label');
  setAttrs(label, { x: tx, y: ly,
    fill: '#2a1a00',
    'text-anchor': 'middle', 'dominant-baseline': 'central' });
  label.textContent = HARBOR_RATE[harbor.type];
  g.appendChild(label);

  return g;
}

// 汎用港(3:1)の錨アイコン（16×16 基準のパスを一辺 size に拡縮）。画像素材が無いので線画で描く。
function drawAnchor(x: number, y: number, size: number): SVGGElement {
  const g = svgEl('g');
  g.classList.add('harbor-anchor');
  const s = size / 16;
  g.setAttribute('transform', `translate(${x},${y}) scale(${s})`);
  const path = svgEl('path');
  setAttrs(path, {
    d: 'M8 2.3a1.6 1.6 0 1 0 0.01 0 M8 5.5v8.8 M4.4 7.8h7.2 M2.6 10.2c.5 2.9 2.7 4.5 5.4 4.5s4.9-1.6 5.4-4.5 '
      + 'M2.6 10.2l-1.2 1.2 M2.6 10.2l1.6.7 M13.4 10.2l1.2 1.2 M13.4 10.2l-1.6.7',
    fill: 'none', stroke: '#2a1a00', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  });
  g.appendChild(path);
  return g;
}

// ============================================================
// 辺描画
// ============================================================

function renderEdges(
  state: GameState,
  ox: number,
  oy: number,
  opts?: BoardRenderOptions,
  hit: HitSize = DEFAULT_HIT,
): SVGGElement {
  const g = svgEl('g');
  // 道のプレビュー中は、選択した道だけが目立つよう他候補を暗くする目印クラス。
  if (opts?.previewEdgeId || opts?.previewShipEdgeId) g.classList.add('edges-previewing');
  // 道・船の色。PLAYER_HEX_COLOR と同じ正準パレット（5〜6人用拡張の緑・茶を含む）。
  const roadColor: Record<string, string> = PLAYER_HEX_COLOR;

  for (const edge of Object.values(state.edges)) {
    const [va, vb] = edge.vertexIds;
    const vA = state.vertices[va];
    const vB = state.vertices[vb];
    if (!vA || !vB) continue;

    const x1 = vA.pixel.x + ox, y1 = vA.pixel.y + oy;
    const x2 = vB.pixel.x + ox, y2 = vB.pixel.y + oy;
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;

    // 船コマ: プレイヤー色に着色した帆船フィギュア画像を辺の中点に描く。
    const drawBoat = (colorKey: string): void => {
      const w = HEX_SIZE * 0.66;
      const img = svgEl('image');
      setAttrs(img, { x: mx - w / 2, y: my - w * 0.6, width: w, height: w, preserveAspectRatio: 'xMidYMid meet' });
      const href = SHIP_IMG[colorKey] ?? shipRed;
      img.setAttribute('href', href);
      img.setAttributeNS('http://www.w3.org/1999/xlink', 'href', href);
      img.classList.add('ship-glyph');
      // 5〜6人用拡張の追加色（緑・茶）は専用画像が無いので色相回転で着色する。
      const boatTint = pieceTint(colorKey as ColorKey);
      if (boatTint) img.style.filter = boatTint;
      g.appendChild(img);
    };

    if (edge.road) {
      // 縁取り（濃色の太い線を下に敷く）。当たり判定は持たせず、見た目だけ（クリックは従来どおり本体の線へ）。
      const casing = svgEl('line');
      casing.classList.add('road-line-casing');
      setAttrs(casing, {
        x1, y1, x2, y2,
        stroke: 'rgba(22,14,6,0.88)',
        'stroke-width': 9,
        'stroke-linecap': 'round',
      });
      if (edge.road.damaged) {
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        casing.setAttribute('transform', `rotate(38 ${mx} ${my})`);
        casing.classList.add('road-damaged');
      }
      g.appendChild(casing);
      const line = svgEl('line');
      line.classList.add('road-line-built');
      // 設置アニメ(C-4)で対象を引けるよう id を付ける（敷設済みは配置対象にならないので無害）。
      line.setAttribute('data-road-edge-id', edge.id);
      setAttrs(line, {
        x1, y1, x2, y2,
        stroke: roadColor[edge.road.playerId] ?? '#aaa',
        'stroke-width': 7,
        'stroke-linecap': 'round',
      });
      // 交易と蛮族イベント「地震」: 損傷した道は中点まわりに回転させて「横倒し」を表現＋破線。
      if (edge.road.damaged) {
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        line.setAttribute('transform', `rotate(38 ${mx} ${my})`);
        line.classList.add('road-damaged');
      }
      // 敷設済みの道が validEdgeIds に入る場面（T&B地震の損傷選択/修理、C&K外交官の道撤去）は
      // 光らせて「タップ対象」であることを示す（従来の外交官は無表示だったため改善を兼ねる）。
      if (opts?.validEdgeIds?.has(edge.id)) line.classList.add('road-selectable');
      g.appendChild(line);
    } else if (edge.ship) {
      // 船: 破線＋ボート。道と視覚的に区別する。
      const line = svgEl('line');
      line.classList.add('ship-line-built');
      line.setAttribute('data-ship-built-id', edge.id);
      setAttrs(line, {
        x1, y1, x2, y2,
        stroke: roadColor[edge.ship.playerId] ?? '#aaa',
        'stroke-width': 6, 'stroke-linecap': 'round', 'stroke-dasharray': '9 6',
      });
      g.appendChild(line);
      drawBoat(BUILDING_COLOR_KEY[edge.ship.playerId] ?? 'red');
    } else {
      const isValid = opts?.validEdgeIds?.has(edge.id) ?? false;
      const isValidShip = opts?.validShipEdgeIds?.has(edge.id) ?? false;
      const line = svgEl('line');
      line.classList.add('edge-line');
      if (isValid) line.classList.add('valid');
      if (isValidShip) line.classList.add('ship-valid');
      line.setAttribute('data-edge-id', edge.id);
      setAttrs(line, { x1, y1, x2, y2 });
      g.appendChild(line);
      // 道の仮置きプレビュー（白ケーシング＋手番色の芯）。
      if (opts?.previewEdgeId === edge.id) {
        const curPid = state.playerOrder[state.currentPlayerIndex];
        const casing = svgEl('line');
        casing.classList.add('edge-preview-casing');
        setAttrs(casing, { x1, y1, x2, y2 });
        g.appendChild(casing);
        const ghost = svgEl('line');
        ghost.classList.add('edge-preview');
        ghost.setAttribute('stroke', (curPid && roadColor[curPid]) || '#ffffff');
        setAttrs(ghost, { x1, y1, x2, y2 });
        g.appendChild(ghost);
      }
      // 船の仮置きプレビュー（破線ゴースト＋ボート）。
      if (opts?.previewShipEdgeId === edge.id) {
        const curPid = state.playerOrder[state.currentPlayerIndex];
        const casing = svgEl('line');
        casing.classList.add('edge-preview-casing');
        setAttrs(casing, { x1, y1, x2, y2 });
        g.appendChild(casing);
        const ghost = svgEl('line');
        ghost.classList.add('ship-preview');
        ghost.setAttribute('stroke', (curPid && roadColor[curPid]) || '#ffffff');
        setAttrs(ghost, { x1, y1, x2, y2 });
        g.appendChild(ghost);
        drawBoat(curPid ? (BUILDING_COLOR_KEY[curPid] ?? 'red') : 'red');
      }
      // タッチ用の透明な太い当たり判定（候補のみ）。CSSでタッチ端末のみ有効化。
      // 線幅は実画面44pxになるよう viewBox の縮小率から逆算した値（CSS既定値をインラインで上書き）。
      if (isValid) {
        const hitLine = svgEl('line');
        hitLine.classList.add('edge-hit');
        hitLine.setAttribute('data-edge-id', edge.id);
        setAttrs(hitLine, { x1, y1, x2, y2 });
        hitLine.style.strokeWidth = String(hit.edgeW);
        g.appendChild(hitLine);
      }
      if (isValidShip) {
        const hitLine = svgEl('line');
        hitLine.classList.add('edge-hit');
        hitLine.setAttribute('data-ship-edge-id', edge.id);
        setAttrs(hitLine, { x1, y1, x2, y2 });
        hitLine.style.strokeWidth = String(hit.edgeW);
        g.appendChild(hitLine);
      }
    }

    // S5「忘れられた部族」: 海辺トークン（V=VP / D=開発カード / H=港）を辺の中点に表示。
    // 財宝(treasure)はテキストでなく宝箱アイコンを描く（オアシス/宝島。「財」表示はチープだったため）。
    const token = state.edgeTokens?.[edge.id];
    if (token === 'treasure') {
      const angle = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
      g.appendChild(drawTreasureChest(mx, my, angle));
    } else if (token) {
      const badge = svgEl('circle');
      badge.classList.add('edge-token');
      setAttrs(badge, { cx: mx, cy: my, r: 11 });
      g.appendChild(badge);
      const label = svgEl('text');
      label.classList.add('edge-token-label');
      setAttrs(label, { x: mx, y: my, 'text-anchor': 'middle', 'dominant-baseline': 'central' });
      label.textContent = token === 'vp' ? 'V' : token === 'dev' ? 'D' : 'H';
      g.appendChild(label);
    }
  }
  return g;
}

// 財宝トークン: 小さな宝箱を描く（本体＝焦げ茶・蓋＝明るい茶・金の帯と錠前）。
// 公式アプリの見た目に寄せ、辺の向き(angleDeg)に合わせて少し傾けて置く。
function drawTreasureChest(mx: number, my: number, angleDeg: number): SVGGElement {
  const g = svgEl('g');
  g.classList.add('treasure-chest');
  // 辺に沿って傾ける（±30度に収めて読みやすさ優先）。
  const tilt = Math.max(-30, Math.min(30, ((angleDeg + 90) % 180) - 90));
  g.setAttribute('transform', `translate(${mx},${my}) rotate(${tilt})`);
  const rect = (x: number, y: number, w: number, h: number, fill: string, stroke: string, rx = 1.5): SVGElement => {
    const el = svgEl('rect');
    setAttrs(el, { x, y, width: w, height: h, rx, fill, stroke, 'stroke-width': 1 });
    return el;
  };
  // 蓋（上・かまぼこ形の代わりに角丸長方形）→ 本体 → 金帯 → 錠前の順で重ねる。
  g.appendChild(rect(-11, -9, 22, 8, '#a06a32', '#5a3a1a', 3));   // 蓋
  g.appendChild(rect(-10, -2, 20, 10, '#7a4e26', '#4a2f16', 2));  // 本体
  g.appendChild(rect(-2.6, -9, 5.2, 17, '#e8b64c', '#a97c1f', 1)); // 金の帯
  const lock = svgEl('circle');
  setAttrs(lock, { cx: 0, cy: -0.5, r: 2, fill: '#8a6410', stroke: '#5f4508', 'stroke-width': 0.8 });
  g.appendChild(lock);
  return g;
}

// ============================================================
// 頂点描画
// ============================================================

function renderVertices(
  state: GameState,
  ox: number,
  oy: number,
  opts?: BoardRenderOptions,
  hit: HitSize = DEFAULT_HIT,
): SVGGElement {
  const g = svgEl('g');
  // 頂点プレビュー中は、選択した頂点だけが目立つよう他候補(緑ドット)を暗くする。
  if (opts?.previewVertexId) g.classList.add('vertices-previewing');
  // 建物は実機で目立つよう大きめに描く（従来比 約1.5倍）。タッチ端末はさらに少し大きく。
  const bs = isTouchDevice() ? 1.7 : 1.5;

  for (const vertex of Object.values(state.vertices)) {
    const vx = vertex.pixel.x + ox;
    const vy = vertex.pixel.y + oy;

    // 頂点ごとの g 要素（クリック委譲用）
    const vg = svgEl('g');
    vg.setAttribute('data-vertex-id', vertex.id);

    const isValid = opts?.validVertexIds?.has(vertex.id) ?? false;

    if (vertex.building) {
      // 開拓地＝家、都市＝城のフィギュア画像。屋根/上部がプレイヤー色に着色済み。
      const ckey = BUILDING_COLOR_KEY[vertex.building.playerId] ?? 'red';
      const isCity = vertex.building.type === 'city';
      // 騎士と商人: メトロポリス(勝利点4)はプレイヤー色の大きな城コマ（王冠付き）で表示。
      const isMetro = isCity && !!vertex.building.metropolis;
      const w = (isMetro ? 42 : isCity ? 32 : 24) * bs;   // メトロポリスは一回り大きく
      const by = vy + 5.2 * bs;                    // 足元の基準（旧コマの影位置に合わせる）
      // 接地影
      const shadow = svgEl('ellipse');
      setAttrs(shadow, { cx: vx, cy: by, rx: w * (isMetro ? 0.32 : isCity ? 0.30 : 0.26), ry: w * 0.06,
        fill: 'rgba(0,0,0,0.30)', stroke: 'none' });
      vg.appendChild(shadow);
      const href = isMetro ? METROPOLIS_IMG[ckey]! : isCity ? CITY_IMG[ckey]! : HOUSE_IMG[ckey]!;
      // 5〜6人用拡張の追加色（緑・茶）は専用画像が無いので色相回転で着色する。
      const tint = pieceTint(ckey as ColorKey);
      const ix = vx - w / 2, iy = by - w * 0.9;
      // 騎士と商人: 城壁付きの都市は「コマの形に沿った黒いフチ」で囲って壁ありを示す。
      // 同じ城画像を真っ黒(brightness 0)にして一回り大きく後ろへ敷く＝シルエットの黒縁。
      // ※ CSS filter の drop-shadow は viewBox 縮小で消えるため、画像サイズ基準のこの方式にする。
      // メトロポリス(城壁付きの都市から昇格)も都市と同様に黒縁で城壁を可視化する。
      const hasWall = isCity && !!(vertex.building as { wall?: boolean }).wall;
      if (hasWall) {
        const ow = w * 1.18;
        const ocx = vx, ocy = iy + w / 2; // 本体画像の中心に合わせる
        const outline = svgEl('image');
        setAttrs(outline, { x: ocx - ow / 2, y: ocy - ow / 2, width: ow, height: ow, preserveAspectRatio: 'xMidYMid meet' });
        outline.setAttribute('href', href);
        outline.setAttributeNS('http://www.w3.org/1999/xlink', 'href', href);
        outline.classList.add('city-wall-outline');
        vg.appendChild(outline);
      }
      // フィギュア画像（足元 by が下に来るよう配置）
      const img = svgEl('image');
      setAttrs(img, { x: ix, y: iy, width: w, height: w, preserveAspectRatio: 'xMidYMid meet' });
      img.setAttribute('href', href);
      img.setAttributeNS('http://www.w3.org/1999/xlink', 'href', href);
      img.classList.add('building-img');
      if (tint) img.style.filter = tint;
      // 蛮族敗北の格下げ対象は赤い危険ハイライト、それ以外の有効ターゲット（都市化等）は緑。
      if (opts?.downgradeVertexIds?.has(vertex.id)) img.classList.add('building-downgrade');
      else if (isValid) img.classList.add('building-valid');
      vg.appendChild(img);
    } else if (vertex.knight) {
      // 騎士と商人: 騎士コマ画像（強さ1/2/3）＋プレイヤー色の土台ディスクで所有者を表示。
      // 起動=くっきり、非起動=薄め。
      const k = vertex.knight;
      const col = PLAYER_HEX_COLOR[k.playerId] ?? '#aaa';
      const kg = svgEl('g'); kg.classList.add('knight-piece');
      const r = 8.5 * bs;
      const footY = vy + 6.5 * bs;          // 足元（土台）の基準
      // 土台ディスク（所有者の色）。
      const base = svgEl('ellipse');
      setAttrs(base, { cx: vx, cy: footY, rx: r * 1.1, ry: r * 0.5, fill: col,
        stroke: '#10100c', 'stroke-width': 1.6 * bs, opacity: k.active ? 1 : 0.6 });
      kg.appendChild(base);
      // 起動リング（足元）/ 移動対象リング。
      if (k.active) {
        const ring = svgEl('ellipse');
        setAttrs(ring, { cx: vx, cy: footY, rx: r * 1.32, ry: r * 0.62, fill: 'none', stroke: '#ffe066', 'stroke-width': 1.6 * bs });
        kg.appendChild(ring);
      }
      if (isValid) {
        const vr = svgEl('ellipse');
        setAttrs(vr, { cx: vx, cy: footY, rx: r * 1.6, ry: r * 0.82, fill: 'none', stroke: '#00ff88', 'stroke-width': 2 * bs });
        kg.appendChild(vr);
      }
      // タッチ確認中に選んだ騎士は青リングで「これを起動/昇格」と明示。
      if (opts?.selectedVertexId === vertex.id) {
        const sr = svgEl('ellipse');
        setAttrs(sr, { cx: vx, cy: footY, rx: r * 1.95, ry: r * 1.0, fill: 'none', stroke: '#4ea3ff', 'stroke-width': 3 * bs });
        kg.appendChild(sr);
      }
      // 騎士コマ画像。
      const kw = 27 * bs;
      const img = svgEl('image');
      setAttrs(img, { x: vx - kw / 2, y: footY + 1 * bs - kw, width: kw, height: kw,
        preserveAspectRatio: 'xMidYMid meet', opacity: k.active ? 1 : 0.5 });
      const href = KNIGHT_IMG[k.strength] ?? knightBasicImg;
      img.setAttribute('href', href);
      img.setAttributeNS('http://www.w3.org/1999/xlink', 'href', href);
      kg.appendChild(img);
      // 強さバッジ（小サイズでも一目で分かる数字）。
      const bx = vx + r * 1.15, byb = vy - r * 0.55;
      const badge = svgEl('circle');
      setAttrs(badge, { cx: bx, cy: byb, r: 5 * bs, fill: col, stroke: '#10100c', 'stroke-width': 1.2 * bs });
      kg.appendChild(badge);
      const num = svgEl('text');
      setAttrs(num, { x: bx, y: byb + 0.3 * bs, 'text-anchor': 'middle', 'dominant-baseline': 'central',
        'font-size': 7 * bs, 'font-weight': 'bold', fill: '#fff', 'pointer-events': 'none' });
      num.textContent = String(k.strength);
      kg.appendChild(num);
      vg.appendChild(kg);
    } else {
      const dot = svgEl('circle');
      dot.classList.add('vertex-dot');
      if (isValid) dot.classList.add('valid');
      setAttrs(dot, { cx: vx, cy: vy, r: isValid ? 7 : 5 });
      vg.appendChild(dot);
      // 初心者モード: おすすめの初期配置地点に⭐を出して誘導。
      if (opts?.recommendedVertexIds?.has(vertex.id)) {
        const star = svgEl('text');
        star.classList.add('vertex-recommend');
        setAttrs(star, { x: vx, y: vy - 12, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': '16' });
        star.textContent = '⭐';
        vg.appendChild(star);
      }
    }

    // 仮置きプレビュー（確定待ち）のゴースト。建物の有無に関わらず目立つリングを出す。
    if (opts?.previewVertexId === vertex.id) {
      const ghost = svgEl('circle');
      ghost.classList.add('vertex-preview');
      setAttrs(ghost, { cx: vx, cy: vy, r: 12 });
      vg.appendChild(ghost);
    }

    // タッチ用の透明な大きめ当たり判定（候補のみ）。CSSでタッチ端末のみ有効化。
    // 開拓地候補・都市候補（建物あり）の両方に付与する。
    // 半径は実画面44px（直径）になるよう viewBox の縮小率から逆算した値。
    if (isValid) {
      const hitDot = svgEl('circle');
      hitDot.classList.add('vertex-hit');
      setAttrs(hitDot, { cx: vx, cy: vy, r: hit.vertexR });
      vg.appendChild(hitDot);
    }

    g.appendChild(vg);
  }
  return g;
}

// ============================================================
// メイン描画関数
// ============================================================

/**
 * SVG 要素にカタンボードを描画する。
 * 呼び出すたびに SVG を完全再描画する。
 */
export function renderBoard(
  svgEl_: SVGSVGElement,
  state: GameState,
  opts?: BoardRenderOptions,
): void {
  while (svgEl_.firstChild) svgEl_.removeChild(svgEl_.firstChild);

  // 中央寄せ・海背景はビューボックスのユーザ座標系(800×700)を基準にする。
  // clientWidth/Height は CSS 縮小後のレンダリング px のため、盤面が縮むと
  // タイル群が viewBox 内で左に寄り、左右の余白が非対称に見える原因になる。
  // viewBox 寸法を使えば、レンダリング倍率に関係なく常に中央＝viewBox中心に揃う。
  const vb = svgEl_.viewBox?.baseVal;
  const W = vb && vb.width  ? vb.width  : (svgEl_.clientWidth  || 800);
  const H = vb && vb.height ? vb.height : (svgEl_.clientHeight || 700);
  const vbx = vb && vb.width ? vb.x : 0;
  const vby = vb && vb.height ? vb.y : 0;
  // タイル群は viewBox の中心に合わせる（viewBox を狭めて余白を削ると相対的にタイルが拡大する）。
  const { ox, oy } = boardOffset(state, vbx + W / 2, vby + H / 2);
  const size = HEX_SIZE;

  // --- 海背景（viewBox 全体を覆う。スケール対象外＝海・余白・外枠は不変） ---
  // 深いティールの縦グラデで「海の深み」を出す（フラットな水色をやめる）。
  // renderBoard は毎回 SVG をクリアするので defs も毎回作り直す。
  const defs = svgEl('defs');
  const grad = svgEl('linearGradient');
  setAttrs(grad, { id: 'sea-grad', x1: '0', y1: '0', x2: '0', y2: '1' });
  const stopTop = svgEl('stop'); setAttrs(stopTop, { offset: '0', 'stop-color': '#1c6b78' });
  const stopBot = svgEl('stop'); setAttrs(stopBot, { offset: '1', 'stop-color': '#0f4049' });
  grad.appendChild(stopTop); grad.appendChild(stopBot);
  defs.appendChild(grad);
  // 金タイル用の光沢ゴールド（麦の落ち着いた黄土色と差別化）。
  const gold = svgEl('linearGradient');
  setAttrs(gold, { id: 'gold-grad', x1: '0', y1: '0', x2: '0.3', y2: '1' });
  const g1 = svgEl('stop'); setAttrs(g1, { offset: '0', 'stop-color': '#fff6c2' });
  const g2 = svgEl('stop'); setAttrs(g2, { offset: '0.45', 'stop-color': '#ffd11a' });
  const g3 = svgEl('stop'); setAttrs(g3, { offset: '1', 'stop-color': '#d99000' });
  gold.appendChild(g1); gold.appendChild(g2); gold.appendChild(g3);
  defs.appendChild(gold);
  // 地形タイルのイラストを「塗り」に使うパターン（ヘックスの bbox にカバー表示）。
  // ポリゴンの fill をこのパターンに差し替えるだけなので、ホバー/産出フラッシュ/盗賊ハイライト
  // （filter・stroke ベース）はそのまま効く。霧タイルには使わない。
  for (const [type, href] of Object.entries(TILE_IMG)) {
    const pat = svgEl('pattern');
    setAttrs(pat, { id: `tilepat-${type}`, patternUnits: 'objectBoundingBox', patternContentUnits: 'objectBoundingBox', width: '1', height: '1' });
    const im = svgEl('image');
    setAttrs(im, { href, x: '0', y: '0', width: '1', height: '1', preserveAspectRatio: 'xMidYMid slice' });
    im.setAttributeNS('http://www.w3.org/1999/xlink', 'href', href); // 旧ブラウザ互換
    pat.appendChild(im);
    defs.appendChild(pat);
  }
  // 数字トークンの質感（中心明→縁暗の放射グラデ）。塗りは CSS .token-circle から参照。
  const tokenGrad = svgEl('radialGradient');
  setAttrs(tokenGrad, { id: 'token-grad', cx: '50%', cy: '42%', r: '62%' });
  for (const [offset, color] of [['0', '#fff8e4'], ['0.55', '#f3e6c3'], ['1', '#d9c38c']] as const) {
    const st = svgEl('stop'); setAttrs(st, { offset, 'stop-color': color }); tokenGrad.appendChild(st);
  }
  defs.appendChild(tokenGrad);
  // 海面: 海タイル画像を盤面全体に1枚敷く（継ぎ目が出ないよう cover 1枚）＋上から薄いグラデで深みを出す。
  const seaHref = TILE_IMG.sea;
  if (seaHref) {
    const seaPat = svgEl('pattern');
    setAttrs(seaPat, { id: 'sea-pat', patternUnits: 'objectBoundingBox', patternContentUnits: 'objectBoundingBox', width: '1', height: '1' });
    const seaIm = svgEl('image');
    setAttrs(seaIm, { href: seaHref, x: '0', y: '0', width: '1', height: '1', preserveAspectRatio: 'xMidYMid slice' });
    seaIm.setAttributeNS('http://www.w3.org/1999/xlink', 'href', seaHref);
    seaPat.appendChild(seaIm);
    defs.appendChild(seaPat);
  }
  const shade = svgEl('linearGradient');
  setAttrs(shade, { id: 'sea-shade', x1: '0', y1: '0', x2: '0', y2: '1' });
  for (const [offset, color] of [['0', 'rgba(235,250,255,0.16)'], ['0.45', 'rgba(40,110,130,0.05)'], ['1', 'rgba(2,18,26,0.42)']] as const) {
    const st = svgEl('stop'); setAttrs(st, { offset, 'stop-color': color }); shade.appendChild(st);
  }
  defs.appendChild(shade);
  svgEl_.appendChild(defs);

  const sea = svgEl('rect');
  sea.setAttribute('class', 'sea');
  // 1px内側に寄せて細い真鍮の海岸線フレームを縁に出す（レイアウト非依存）。
  // 海タイル画像があればそれを敷き、無ければ従来のティール縦グラデ。
  setAttrs(sea, {
    x: vbx + 1, y: vby + 1, width: W - 2, height: H - 2, fill: seaHref ? 'url(#sea-pat) #1c6b78' : 'url(#sea-grad)', rx: 12,
    stroke: 'rgba(208,168,108,0.22)', 'stroke-width': 2,
  });
  svgEl_.appendChild(sea);
  // 海面の上に薄いグラデ（上=光・下=深み）。タップは通す。
  const seaShade = svgEl('rect');
  seaShade.setAttribute('class', 'sea-shade');
  setAttrs(seaShade, { x: vbx + 1, y: vby + 1, width: W - 2, height: H - 2, fill: 'url(#sea-shade)', rx: 12, 'pointer-events': 'none' });
  svgEl_.appendChild(seaShade);

  // タッチ端末では盤面コンテンツ（タイル/数字/建物/港/盗賊）だけを viewBox 中心まわりに
  // 少しだけ拡大して見やすくする。海背景(sea)は対象外なので水色の余白・外枠は不変。
  // ピンチズーム/パンの永続ビューポート（海背景の上、盤面コンテンツを包む）。
  // ここに transform を載せるため、getScreenCTM 経由のタップ座標逆算（events.ts）が
  // ズーム/パンに自動追従する。海背景(sea)は外側なので拡縮しない。
  const viewport = svgEl('g');
  viewport.setAttribute('class', 'board-viewport');
  const vp = opts?.viewport;
  if (vp && (vp.scale !== 1 || vp.tx !== 0 || vp.ty !== 0)) {
    viewport.setAttribute('transform', `translate(${vp.tx} ${vp.ty}) scale(${vp.scale})`);
  }

  const content = svgEl('g');
  // タップ座標→盤面ピクセル座標の変換に使う（events.ts が CTM とこの offset で逆算）。
  content.setAttribute('class', 'board-content');
  content.dataset.ox = String(ox);
  content.dataset.oy = String(oy);
  // タッチ端末は少し拡大して見やすく。ただし viewBox に収まる範囲を超えない（大きい盤面は自動縮小）。
  const boardZoom = isTouchDevice() ? 1.06 : 1.0;
  const scale = Math.min(boardZoom, boardContentScale(state, W, H, size));
  if (Math.abs(scale - 1) > 0.001) {
    const cx = vbx + W / 2, cy = vby + H / 2;
    content.setAttribute('transform', `translate(${cx} ${cy}) scale(${scale}) translate(${-cx} ${-cy})`);
  }

  // --- タップ領域: 実画面 44px を確保する ---
  // 盤面ユーザー単位1あたりの実px = (SVGの描画幅 / viewBox幅) × コンテンツ拡大率。
  // 375px幅では約0.51 なので、従来の r=24（実効24px）では指で押しにくかった。
  // ピンチズーム(viewport)は判定を大きくする方向にしか効かないので、ここでは考慮しない。
  // 描画幅は「実測 → 親要素 → ウィンドウ幅 → viewBox幅」の順にフォールバック。
  // 初回描画で SVG のレイアウトが未確定（clientWidth=0）でも当たり判定が最小値に落ちないようにする。
  const drawW = svgEl_.getBoundingClientRect?.().width
    || svgEl_.clientWidth
    || svgEl_.parentElement?.clientWidth
    || (typeof window !== 'undefined' ? window.innerWidth : 0)
    || W;
  const unitPx = (drawW / W) * scale;
  const hit: HitSize = {
    vertexR: tapUnits(unitPx, true, VERTEX_HIT_MIN, VERTEX_HIT_MAX),
    edgeW: tapUnits(unitPx, false, EDGE_HIT_MIN, EDGE_HIT_MAX),
  };

  // --- タイル（最下層） ---
  // 騎士と商人: 商人コマの位置・所有者色を opts に注入（renderTile で描画）。
  const merchant = state.merchant;
  const tileOpts: BoardRenderOptions = {
    ...(opts ?? {}),
    ...(merchant ? { merchantTileId: merchant.tileId, merchantColor: PLAYER_HEX_COLOR[merchant.playerId] ?? '#caa14a' } : {}),
    ...(state.villages ? { villageTileIds: new Set(Object.keys(state.villages)) } : {}),
  };
  // --- 島の土台（海岸線）: 陸ヘックスを数px膨らませた砂色ポリゴンをタイル群の下に1枚敷き、
  //     ぼかし（CSS .island-base の blur）で「島」に見せる。海・霧タイルは対象外。タップは通す。 ---
  const island = svgEl('g');
  island.setAttribute('class', 'island');
  for (const tile of Object.values(state.tiles)) {
    if (tile.type === 'sea' || tile.fog) continue;
    const p = axialToPixel(tile.coord, size);
    const base = svgEl('polygon');
    base.classList.add('island-base');
    base.setAttribute('points', hexCorners(p.x + ox, p.y + oy, size + 7));
    island.appendChild(base);
  }
  content.appendChild(island);

  const tileGroup = svgEl('g');
  tileGroup.setAttribute('class', 'tiles');
  for (const tile of Object.values(state.tiles)) {
    tileGroup.appendChild(renderTile(tile, ox, oy, size, tileOpts));
  }
  content.appendChild(tileGroup);

  // --- 辺（道）。港ラベルより先に描いて、港表示を道より前面にする ---
  content.appendChild(renderEdges(state, ox, oy, opts, hit));

  // --- 港（道より後＝前面に描画して、2:1/3:1 や資源アイコンを読めるようにする） ---
  const harborGroup = svgEl('g');
  harborGroup.setAttribute('class', 'harbors');
  for (const harbor of state.harbors) {
    harborGroup.appendChild(renderHarbor(harbor, state, ox, oy));
  }
  content.appendChild(harborGroup);

  // --- 頂点（建物。最前面） ---
  content.appendChild(renderVertices(state, ox, oy, opts, hit));

  // --- 航海者 S7「海賊の島々」: 海賊要塞（🏰＋ラホ数）と海賊艦隊（🏴‍☠️）のマーカー（最前面） ---
  if (state.fortresses || state.pirateFleet) {
    const ov = svgEl('g');
    ov.setAttribute('class', 'pirate-islands-overlay');
    for (const f of Object.values(state.fortresses ?? {})) {
      if (f.captured) continue;
      const v = state.vertices[f.vertexId];
      if (!v) continue;
      const t = svgEl('text');
      t.classList.add('fortress-mark');
      setAttrs(t, { x: v.pixel.x + ox, y: v.pixel.y + oy, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': String(size * 0.34) });
      t.textContent = `🏰${f.raho}`;
      ov.appendChild(t);
    }
    const fleet = state.pirateFleet;
    if (fleet && fleet.path.length > 0) {
      const tile = state.tiles[fleet.path[fleet.pos % fleet.path.length]!];
      if (tile) {
        const p = axialToPixel(tile.coord, size);
        const t = svgEl('text');
        t.classList.add('fleet-mark');
        setAttrs(t, { x: p.x + ox, y: p.y + oy, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': String(size * 0.5) });
        t.textContent = '🏴‍☠️';
        ov.appendChild(t);
      }
    }
    content.appendChild(ov);
  }

  viewport.appendChild(content);
  svgEl_.appendChild(viewport);
}
