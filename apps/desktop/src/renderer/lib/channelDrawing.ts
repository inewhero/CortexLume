import type { LayoutDefinition, Vec2 } from '@cortexlume/contracts';

// Measure in layout millimetres so zoom and panning cannot change the warning.
export function throughOptodes(layout: LayoutDefinition) {
  const nodes = new Map(layout.optodes.map(o => [o.id, o.uvMm]));
  return layout.pairs.filter(pair => {
    const a = nodes.get(pair.sourceId);
    const b = nodes.get(pair.detectorId);
    if (!a || !b) return false;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (length < 1e-8) return false;
    return layout.optodes.some(({ uvMm: [x, y] }) => {
      const u = x - a[0], v = y - a[1];
      const along = (u * dx + v * dy) / length;
      return along > 1e-8 && along < length - 1e-8 && Math.abs(u * dy - v * dx) <= 1e-8 * length;
    });
  });
}

// Offset both labels along their own S–D line when diagonals share a midpoint.
export function channelLabelFractions(layout: LayoutDefinition, through = throughOptodes(layout)) {
  const nodes = new Map(layout.optodes.map(o => [o.id, o.uvMm]));
  const groups = new Map<string, string[]>();
  for (const pair of layout.pairs) {
    const a = nodes.get(pair.sourceId);
    const b = nodes.get(pair.detectorId);
    if (!a || !b) continue;
    const key = midpointKey(a, b);
    const ids = groups.get(key) ?? [];
    ids.push(pair.id);
    groups.set(key, ids);
  }
  const fractions = new Map<string, number>();
  for (const pair of through) {
    const a = nodes.get(pair.sourceId)!;
    const b = nodes.get(pair.detectorId)!;
    // Prefer the half without a shorter channel sharing the same line.
    const t = [0.25, 0.75, 0.35, 0.65].find(f => {
      const p: Vec2 = [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
      return !groups.has(midpointKey(p, p));
    });
    fractions.set(pair.id, t ?? 0.35);
  }
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    // Preserve the free half selected for lines crossing a third optode.
    const diagonals = ids.filter(id => !fractions.has(id));
    if (diagonals.length > 1) diagonals.forEach((id, i) => fractions.set(id, i < 2 ? 0.3 : 0.7));
  }
  return fractions;
}

function midpointKey(a: Vec2, b: Vec2) {
  return [Math.round((a[0] + b[0]) * 1e6), Math.round((a[1] + b[1]) * 1e6)].join(',');
}
