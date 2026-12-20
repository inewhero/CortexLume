import { describe, expect, it } from 'vitest';
import {
  COARSE_GRID_MM,
  FINE_GRID_MM,
  screenFromUv,
  snapUvToGrid,
  traceGrid,
  uvFromScreen,
} from './editorGrid';

describe('2D optode editor grid', () => {
  it('snaps positive and negative coordinates to the 10 mm fine grid', () => {
    expect(FINE_GRID_MM).toBe(10);
    expect(COARSE_GRID_MM).toBe(30);
    expect(snapUvToGrid([14.9, 25.1])).toEqual([10, 30]);
    expect(snapUvToGrid([-14.9, -25.1])).toEqual([-10, -30]);
  });

  it('keeps 30 mm coarse-grid points exact through screen conversion', () => {
    const screen = screenFromUv([60, -30], 400, 360, 2);
    expect(screen).toEqual([320, 240]);
    expect(uvFromScreen(screen, 400, 360, 2)).toEqual([60, -30]);
  });

  it('snaps a screen pointer to the nearest fine-grid intersection', () => {
    expect(uvFromScreen([227, 151], 400, 360, 2)).toEqual([10, 10]);
  });
});

describe('advanced grid', () => {
  it('preserves submillimetre coordinates in free mode', () => {
    expect(uvFromScreen([202.5, 181], 400, 360, 2, 5, 'Free')).toEqual([1.25, -0.5]);
  });

  it.each(['Triangular', 'Hexagonal', 'Pentagonal'] as const)(
    'snaps to the nearest rendered %s vertex after zooming', (mode) => {
      const vertices: [number, number][] = [];
      traceGrid(mode, 60, 60, 4.5, (x, y, a, b) => vertices.push([x, y], [a, b]));
      for (const u of [-35.7, -8.6, 0, 4.4, 29.2]) {
        for (const v of [-26.9, 8.2, 31.3]) {
          const screen = screenFromUv([u, v], 401, 358, 2.37);
          const [a, b] = uvFromScreen(screen, 401, 358, 2.37, 4.5, mode);
          const distances = vertices.map(([x, y]) => Math.hypot(u - x, v - y));
          expect(Math.hypot(a - u, b - v)).toBeCloseTo(Math.min(...distances));
          expect(vertices.some(([x, y]) => Math.hypot(x - a, y - b) < 1e-8)).toBe(true);
        }
      }
    },
  );
});

it.each([
  ['Triangular', 3],
  ['Pentagonal', 5],
  ['Hexagonal', 6],
] as const)('draws %s faces with the requested minimum pitch', (mode, sides) => {
  const edges: [number, number, number, number][] = [];
  traceGrid(mode, 80, 80, 5, (x, y, a, b) => {
    edges.push([x, y, a, b], [a, b, x, y]);
  });
  expect(Math.min(...edges.map(([x, y, a, b]) => Math.hypot(a - x, b - y)))).toBeCloseTo(5);
  // Follow each face bordering the origin by taking the first clockwise
  // turn from the reverse of the incoming edge.
  const starts = edges.filter(([x, y]) => Math.hypot(x, y) < 1e-7);
  expect(starts.length).toBeGreaterThan(2);
  for (const start of starts) {
    let [x, y, a, b] = start;
    let count = 1;
    while (Math.hypot(a, b) > 1e-7 && count <= sides) {
      const reverse = Math.atan2(y - b, x - a);
      const next = edges.filter(([i, j, k, l]) =>
        Math.hypot(i - a, j - b) < 1e-7 && Math.hypot(k - x, l - y) > 1e-7);
      const angle = (k: number, l: number) =>
        (reverse - Math.atan2(l - b, k - a) + 2 * Math.PI) % (2 * Math.PI);
      next.sort((p, q) => angle(p[2], p[3]) - angle(q[2], q[3]));
      [x, y, a, b] = next[0]!;
      count++;
    }
    expect(count).toBe(sides);
  }
});
