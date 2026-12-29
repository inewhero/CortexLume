import * as THREE from 'three';
import type { CortexLumeProject, Vec3 } from '@cortexlume/contracts';
import { fittedOptodePositions, threeFromRas } from './geometry';
import { getFieldModel } from './fieldModel';
import type { FieldMeasurements } from './fieldMeasurements';

const rows = [
  'Fp1 Fpz Fp2',
  'AF7 AF5 AF3 AF1 AFz AF2 AF4 AF6 AF8',
  'F7 F5 F3 F1 Fz F2 F4 F6 F8',
  'FT7 FC5 FC3 FC1 FCz FC2 FC4 FC6 FT8',
  'T7 C5 C3 C1 Cz C2 C4 C6 T8',
  'TP7 CP5 CP3 CP1 CPz CP2 CP4 CP6 TP8',
  'P7 P5 P3 P1 Pz P2 P4 P6 P8',
  'PO7 PO5 PO3 PO1 POz PO2 PO4 PO6 PO8',
  'O1 Oz O2',
].map((row) => row.split(' '));
const grid = [
  ...rows,
  ...Array.from({ length: 9 }, (_, i) => rows.slice(1, -1).map((row) => row[i]!)),
  ['Nz', 'Fpz', 'AFz'],
  ['Iz', 'Oz', 'POz'],
  ['LPA', 'T7'],
  ['RPA', 'T8'],
  ['Fp1', 'AF7'],
  ['Fp2', 'AF8'],
  ['O1', 'PO7'],
  ['O2', 'PO8'],
];
const vector = (p: Vec3) => new THREE.Vector3(...threeFromRas(p));

// Render from the verified scalp independently of the user's current layers,
// projection, camera and selection. Draw symbols in page pixels for print.
export function drawFieldViews(
  ctx: CanvasRenderingContext2D,
  project: CortexLumeProject,
  data: FieldMeasurements,
  selected: string | null,
) {
  const { head, markers } = getFieldModel();
  const patches = project.instances.flatMap((instance, i) => {
    if (!instance.visible) return [];
    const layout = project.layouts.find((l) => l.id === instance.definitionId)!;
    const positions = fittedOptodePositions(layout, instance);
    const refs = data.patches.find((p) => p.instanceId === instance.id)!.optodes;
    const points = layout.optodes.map((o) => ({
      ...o,
      point: vector(positions.get(o.id)!),
      ref: refs.some((r) => r.optodeId === o.id),
    }));
    return [
      {
        id: instance.id,
        number: 'P' + String(i + 1).padStart(2, '0'),
        points,
        layout,
        anchor: vector(instance.anchorRasMm),
      },
    ];
  });
  const focus = patches.find((p) => p.id === selected) ?? patches[0]!;
  const center = new THREE.Vector3(0, -12, 12);
  const axis = focus.anchor.clone().sub(center).normalize();
  const scene = new THREE.Scene();
  const material = new THREE.MeshStandardMaterial({ color: 0xd7d9d9, roughness: 1, side: THREE.DoubleSide });
  const key = new THREE.DirectionalLight(0xffffff, 1.65);
  scene.add(new THREE.Mesh(head.scalpGeometry, material), new THREE.AmbientLight(0xffffff, 1.55), key);
  const gl = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  function view(
    label: string,
    x: number,
    y: number,
    w: number,
    h: number,
    dir: THREE.Vector3,
    span: number,
    detail = false,
    net = false,
  ) {
    const half = span / 2;
    const camera = new THREE.OrthographicCamera((-half * w) / h, (half * w) / h, half, -half, 1, 1000);
    const at = detail ? focus.anchor : net ? center : new THREE.Vector3(0, -22, 12);
    camera.position.copy(at).addScaledVector(dir, 400);
    if (Math.abs(dir.y) > 0.94) camera.up.set(0, 0, -1);
    camera.lookAt(at);
    camera.updateMatrixWorld();
    key.position.copy(dir).add(new THREE.Vector3(-0.3, 0.6, -0.25));
    gl.setSize(w, h, false);
    gl.render(scene, camera);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.drawImage(gl.domElement, x, y, w, h);
    const projectPoint = (p: THREE.Vector3) => {
      const q = p.clone().project(camera);
      if (
        Math.abs(q.x) > 1 ||
        Math.abs(q.y) > 1 ||
        head.scalpBvh.raycastFirst(new THREE.Ray(p.clone().addScaledVector(dir, 0.8), dir), THREE.DoubleSide)
      )
        return null;
      return { x: x + ((q.x + 1) * w) / 2, y: y + ((1 - q.y) * h) / 2 };
    };
    type Point = { x: number; y: number };
    function line(a?: Point | null, b?: Point | null) {
      if (!a || !b) return;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    const used: Point[] = [];
    function tag(p: Point, name: string, size: number) {
      ctx.font = 'bold ' + size + 'px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 8;
      ctx.strokeStyle = 'white';
      ctx.strokeText(name, p.x, p.y);
      ctx.fillStyle = '#101718';
      ctx.fillText(name, p.x, p.y);
      used.push(p);
    }
    const marks = new Map(markers.map((m) => [m.label, projectPoint(vector(head.projectScalp(m.rasMm)))]));
    if (detail) {
      ctx.fillStyle = '#303c40';
      for (const p of marks.values()) {
        if (!p) continue;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.fill();
      }
    }
    if (net) {
      ctx.strokeStyle = '#495353';
      ctx.lineWidth = 3;
      for (const row of grid) row.slice(1).forEach((b, i) => line(marks.get(row[i]!), marks.get(b)));
    }
    for (const patch of patches) {
      if (detail && patch !== focus) continue;
      const coords = new Map(patch.points.map((o) => [o.id, projectPoint(o.point)]));
      ctx.strokeStyle = '#292f34';
      ctx.lineWidth = detail ? 5 : 3;
      for (const pair of patch.layout.pairs) line(coords.get(pair.sourceId), coords.get(pair.detectorId));
      const radius = detail
        ? Math.max(11, Math.min(26, (0.31 * layoutSpacing(patch.layout.pairs) * h) / span))
        : 9;
      for (const opt of patch.points) {
        const p = coords.get(opt.id);
        if (!p) continue;
        const source = opt.type === 'source';
        ctx.beginPath();
        if (source) ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        else ctx.rect(p.x - radius, p.y - radius, radius * 2, radius * 2);
        ctx.fillStyle = source ? '#a32c1c' : '#d4edff';
        ctx.fill();
        ctx.strokeStyle = source ? '#2c1711' : '#0b3551';
        ctx.lineWidth = 3;
        ctx.stroke();
        used.push(p);
        if (detail && (opt.ref || radius >= 20)) {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = 'bold 25px Arial';
          ctx.fillStyle = source ? '#fff' : '#0b2033';
          ctx.fillText(opt.label, p.x, p.y, radius * 1.86);
        }
      }
      if (!detail && !net && patches.length > 1) {
        const p = projectPoint(patch.anchor);
        if (p) {
          const edge = Math.min(...[...coords.values()].flatMap((q) => (q ? [q.y] : [])));
          if (Number.isFinite(edge)) tag({ x: p.x, y: Math.max(y + 18, edge - 31) }, patch.number, 28);
        }
      }
    }
    for (const [name, p] of marks) {
      if (!p || (!net && !detail)) continue;
      const offsets = detail
        ? ([
            [0, -25],
            [0, 26],
            [42, 0],
            [-42, 0],
          ] as const)
        : ([[0, 0]] as const);
      for (const [dx, dy] of offsets) {
        const label = { x: p.x + dx, y: p.y + dy };
        if (label.x < x + 33 || label.x > x + w - 33 || label.y < y + 15 || label.y > y + h - 15) continue;
        if (used.some((q) => Math.abs(q.x - label.x) < 58 && Math.abs(q.y - label.y) < 42)) continue;
        tag(label, name, detail ? 28 : 27);
        break;
      }
    }
    ctx.restore();
    ctx.fillStyle = '#17272c';
    ctx.textAlign = 'center';
    ctx.font = 'bold 34px Arial';
    ctx.fillText(label, x + w / 2, y + h + 39);
  }
  try {
    const extent = Math.max(75, ...focus.points.map((o) => o.point.distanceTo(focus.anchor)));
    view(focus.number, 120, 260, 1100, 780, axis, Math.min(270, extent * 2.26), true);
    view('10-10', 1260, 260, 1100, 780, new THREE.Vector3(0, 1, 0), 246, false, true);
    const dirs: Vec3[] = [
      [-1, 0, 0],
      [0, 0, -1],
      [1, 0, 0],
      [0, 0, 1],
    ];
    dirs.forEach((dir, i) =>
      view(
        ['Left', 'Front', 'Right', 'Back'][i]!,
        120 + i * 560,
        1130,
        560,
        455,
        new THREE.Vector3(...dir),
        270,
      ),
    );
  } finally {
    material.dispose();
    gl.dispose();
    gl.forceContextLoss();
  }
}

function layoutSpacing(pairs: { nominalDistanceMm: number }[]) {
  return Math.min(30, ...pairs.map((p) => p.nominalDistanceMm));
}
