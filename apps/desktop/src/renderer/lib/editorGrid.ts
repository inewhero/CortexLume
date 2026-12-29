import { create } from 'zustand';
import type { Vec2 } from '@cortexlume/contracts';

export const FINE_GRID_MM = 10;
export const COARSE_GRID_MM = 30;
export const GRID_MODES = ['Square', 'Triangular', 'Pentagonal', 'Hexagonal', 'Free'] as const;
export type GridMode = typeof GRID_MODES[number];

// Session preferences survive switching away from the manual editor.
export const useEditorGrid = create<{
  minDistance: number; maxDistance: number; advanced: boolean; mode: GridMode; spacing: number; solver: 'adjacent' | 'range' | null;
}>(() => ({
  minDistance: 25, maxDistance: 40, advanced: false, mode: 'Square', spacing: FINE_GRID_MM, solver: null,
}));

type Edge = [Vec2, Vec2];
type Tile = { width: number; height: number; edges: Edge[] };
const h = Math.sqrt(3) / 2;

// Each square joins its corners to a pair of 120° junctions. Alternating
// their orientation makes the four edges at each shared corner orthogonal.
function cairoTile(): Tile {
  const edges: Edge[] = [];
  // The central edge is shorter than the four diagonal edges. Make it
  // one pitch so the spacing control always specifies the minimum distance.
  const unit = 1 / (2 * h - 1);
  const side = 2 * h * unit;
  for (const i of [0, 1]) {
    for (const j of [0, 1]) {
      const point = (x: number, y: number): Vec2 => i === j
        ? [i * side + x, j * side + y]
        : [i * side + y, j * side + x];
      const a = point(unit / 2, side / 2);
      const b = point(side - unit / 2, side / 2);
      edges.push([a, b], [a, point(0, 0)], [a, point(0, side)],
        [b, point(side, 0)], [b, point(side, side)]);
    }
  }
  return { width: 2 * side, height: 2 * side, edges };
}

const tiles: Record<Exclude<GridMode, 'Free' | 'Square'>, Tile> = {
  Triangular: {
    width: 1, height: 2 * h,
    edges: [
      [[0, 0], [1, 0]], [[0.5, h], [1.5, h]],
      [[0, 0], [0.5, h]], [[1, 0], [0.5, h]],
      [[0, 2 * h], [0.5, h]], [[1, 2 * h], [0.5, h]],
    ],
  },
  Pentagonal: cairoTile(),
  Hexagonal: {
    width: 3, height: 2 * h,
    edges: [
      [[0, 0], [1, 0]], [[1.5, h], [2.5, h]],
      [[1, 0], [1.5, h]], [[3, 0], [2.5, h]],
      [[1, 2 * h], [1.5, h]], [[3, 2 * h], [2.5, h]],
    ],
  },
};

export function snapUvToGrid([u, v]: Vec2, spacingMm = FINE_GRID_MM, mode: GridMode = 'Square'): Vec2 {
  if (mode === 'Free') return [u, v];
  if (mode === 'Square') return [
    Math.round(u / spacingMm) * spacingMm,
    Math.round(v / spacingMm) * spacingMm,
  ];

  // Each endpoint generates a rectangular lattice. Compare its closest
  // translated copy with those of every other endpoint in the tile.
  const { width, height, edges } = tiles[mode];
  let best = Infinity;
  let nearest: Vec2 = [0, 0];
  for (const edge of edges) {
    for (const [x, y] of edge) {
      const a = (x + width * Math.round((u / spacingMm - x) / width)) * spacingMm;
      const b = (y + height * Math.round((v / spacingMm - y) / height)) * spacingMm;
      const distance = (u - a) ** 2 + (v - b) ** 2;
      if (distance < best) {
        best = distance;
        nearest = [a, b];
      }
    }
  }
  return nearest;
}

export function traceGrid(
  mode: GridMode, halfWidth: number, halfHeight: number, pitch: number,
  line: (x: number, y: number, x2: number, y2: number) => void,
  panX = 0, panY = 0,
) {
  if (mode === 'Free' || mode === 'Square') return;
  const { width, height, edges } = tiles[mode];
  // Only trace the visible tiles. The canvas inverts the grid's Y axis.
  const firstCol = Math.floor((-halfWidth - panX) / (width * pitch)) - 1;
  const firstRow = Math.floor((-halfHeight + panY) / (height * pitch));
  for (let i = firstCol; i < (halfWidth - panX) / (width * pitch); i++) {
    for (let j = firstRow; j < (halfHeight + panY) / (height * pitch); j++) {
      for (const [[x, y], [a, b]] of edges) {
        line((i * width + x) * pitch, (j * height + y) * pitch,
          (i * width + a) * pitch, (j * height + b) * pitch);
      }
    }
  }
}

export function screenFromUv(
  [u, v]: Vec2,
  width: number,
  height: number,
  scale: number,
): Vec2 {
  return [width / 2 + u * scale, height / 2 - v * scale];
}

export function uvFromScreen(
  [x, y]: Vec2,
  width: number,
  height: number,
  scale: number,
  spacingMm = FINE_GRID_MM,
  mode: GridMode = 'Square',
): Vec2 {
  return snapUvToGrid([
    (x - width / 2) / scale,
    (height / 2 - y) / scale,
  ], spacingMm, mode);
}
