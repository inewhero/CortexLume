import type { CortexLumeProject, Vec2 } from '@cortexlume/contracts';
import * as THREE from 'three';
import { effectiveUv, fittedOptodePositions, threeFromRas } from './geometry';
import { channelLabelFractions } from './channelDrawing';

export function printPatches(project: CortexLumeProject) {
  return project.instances.flatMap((instance, index) => {
    if (!instance.visible) return [];
    const layout = project.layouts.find((l) => l.id === instance.definitionId);
    if (!layout || !layout.optodes.length) throw new Error('A visible patch has no optodes.');
    // Preserve the natural focus camera. The diagram and its anatomical
    // markers are derived from this view, never the other way around.
    const anchor = new THREE.Vector3(...threeFromRas(instance.anchorRasMm));
    const axis = anchor
      .clone()
      .sub(new THREE.Vector3(0, -12, 12))
      .normalize();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
    camera.position.copy(anchor).addScaledVector(axis, 400);
    if (Math.abs(axis.y) > 0.94) camera.up.set(0, 0, -1);
    camera.lookAt(anchor);
    camera.updateMatrixWorld();
    const fitted = fittedOptodePositions(layout, instance);
    const points = layout.optodes.map((o) => ({
      ...o,
      point: new THREE.Vector3(...threeFromRas(fitted.get(o.id)!)),
    }));
    return [
      { instance, layout, anchor, camera, axis, points, number: 'P' + String(index + 1).padStart(2, '0') },
    ];
  });
}

type Patch = ReturnType<typeof printPatches>[number];

// Fit a single rotation to the camera image. Keep the physical template
// distances even when scalp curvature or digitization changes the contacts.
export function planarLayout({ layout, points, camera, instance }: Patch) {
  const samples = points.map(({ id, point }) => {
    const [u, v] = effectiveUv(layout, instance, id);
    const { x, y } = point.clone().applyMatrix4(camera.matrixWorldInverse);
    return { u, v, x, y };
  });
  const mean = (key: keyof (typeof samples)[number]) =>
    samples.reduce((sum, p) => sum + p[key], 0) / samples.length;
  const u0 = mean('u'),
    v0 = mean('v'),
    x0 = mean('x'),
    y0 = mean('y');
  let dot = 0,
    cross = 0;
  for (const { u, v, x, y } of samples) {
    dot += (u - u0) * (x - x0) + (v - v0) * (y - y0);
    cross += (u - u0) * (y - y0) - (v - v0) * (x - x0);
  }
  const angle = Math.atan2(cross, dot),
    c = Math.cos(angle),
    s = Math.sin(angle);
  return {
    ...layout,
    optodes: layout.optodes.map((node, i) => {
      const { u, v } = samples[i]!;
      const uvMm: Vec2 = [u * c - v * s, -u * s - v * c];
      return { ...node, uvMm };
    }),
  };
}

export function channelWidth(spacing: number, dense: boolean) {
  return THREE.MathUtils.clamp(spacing * (dense ? 0.026 : 0.035), 1.35, 5);
}

// Project the physical RAS axes into camera space, with screen Y pointing down.
// At grazing angles two directions can share a bearing; split their boxes
// along the border, keeping opposite labels diametrically opposed.
export function directionBoxes(
  camera: THREE.OrthographicCamera,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  size: number,
) {
  function edge(vector: THREE.Vector3) {
    const q = vector.transformDirection(camera.matrixWorldInverse);
    const k = Math.max(Math.abs(q.x) / dx, Math.abs(q.y) / dy);
    if (k < 1e-10) return null;
    return new THREE.Vector2(q.x / k, -q.y / k);
  }
  const a = edge(new THREE.Vector3(0, 0, -1));
  const r = edge(new THREE.Vector3(1, 0, 0));
  const anterior = a ?? new THREE.Vector2(0, -dy);
  const right = r ?? new THREE.Vector2(dx, 0);
  const sign = anterior.dot(right) < 0 ? -1 : 1;
  const nearest = right.clone().multiplyScalar(sign);
  const gap = size * 2.1;
  if (Math.max(Math.abs(anterior.x - nearest.x), Math.abs(anterior.y - nearest.y)) < gap) {
    const dim = Math.abs(anterior.x / dx) > Math.abs(anterior.y / dy) ? 'y' : 'x';
    const limit = dim === 'x' ? dx : dy;
    const middle = THREE.MathUtils.clamp(
      (anterior[dim] + nearest[dim]) / 2,
      -limit + gap / 2,
      limit - gap / 2,
    );
    const offset = anterior[dim] < nearest[dim] ? -gap / 2 : gap / 2;
    anterior[dim] = middle + offset;
    right[dim] = (middle - offset) * sign;
  }
  const boxes: [string, THREE.Vector2][] = [
    ['A', anterior],
    ['P', anterior.clone().negate()],
    ['L', right.clone().negate()],
    ['R', right],
  ];
  return boxes.map(([letter, point]) => ({ letter, x: cx + point.x, y: cy + point.y }));
}

export function drawDirections(
  ctx: CanvasRenderingContext2D,
  boxes: ReturnType<typeof directionBoxes>,
  size: number,
) {
  ctx.save();
  ctx.font = 'bold ' + size + 'px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#526269';
  const half = size * 0.85;
  function direction(letter: string, x: number, y: number) {
    ctx.fillStyle = 'white';
    ctx.fillRect(x - half, y - half, 2 * half, 2 * half);
    ctx.strokeRect(x - half, y - half, 2 * half, 2 * half);
    ctx.fillStyle = '#233338';
    ctx.fillText(letter, x, y + 1, size);
  }
  for (const box of boxes) direction(box.letter, box.x, box.y);
  ctx.restore();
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
    const width = Math.min(cell - 100, 1290),
      height = layout.pairs.length > 2 * layout.optodes.length ? 602 : 565;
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
    const radius = Math.min(39, Math.max(5, spacing * 0.215));
    const font = Math.min(34, Math.max(10, spacing * 0.2155));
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
    drawDirections(ctx, directionBoxes(patch.camera, cx, cy, side, 314, axis), axis);
    const edges = layout.pairs.map((pair) => ({
      pair,
      a: positions.get(pair.sourceId)!,
      b: positions.get(pair.detectorId)!,
    }));
    ctx.lineWidth = channelWidth(spacing, edges.length > 2 * points.length);
    ctx.strokeStyle = spacing < 100 ? '#68767a' : '#48565a';
    ctx.beginPath();
    for (const { a, b } of edges) {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    // Reserve the shortest edges first. Long, crossing channels have more
    // room to slide their numbers along the actual source-detector segment.
    const blocks = points.map((p) => ({ x: p.x, y: p.y, w: radius + 1.5, h: radius + 1.5 }));
    const pending = edges
      .map(({ a, b, pair }) => {
        const number = String(pair.channelNumber ?? '–');
        const options = [fractions.get(pair.id) ?? 0.5];
        for (let k = 0; k <= 16; k++) options.push(0.5 - k / 40, 0.5 + k / 40);
        const candidates = [...new Set(options)].map((t) => ({
          x: a.x + t * (b.x - a.x),
          y: a.y + t * (b.y - a.y),
        }));
        return { number, candidates, length: Math.hypot(b.x - a.x, b.y - a.y) };
      })
      .sort((a, b) => a.length - b.length);
    type Box = (typeof blocks)[number];
    const overlaps = (a: Box, b: Box) =>
      Math.abs(a.x - b.x) < a.w + b.w + 1 && Math.abs(a.y - b.y) < a.h + b.h + 1;
    function positionLabels(size: number) {
      const remaining = pending.map(({ number, candidates }) => {
        const w = size * (number.length * 0.23 + 0.085),
          h = size * 0.46;
        const choices = candidates
          .map((p) => ({ ...p, w, h }))
          .filter((p) => !blocks.some((q) => overlaps(p, q)));
        return { number, choices };
      });
      const result: (Box & { number: string })[] = [];
      // Re-evaluate which channel has the fewest choices after each number.
      while (remaining.length) {
        let next = 0;
        for (let j = 1; j < remaining.length; j++)
          if (remaining[j]!.choices.length < remaining[next]!.choices.length) next = j;
        const { number, choices } = remaining.splice(next, 1)[0]!;
        const p = choices[0];
        if (!p) return null;
        result.push({ ...p, number });
        for (const item of remaining) item.choices = item.choices.filter((q) => !overlaps(p, q));
      }
      return result;
    }
    let size = font;
    let labels = pending.length <= 200 ? positionLabels(size) : null;
    while (!labels && size > font * 0.56 && pending.length <= 200) {
      size *= 0.93;
      labels = positionLabels(size);
    }
    if (!labels) {
      size = font;
      labels = pending.map(({ number, candidates }) => {
        const w = size * (number.length * 0.23 + 0.085),
          h = size * 0.46;
        const choices = candidates.map((p) => ({ ...p, w, h }));
        const p = choices.find((c) => !blocks.some((b) => overlaps(c, b))) ?? choices[0]!;
        blocks.push(p);
        return { ...p, number };
      });
    }
    for (const { x, y, w, h, number } of labels) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(x - w, y - h, 2 * w, 2 * h);
      ctx.fillStyle = '#10171a';
      ctx.font = '600 ' + size + 'px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(number, x, y, w * 1.9);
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
