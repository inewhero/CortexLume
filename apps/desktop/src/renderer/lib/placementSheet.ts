import type { CortexLumeProject } from '@cortexlume/contracts';
import type { FivePointLabel } from './digitizer';
import { drawFieldViews } from './fieldViews';
import { drawDiagrams, printPatches } from './fieldDiagram';

export function placementSheet(project: CortexLumeProject) {
  const patches = printPatches(project);
  if (!patches.length) throw new Error('Show a patch in 3D Align first.');
  const canvas = document.createElement('canvas');
  canvas.width = 2480;
  canvas.height = 3508;
  const c = canvas.getContext('2d')!;
  c.fillStyle = 'white';
  c.fillRect(0, 0, 2480, 3508);
  c.fillStyle = '#182a30';
  c.font = 'bold 60px Arial';
  c.fillText('CortexLume Optode Design', 120, 182);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  c.font = '36px Arial';
  c.textAlign = 'right';
  c.fillText(
    [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-') +
      '  ' +
      pad(now.getHours()) +
      ':' +
      pad(now.getMinutes()),
    2360,
    178,
  );
  c.fillStyle = '#778388';
  c.fillRect(120, 222, 2240, 2);
  drawFieldViews(c, patches);
  drawDiagrams(c, patches);
  // Record the midline from front to back, then the two preauricular points.
  const order: FivePointLabel[] = ['Nz', 'Cz', 'Iz', 'LPA', 'RPA'];
  c.textBaseline = 'alphabetic';
  c.textAlign = 'left';
  c.font = 'bold 36px Arial';
  c.fillStyle = '#243338';
  c.strokeStyle = '#778388';
  c.lineWidth = 2;
  c.beginPath();
  order.forEach((name, i) => {
    const x = 120 + i * 456;
    c.fillText(name, x, 2780);
    c.moveTo(x + c.measureText(name).width + 18, 2785);
    c.lineTo(x + 416, 2785);
  });
  c.stroke();
  c.strokeStyle = '#9aa4a6';
  c.beginPath();
  for (const y of [2940, 3080, 3220, 3360]) {
    c.moveTo(120, y);
    c.lineTo(2360, y);
  }
  c.stroke();
  return canvas.toDataURL('image/png').split(',')[1]!;
}
