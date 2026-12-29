import type { CortexLumeProject, Vec2 } from '@cortexlume/contracts';
import { effectiveUv } from './geometry';
import { channelLabelFractions } from './channelDrawing';

export function printPatches(project: CortexLumeProject) {
  return project.instances.flatMap((instance, index) => {
    if (!instance.visible) return [];
    const layout = project.layouts.find((l) => l.id === instance.definitionId);
    if (!layout || !layout.optodes.length) throw new Error('A visible patch has no optodes.');
    return [{ instance, layout, number: 'P' + String(index + 1).padStart(2, '0') }];
  });
}

type Patch = ReturnType<typeof printPatches>[number];

// Undo the local grid rotation into the anterior-up tangent frame used
// by the scalp projector. Canvas y increases down the page.
export function planarLayout({ layout, instance }: Patch) {
  const angle = instance.rotationRad + (instance.mappingRotationRad ?? 0);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return {
    ...layout,
    optodes: layout.optodes.map((o) => {
      const [u, v] = effectiveUv(layout, instance, o.id);
      const uvMm: Vec2 = [c * u - s * v, -s * u - c * v];
      return { ...o, uvMm };
    }),
  };
}

export function drawDiagrams(ctx: CanvasRenderingContext2D, patches: Patch[]) {
  const cell = 2240 / patches.length;
  patches.forEach((patch, i) => {
    const layout = planarLayout(patch);
    const cx = 120 + cell * (i + 0.5),
      cy = 2160;
    const bounds = (axis: 0 | 1) => {
      const values = layout.optodes.map((o) => o.uvMm[axis]);
      const lo = Math.min(...values),
        hi = Math.max(...values);
      return { mid: (lo + hi) / 2, span: Math.max(1, hi - lo) };
    };
    const x = bounds(0),
      y = bounds(1);
    const width = Math.min(cell - 125, 1290),
      height = 535;
    const scale = Math.min(Math.max(10, width - 100) / x.span, (height - 85) / y.span);
    const points = layout.optodes.map((o) => ({
      ...o,
      x: cx + scale * (o.uvMm[0] - x.mid),
      y: cy + scale * (o.uvMm[1] - y.mid),
    }));
    const positions = new Map(points.map((p) => [p.id, p]));
    let spacing = 175;
    for (const [j, a] of points.entries())
      for (const b of points.slice(j + 1)) spacing = Math.min(spacing, Math.hypot(a.x - b.x, a.y - b.y));
    const radius = Math.min(39, Math.max(5, spacing * 0.216));
    const font = Math.min(34, Math.max(10, spacing * 0.21));
    const fractions = channelLabelFractions(layout);
    const label = (
      s: string,
      x: number,
      y: number,
      size: number,
      color: string,
      maxWidth: number,
      bold = true,
    ) => {
      ctx.font = (bold ? 'bold ' : '') + size + 'px Arial, sans-serif';
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(s, x, y, maxWidth);
    };
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - cell / 2, 1760, cell, 820);
    ctx.clip();
    const axis = Math.min(34, cell * 0.085);
    const side = Math.min(cell * 0.44, (x.span * scale) / 2 + radius + 70);
    const direction = (letter: string, x: number, y: number) => {
      const half = axis * 0.85;
      ctx.strokeStyle = '#526269';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x - half, y - half, 2 * half, 2 * half);
      label(letter, x, y + 1, axis, '#233338', axis);
    };
    direction('A', cx, 1832);
    direction('P', cx, 2470);
    direction('L', cx - side, cy);
    direction('R', cx + side, cy);
    const edges = layout.pairs.map((pair) => ({
      pair,
      a: positions.get(pair.sourceId)!,
      b: positions.get(pair.detectorId)!,
    }));
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = '#48565a';
    ctx.beginPath();
    for (const { a, b } of edges) {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    const used: { x: number; y: number; w: number; h: number }[] = points.map((p) => ({
      x: p.x,
      y: p.y,
      w: radius,
      h: radius,
    }));
    for (const { a, b, pair } of edges) {
      const number = String(pair.channelNumber ?? '–');
      const w = font * (0.37 * number.length + 0.25),
        h = font * 0.61;
      const options = [fractions.get(pair.id) ?? 0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8];
      const candidates = options.map((t) => ({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }));
      const p =
        candidates.find(
          (p) => !used.some((q) => Math.abs(p.x - q.x) < w + q.w + 2 && Math.abs(p.y - q.y) < h + q.h + 2),
        ) ?? candidates[0]!;
      used.push({ ...p, w, h });
      ctx.fillStyle = '#fff';
      ctx.fillRect(p.x - w, p.y - h, w * 2, h * 2);
      label(number, p.x, p.y, font, '#18252a', w * 2);
    }
    for (const p of points) {
      const source = p.type === 'source';
      ctx.beginPath();
      if (source) ctx.arc(p.x, p.y, radius, 0, 2 * Math.PI);
      else ctx.rect(p.x - radius, p.y - radius, 2 * radius, 2 * radius);
      ctx.fillStyle = source ? '#a32c1c' : '#d4edff';
      ctx.fill();
      ctx.strokeStyle = source ? '#54170e' : '#0b3551';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      label(p.label, p.x, p.y, radius * 0.91, source ? 'white' : '#0b2033', radius * 1.75);
    }
    const name = patch.number + '  ' + layout.name.replace(/ P\d+$/, '');
    ctx.font = '36px Arial, sans-serif';
    const chars = Array.from(name);
    while (chars.length > 1 && ctx.measureText(chars.join('')).width > cell - 50) chars.pop();
    label(
      chars.join('') + (chars.length < Array.from(name).length ? '…' : ''),
      cx,
      2555,
      36,
      '#17262b',
      cell - 32,
      false,
    );
    ctx.restore();
  });
}
