import { FIVE_POINT_LABELS } from './digitizer';
import * as THREE from 'three';
import type { Vec3 } from '@cortexlume/contracts';
import { threeFromRas } from './geometry';
import { getFieldModel } from './fieldModel';
import { channelWidth, type printPatches } from './fieldDiagram';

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
const grid = [...rows, ...Array.from({ length: 9 }, (_, i) => rows.slice(1, -1).map((row) => row[i]!))];
const vector = (p: Vec3) => new THREE.Vector3(...threeFromRas(p));

// Render from the verified scalp independently of the user's current layers,
// projection, camera and selection. Draw symbols in page pixels for print.
export function drawFieldViews(ctx: CanvasRenderingContext2D, patches: ReturnType<typeof printPatches>) {
  const { head, markers } = getFieldModel();
  const contacts = patches;
  const marks = new Map(markers.map((m) => [m.label, vector(head.projectScalp(m.rasMm))]));
  // Use one continuous spline per meridian or parallel, including its endpoints.
  const sections = grid.map((row, index) => {
    const names = [...row];
    if (index >= rows.length && index < rows.length + 9) {
      const column = index - rows.length;
      if (column === 4) {
        names.unshift('Nz', 'Fpz');
        names.push('Oz', 'Iz');
      }
      if (column === 0 || column === 8) {
        names.unshift(column ? 'Fp2' : 'Fp1');
        names.push(column ? 'O2' : 'O1');
      }
    }
    if (row[0] === 'T7') {
      names.unshift('LPA');
      names.push('RPA');
    }
    const controls = names.flatMap((name) => (marks.has(name) ? [marks.get(name)!] : []));
    if (controls.length < 2) return [];
    return new THREE.CatmullRomCurve3(controls)
      .getPoints(24 * (controls.length - 1))
      .map((point) => ({ point, surface: vector(head.projectScalp([point.x, -point.z, point.y])) }));
  });
  const center = new THREE.Vector3(0, -12, 12);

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
    focus?: (typeof contacts)[number],
  ) {
    const half = span / 2;
    const detail = !!focus;
    const camera = focus?.camera.clone() ?? new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
    camera.left = (-half * w) / h;
    camera.right = (half * w) / h;
    camera.top = half;
    camera.bottom = -half;
    if (focus) {
      const visible = (p: THREE.Vector3, axis: THREE.Vector3) =>
        !head.scalpBvh.raycastFirst(
          new THREE.Ray(p.clone().addScaledVector(axis, 0.8), axis),
          THREE.DoubleSide,
        );
      const landmarks = FIVE_POINT_LABELS.flatMap((n) => (marks.has(n) ? [marks.get(n)!] : []));
      // Zoom alone cannot reveal a landmark behind the scalp. Search nearby
      // bearings first and prefer views retaining every contact.
      const initial = dir.clone();
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      let best = -1;
      search: for (let degrees = 0; degrees <= 80; degrees += 5) {
        for (let k = 0; k < (degrees ? 24 : 1); k++) {
          const t = (k * Math.PI) / 12,
            a = (degrees * Math.PI) / 180;
          const axis = initial
            .clone()
            .multiplyScalar(Math.cos(a))
            .addScaledVector(right, Math.cos(t) * Math.sin(a))
            .addScaledVector(up, Math.sin(t) * Math.sin(a));
          if (landmarks.filter((p) => visible(p, axis)).length < 2) continue;
          const count = focus.points.filter((p) => visible(p.point, axis)).length;
          if (count > best) {
            best = count;
            dir = axis;
          }
          if (count === focus.points.length) break search;
        }
      }
      camera.position.copy(focus.anchor).addScaledVector(dir, 400);
      camera.up.copy(up);
      camera.lookAt(focus.anchor);
      camera.updateMatrixWorld();
      focus.camera.copy(camera);
      focus.camera.left = -1;
      focus.camera.right = 1;
      focus.camera.top = 1;
      focus.camera.bottom = -1;
      focus.camera.updateProjectionMatrix();
      const local = (p: THREE.Vector3) => p.clone().applyMatrix4(camera.matrixWorldInverse);
      const nodes = focus.points.map((o) => local(o.point));
      const refs = landmarks.filter((p) => visible(p, dir)).map(local);
      let frame = Infinity,
        mx = 0,
        my = 0;
      for (let i = 0; i < refs.length; i++)
        for (const b of refs.slice(i + 1)) {
          const bounds = new THREE.Box3().setFromPoints([...nodes, refs[i]!, b]);
          const size = bounds.getSize(new THREE.Vector3()),
            mid = bounds.getCenter(new THREE.Vector3());
          const height = Math.max(138, span * 0.84, (size.x * h) / (w * 0.8), size.y / 0.82);
          const dx =
            Math.sign(mid.x) * Math.max(0, Math.abs(mid.x) - (((height * w) / h) * 0.8 - size.x) / 2);
          const dy = Math.sign(mid.y) * Math.max(0, Math.abs(mid.y) - (height * 0.82 - size.y) / 2);
          if (height + 0.3 * Math.hypot(dx, dy) < frame) {
            frame = height + 0.3 * Math.hypot(dx, dy);
            mx = dx;
            my = dy;
          }
        }
      if (Number.isFinite(frame)) {
        span = frame;
        camera.left = mx - (span * w) / h / 2;
        camera.right = mx + (span * w) / h / 2;
        camera.top = my + span / 2;
        camera.bottom = my - span / 2;
      }
    }
    camera.updateProjectionMatrix();
    if (!focus) {
      const at = dir.y === 1 ? center : new THREE.Vector3(0, -22, 12);
      camera.position.copy(at).addScaledVector(dir, 400);
      if (dir.y === 1) camera.up.set(0, 0, -1);
      camera.lookAt(at);
    }
    camera.updateMatrixWorld();
    key.position.copy(dir).add(new THREE.Vector3(-0.3, 0.6, -0.25));
    gl.setSize(w, h, false);
    gl.render(scene, camera);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.drawImage(gl.domElement, x, y, w, h);
    const projectPoint = (p: THREE.Vector3, surface = p) => {
      const q = p.clone().project(camera);
      if (
        Math.abs(q.x) > 1 ||
        Math.abs(q.y) > 1 ||
        head.scalpBvh.raycastFirst(
          new THREE.Ray(surface.clone().addScaledVector(dir, 0.8), dir),
          THREE.DoubleSide,
        )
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

    function tag(p: Point, name: string, size: number) {
      ctx.font = 'bold ' + size + 'px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'white';
      ctx.strokeText(name, p.x, p.y);
      ctx.fillStyle = '#101718';
      ctx.fillText(name, p.x, p.y);
    }
    ctx.strokeStyle = '#9ba6a8';
    ctx.lineWidth = detail ? 1.7 : 1.3;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const section of sections) {
      let connected = false;
      // A spline can dip under a fold. Test visibility from its
      // nearest scalp contact, but draw the original arc without kinks.
      for (const { point, surface } of section) {
        const p = projectPoint(point, surface);
        if (p) {
          if (connected) ctx.lineTo(p.x, p.y);
          else ctx.moveTo(p.x, p.y);
        }
        connected = !!p;
      }
    }
    ctx.stroke();
    ctx.fillStyle = '#697779';
    for (const point of marks.values()) {
      const p = projectPoint(point);
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, detail ? 5 : 3, 0, 2 * Math.PI);
      ctx.fill();
    }
    const obstacles: (Point & { halfWidth: number; halfHeight: number })[] = [];
    const captions: { label: string; center: Point; top: number }[] = [];
    for (const patch of contacts) {
      if (detail && patch !== focus) continue;
      const coords = new Map(patch.points.map((o) => [o.id, projectPoint(o.point)]));
      const spacing = layoutSpacing(patch.layout.pairs);
      if (!detail) {
        const points = [...coords.values()]
          .filter((q): q is Point => !!q)
          .sort((a, b) => a.x - b.x || a.y - b.y);
        const halfHull = (ordered: Point[]) => {
          const edge: Point[] = [];
          for (const p of ordered) {
            while (edge.length >= 2) {
              const a = edge[edge.length - 2]!,
                b = edge[edge.length - 1]!;
              if ((b.x - a.x) * (p.y - a.y) > (b.y - a.y) * (p.x - a.x)) break;
              edge.pop();
            }
            edge.push(p);
          }
          return edge.slice(0, -1);
        };
        const hull = halfHull(points).concat(halfHull(points.reverse()));
        if (hull.length) {
          ctx.beginPath();
          for (const p of hull) ctx.lineTo(p.x, p.y);
          ctx.closePath();
          ctx.strokeStyle = '#26383e';
          ctx.lineWidth = 3.5;
          ctx.stroke();
        }
      } else
        for (const pair of patch.layout.pairs) {
          const long = pair.nominalDistanceMm > spacing * 1.4;
          ctx.strokeStyle = long ? '#526067' : '#292f34';
          ctx.lineWidth = channelWidth(
            (spacing * h) / span,
            long || patch.layout.pairs.length > 2 * coords.size,
          );
          line(coords.get(pair.sourceId), coords.get(pair.detectorId));
        }
      const radius = detail
        ? Math.max(11, Math.min(26, (0.31 * spacing * h) / span))
        : Math.min(7, ((spacing * h) / span) * 0.24);
      for (const opt of patch.points) {
        const p = coords.get(opt.id);
        if (!p) continue;
        obstacles.push({ ...p, halfWidth: radius, halfHeight: radius });
        const source = opt.type === 'source';
        ctx.beginPath();
        if (source) ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        else ctx.rect(p.x - radius, p.y - radius, radius * 2, radius * 2);
        ctx.fillStyle = source ? '#a32c1c' : '#d4edff';
        ctx.fill();
        ctx.strokeStyle = source ? '#2c1711' : '#0b3551';
        ctx.lineWidth = detail ? 2.5 : 2;
        ctx.stroke();

        if (detail && radius >= 11) {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = 'bold ' + Math.min(27, radius * 1.03) + 'px Arial';
          ctx.fillStyle = source ? '#fff' : '#0b2033';
          ctx.fillText(opt.label, p.x, p.y, radius * 1.86);
        }
      }
      if (!detail && patches.length > 1) {
        const p = projectPoint(patch.anchor);
        if (p) {
          const edge = Math.min(...[...coords.values()].flatMap((q) => (q ? [q.y] : [])));
          if (Number.isFinite(edge)) captions.push({ label: patch.number, center: p, top: edge });
        }
      }
    }
    for (const { label, center, top } of captions) {
      const candidates: Point[] = [];
      for (let dx = x + 33; dx <= x + w - 33; dx += 8) {
        for (let dy = y + 18; dy <= y + h - 18; dy += 8) {
          if (
            obstacles.every(
              (o) => Math.abs(dx - o.x) > o.halfWidth + 32 || Math.abs(dy - o.y) > o.halfHeight + 17,
            )
          ) {
            candidates.push({ x: dx, y: dy });
          }
        }
      }
      const distance = (p: Point) => Math.hypot(p.x - center.x, p.y - top + 30);
      const at = candidates.sort((a, b) => distance(a) - distance(b))[0];
      if (at) {
        tag(at, label, 28);
        obstacles.push({ ...at, halfWidth: 32, halfHeight: 17 });
      }
    }
    if (detail) {
      for (const name of FIVE_POINT_LABELS) {
        const point = marks.get(name);
        const p = point && projectPoint(point);
        if (!p) continue;
        ctx.font = 'bold 32px Arial';
        const halfWidth = ctx.measureText(name).width / 2 + 5;
        const halfHeight = 21;
        const offsets: [number, number][] = [
          [0, -31],
          [0, 31],
          [halfWidth + 11, 0],
          [-halfWidth - 11, 0],
          [halfWidth + 10, -35],
          [-halfWidth - 10, -35],
          [halfWidth + 10, 35],
          [-halfWidth - 10, 35],
        ];
        // Dense arrays may need a short leader to clear neighboring optodes.
        for (let radius = 70; radius < Math.hypot(w, h); radius += 30) {
          for (let i = 0; i < 16; i++)
            offsets.push([radius * Math.cos((i * Math.PI) / 8), radius * Math.sin((i * Math.PI) / 8)]);
        }
        const locations = offsets.map(([dx, dy]) => ({
          x: Math.max(x + halfWidth, Math.min(x + w - halfWidth, p.x + dx)),
          y: Math.max(y + halfHeight, Math.min(y + h - halfHeight, p.y + dy)),
        }));
        const position = locations.find(
          (q) =>
            (Math.abs(p.x - q.x) > halfWidth + 5 || Math.abs(p.y - q.y) > halfHeight + 5) &&
            obstacles.every(
              (o) =>
                Math.abs(o.x - q.x) > halfWidth + o.halfWidth ||
                Math.abs(o.y - q.y) > halfHeight + o.halfHeight,
            ),
        );
        if (!position) continue;
        if (Math.hypot(position.x - p.x, position.y - p.y) > 55) {
          ctx.strokeStyle = '#304249';
          ctx.lineWidth = 2;
          line(p, position);
        }
        obstacles.push({ ...position, halfWidth, halfHeight });
        tag(position, name, 32);
      }
    }

    ctx.restore();
    ctx.fillStyle = '#17272c';
    ctx.textAlign = 'center';
    ctx.font = detail ? 'bold 37px Arial' : '34px Arial';
    ctx.fillText(label, x + w / 2, y + h + 48);
  }
  try {
    const cell = 2240 / contacts.length;
    contacts.forEach((focus, i) => {
      const width = Math.min(1320, Math.floor(cell - 16));
      const axis = focus.axis;
      const extent = Math.max(40, ...focus.points.map((o) => o.point.distanceTo(focus.anchor)));
      const span = extent * 2.65 * Math.max(1, 840 / width);
      view(focus.number, 120 + cell * (i + 0.5) - width / 2, 270, width, 840, axis, span, focus);
    });
    const dirs: Vec3[] = [
      [-1, 0, 0],
      [0, 0, -1],
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 0],
    ];
    dirs.forEach((dir, i) =>
      view(
        ['L', 'A', 'T', 'P', 'R'][i]!,
        120 + i * 448,
        1210,
        448,
        465,
        new THREE.Vector3(...dir),
        dir[1] ? 245 : 268,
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
